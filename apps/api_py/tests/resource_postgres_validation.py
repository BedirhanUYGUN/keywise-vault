"""Run only inside the named disposable PostgreSQL fixture, never a live DB.

Standalone (not pytest/conftest): root runs migrations first, then executes this
file with PYTHONPATH pointing at apps/api_py. Output contains status/metrics only.
"""

import concurrent.futures
import json
import os
import threading
import uuid

from sqlalchemy import create_engine, delete, event, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session


def main():
    value = os.environ.get("KEYWISE_SECURITY_TEST_DATABASE_URL", "")
    url = make_url(value)
    if (
        os.environ.get("KEYWISE_ISOLATED_FIXTURE") != "1"
        or url.host != "kw-security-pg"
        or url.database != "kw_security_fixture"
        or url.get_backend_name() != "postgresql"
    ):
        raise RuntimeError("refuse_non_fixture_database")
    os.environ["DATABASE_URL"] = value
    os.environ.setdefault("JWT_SECRET_KEY", "synthetic-isolated-resource-fixture-key-32-chars")
    os.environ.setdefault("SECRET_ENCRYPTION_KEY", "c3ludGhldGljLWZpeHR1cmUta2V5LTAxMjM0NTY3ODk=")
    os.environ["APP_ENV"] = "test"
    from app.core.config import get_settings
    from app.core.errors import AppError
    from app.db.models import (
        Environment,
        EnvironmentAccess,
        EnvironmentEnum,
        Organization,
        Project,
        ProjectMember,
        RoleEnum,
        Secret,
        User,
    )
    from app.services.account_service import AccountService
    from app.services.policies.resource_budget_policy import ResourceBudgetPolicy
    from app.services.project_service import ProjectService
    from app.services.secret_service import SecretService

    engine = create_engine(value, pool_size=4, max_overflow=0)
    marker = "resource-" + uuid.uuid4().hex[:12]
    owners = []
    results = {}

    def configure(**settings):
        for key in (
            "MAX_SECRETS_PER_ORG",
            "MAX_BYTES_PER_ORG",
            "MAX_TOTAL_BYTES",
            "WRITES_PER_MINUTE",
        ):
            os.environ.pop("RESOURCE_" + key, None)
        for key, setting in settings.items():
            os.environ["RESOURCE_" + key] = str(setting)
        get_settings.cache_clear()

    def workspace(label):
        with Session(engine) as db:
            user = User(
                email=f"{marker}-{label}@example.test",
                display_name="Synthetic",
                password_hash="not-a-login-hash",
                is_active=True,
                email_verified=True,
            )
            db.add(user)
            db.flush()
            org = Organization(name="Synthetic", slug=f"{marker}-{label}", owner_user_id=user.id)
            db.add(org)
            db.flush()
            user.organization_id = org.id
            project = Project(
                slug=f"{marker}-{label}",
                name="Synthetic",
                organization_id=org.id,
                created_by=user.id,
            )
            db.add(project)
            db.flush()
            env = Environment(project_id=project.id, name=EnvironmentEnum.dev, restricted=False)
            db.add(env)
            db.flush()
            db.add(ProjectMember(project_id=project.id, user_id=user.id, role=RoleEnum.admin))
            db.add(
                EnvironmentAccess(
                    environment_id=env.id, user_id=user.id, can_read=True, can_export=True
                )
            )
            db.commit()
            data = (user.id, org.id, project.id, project.slug)
            owners.append(data)
            return data

    def payload(key, size=32):
        return {
            "name": "Straße Synthetic",
            "provider": "fixture",
            "type": "key",
            "keyName": key,
            "environment": "dev",
            "encryptedValue": {
                "scheme": "zkn-v1",
                "algorithm": "AES-256-GCM",
                "nonce": "synthetic",
                "ciphertext": "x" * size,
            },
            "tags": ["fixture"],
            "notes": "",
            "context": {"description": "public synthetic"},
        }

    def race(workspaces):
        barrier = threading.Barrier(2)

        def create(item):
            index, workspace = item
            with Session(engine) as db:
                barrier.wait(timeout=10)
                try:
                    SecretService(db).create(
                        user_id=str(workspace[0]),
                        project_slug=workspace[3],
                        payload=payload(f"RACE_{index}"),
                    )
                    return 200
                except AppError as error:
                    db.rollback()
                    return error.status_code

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            return sorted(pool.map(create, enumerate(workspaces), timeout=30))

    try:
        first = workspace("a")
        configure(MAX_SECRETS_PER_ORG=1)
        assert race([first, first]) == [200, 413]
        results["same_org_record_race"] = "passed"
        configure()
        with Session(engine) as db:
            secret = db.scalar(select(Secret).where(Secret.project_id == first[2]))
            SecretService(db).delete(user_id=str(first[0]), secret_id=str(secret.id))
            assert ResourceBudgetPolicy(db).usage(first[1]) == (0, 0)
        results["delete_releases_actual_usage"] = "passed"

        configure(WRITES_PER_MINUTE=1)
        # Previous successful writes consumed this window; reset only fixture org.
        with Session(engine) as db:
            org = db.get(Organization, first[1])
            org.secret_write_window_count = 0
            org.secret_write_window_at = None
            db.commit()
        assert race([first, first]) == [200, 429]
        results["persistent_write_window_race"] = "passed"

        configure()
        second = workspace("b")
        third = workspace("c")
        with Session(engine) as db:
            baseline = ResourceBudgetPolicy(db).usage()[1]
            sample = SecretService(db).create(
                user_id=str(second[0]), project_slug=second[3], payload=payload("RACE_0")
            )
            cost = ResourceBudgetPolicy(db).usage()[1] - baseline
            SecretService(db).delete(user_id=str(second[0]), secret_id=sample["id"])
        configure(MAX_TOTAL_BYTES=baseline + cost + 10)
        assert race([second, third]) == [200, 413]
        results["cross_org_global_byte_race"] = "passed"

        configure()
        fourth = workspace("delete-race")
        with Session(engine) as db:
            row = SecretService(db).create(
                user_id=str(fourth[0]), project_slug=fourth[3], payload=payload("DELETE_RACE")
            )
        delete_barrier = threading.Barrier(2)

        def change_or_delete(deleting):
            with Session(engine) as db:
                delete_barrier.wait(timeout=10)
                try:
                    if deleting:
                        ProjectService(db).delete(
                            actor=db.get(User, fourth[0]), project_id=str(fourth[2])
                        )
                    else:
                        SecretService(db).update(
                            user_id=str(fourth[0]),
                            secret_id=row["id"],
                            payload={"notes": "synthetic concurrent update"},
                        )
                    return 200
                except AppError as error:
                    db.rollback()
                    return error.status_code

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(change_or_delete, (False, True), timeout=30))
        assert outcomes[1] == 200 and outcomes[0] in (200, 404), outcomes
        results["project_cascade_update_lock_order"] = "passed"

        configure()
        with Session(engine) as db:
            service = SecretService(db)
            # Keep max-envelope test under the generous ordinary safety budget.
            for index in range(180):
                if index and index % 100 == 0:
                    org = db.get(Organization, third[1])
                    org.secret_write_window_at = None
                    db.commit()
                service.create(
                    user_id=str(third[0]),
                    project_slug=third[3],
                    payload=payload(f"LARGE_{index:04d}", 64 * 1024),
                )
        queries = []

        def capture(connection, cursor, statement, params, context, executemany):
            if (
                statement.lstrip().lower().startswith("select")
                and "secrets.encrypted_payload" in statement
            ):
                queries.append(statement.lower())

        event.listen(engine, "before_cursor_execute", capture)
        with Session(engine) as db:
            page = SecretService(db).list_for_project(
                user_id=str(third[0]), project_slug=third[3], limit=1
            )
            assert page["total"] >= 180 and len(page["items"]) == 1
            # Full export must remain the old JSON shape while chunking reads.
            import tracemalloc
            import resource

            results["process_peak_rss_before_export_kib"] = resource.getrusage(
                resource.RUSAGE_SELF
            ).ru_maxrss
            tracemalloc.start()
            total_bytes = 0
            for chunk in AccountService(db).iter_export_data(user=db.get(User, third[0])):
                total_bytes += len(chunk)
            _, peak = tracemalloc.get_traced_memory()
            tracemalloc.stop()
            assert total_bytes > 10 * 1024 * 1024
            assert peak < 8 * 1024 * 1024, (peak, total_bytes)
            results["stream_export_bytes"] = total_bytes
            results["stream_export_python_peak_bytes"] = peak
            results["process_peak_rss_after_export_kib"] = resource.getrusage(
                resource.RUSAGE_SELF
            ).ru_maxrss
        event.remove(engine, "before_cursor_execute", capture)
        assert queries and all("limit" in statement for statement in queries)
        results["bounded_page_and_export_queries"] = "passed"
        results["database"] = "disposable_postgresql"
        print(json.dumps(results, sort_keys=True))
    finally:
        configure()
        with Session(engine) as db:
            for user_id, org_id, project_id, _slug in owners:
                db.execute(delete(Project).where(Project.id == project_id))
                db.execute(delete(User).where(User.id == user_id))
                db.execute(delete(Organization).where(Organization.id == org_id))
            db.commit()
        engine.dispose()


if __name__ == "__main__":
    main()
