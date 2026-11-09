"""Disposable PostgreSQL identity concurrency checks, never a normal DB target.

Run only in the internal Docker fixture; output contains counts, not credentials.
"""
import json
import os
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import create_engine, event, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.db.models import (
    Environment,
    EnvironmentEnum,
    Organization,
    Project,
    ProjectInvite,
    ProjectMember,
    RoleEnum,
    User,
)
from app.db.repositories.invite_repo import create_project_invite_for_admin, join_project_by_invite


def run():
    if os.environ.get("KEYWISE_SECURITY_PG_FIXTURE") != "1":
        raise RuntimeError("disposable_fixture_required")
    url = make_url(os.environ["KEYWISE_SECURITY_TEST_DATABASE_URL"])
    if url.host != "kw-security-pg" or url.database != "kw_security_fixture":
        raise RuntimeError("unexpected_fixture_target")
    schema = "identity_" + uuid.uuid4().hex
    control = create_engine(url)
    with control.begin() as conn:
        assert conn.scalar(text("SELECT current_database()")) == "kw_security_fixture"
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_engine(url, connect_args={"options": f"-csearch_path={schema},public -clock_timeout=5000 -cstatement_timeout=10000"})
    sessions = sessionmaker(engine, expire_on_commit=False)
    try:
        Base.metadata.create_all(engine)
        with sessions.begin() as db:
            owner = User(email="owner@identity.synthetic.test", display_name="Synthetic", password_hash="not-an-authentication-fixture", is_active=True, email_verified=True)
            db.add(owner)
            db.flush()
            org = Organization(name="Synthetic", slug="identity-synthetic", owner_user_id=owner.id)
            db.add(org)
            db.flush()
            owner.organization_id = org.id
            project = Project(slug="identity-concurrent", name="Synthetic", created_by=owner.id, organization_id=org.id)
            db.add(project)
            db.flush()
            db.add(ProjectMember(project_id=project.id, user_id=owner.id, role=RoleEnum.admin))
            db.add(Environment(project_id=project.id, name=EnvironmentEnum.local, restricted=False))
            first = User(email="first@identity.synthetic.test", display_name="First", password_hash="not-an-authentication-fixture", organization_id=org.id, is_active=True)
            second = User(email="second@identity.synthetic.test", display_name="Second", password_hash="not-an-authentication-fixture", organization_id=org.id, is_active=True)
            db.add_all([first, second])
            db.flush()
            invitation = create_project_invite_for_admin(db, user_id=str(owner.id), project_slug=project.slug, max_uses=1)
            project_id, invitation_id = project.id, uuid.UUID(invitation["id"])
            user_ids = [first.id, second.id]

        # Hold the invite lock while both clients reach admission. Without the
        # locking SELECT, both can read the unused counter before their writes
        # wait on this transaction; with it, admission serializes from the read.
        reached = {name: threading.Event() for name in ("first", "second")}
        @event.listens_for(engine, "before_cursor_execute")
        def observed(conn, cursor, statement, parameters, context, executemany):
            name = conn.info.get("identity_thread")
            if name in reached and statement.lstrip().upper().startswith("SELECT") and "project_invites" in statement:
                reached[name].set()

        barrier = threading.Barrier(2)
        def accept(user_id, name):
            with sessions() as db:
                db.connection().info["identity_thread"] = name
                try:
                    member = db.get(User, user_id)
                    barrier.wait(timeout=10)
                    join_project_by_invite(db, user=member, code=invitation["code"])
                    db.commit()
                    return "accepted"
                except ValueError:
                    db.rollback()
                    return "limit_rejected"
                finally:
                    db.connection().info.pop("identity_thread", None)

        with sessions() as hold, ThreadPoolExecutor(max_workers=2) as executor:
            hold.scalar(select(ProjectInvite).where(ProjectInvite.id == invitation_id).with_for_update())
            futures = [executor.submit(accept, uid, name) for uid, name in zip(user_ids, ("first", "second"), strict=True)]
            try:
                assert all(flag.wait(10) for flag in reached.values()), "clients_did_not_reach_admission"
                time.sleep(0.15)
            finally:
                hold.commit()
            outcomes = [future.result(timeout=15) for future in futures]
        assert outcomes.count("accepted") == 1 and outcomes.count("limit_rejected") == 1
        with sessions() as db:
            invite = db.get(ProjectInvite, invitation_id)
            admitted = db.scalars(select(ProjectMember.user_id).where(ProjectMember.project_id == project_id, ProjectMember.user_id.in_(user_ids))).all()
            assert invite.used_count == 1 and len(admitted) == 1
            # Retry by the accepted member must not consume a second use.
            join_project_by_invite(db, user=db.get(User, admitted[0]), code=invitation["code"])
            db.commit()
            assert invite.used_count == 1
        # Different invites must not let one empty identity join two tenants.
        with sessions.begin() as db:
            actor = User(email="actor@identity.synthetic.test", display_name="Actor", password_hash="synthetic", is_active=True)
            other_owner = User(email="other@identity.synthetic.test", display_name="Other", password_hash="synthetic", is_active=True)
            db.add_all([actor, other_owner])
            db.flush()
            empty_org = Organization(name="Empty", slug="identity-empty", owner_user_id=actor.id)
            other_org = Organization(name="Other", slug="identity-other", owner_user_id=other_owner.id)
            db.add_all([empty_org, other_org])
            db.flush()
            actor.organization_id, other_owner.organization_id = empty_org.id, other_org.id
            other_project = Project(slug="identity-other-project", name="Other", created_by=other_owner.id, organization_id=other_org.id)
            db.add(other_project)
            db.flush()
            db.add(ProjectMember(project_id=other_project.id, user_id=other_owner.id, role=RoleEnum.admin))
            db.add(Environment(project_id=other_project.id, name=EnvironmentEnum.local, restricted=False))
            db.flush()
            first_code = create_project_invite_for_admin(db, user_id=str(owner.id), project_slug="identity-concurrent", max_uses=1)["code"]
            second_code = create_project_invite_for_admin(db, user_id=str(other_owner.id), project_slug=other_project.slug, max_uses=1)["code"]
            actor_id = actor.id
            destinations = [project_id, other_project.id]
        barrier = threading.Barrier(2)
        starting = [threading.Event(), threading.Event()]
        def join_tenant(code, index):
            with sessions() as db:
                member = db.get(User, actor_id)
                barrier.wait(timeout=10)
                starting[index].set()
                try:
                    join_project_by_invite(db, user=member, code=code)
                    db.commit()
                    return "accepted"
                except PermissionError:
                    db.rollback()
                    return "tenant_rejected"
        with sessions() as hold, ThreadPoolExecutor(max_workers=2) as executor:
            hold.scalar(select(User).where(User.id == actor_id).with_for_update())
            futures = [executor.submit(join_tenant, code, index) for index, code in enumerate([first_code, second_code])]
            try:
                assert all(flag.wait(10) for flag in starting)
                time.sleep(0.15)
            finally:
                hold.commit()
            tenant_outcomes = [future.result(timeout=15) for future in futures]
        assert tenant_outcomes.count("accepted") == 1 and tenant_outcomes.count("tenant_rejected") == 1
        with sessions() as db:
            memberships = db.scalars(select(ProjectMember.project_id).where(ProjectMember.user_id == actor_id)).all()
            assert len(memberships) == 1 and memberships[0] in destinations
        print(json.dumps({"ok": True, "singleUseConcurrentAccepted": 1, "singleUseConcurrentRejected": 1,
                          "sameMemberRetryIdempotent": True, "concurrentTenantJoinsAccepted": 1, "concurrentTenantJoinsRejected": 1}))
    finally:
        engine.dispose()
        with control.begin() as conn:
            conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        control.dispose()


if __name__ == "__main__":
    run()
