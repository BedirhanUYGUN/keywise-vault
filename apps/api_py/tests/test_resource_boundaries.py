"""Synthetic resource-admission and bounded-read regressions; no external services."""

import json

import pytest
from sqlalchemy import event, func, select

from app.core.config import get_settings
from app.db.models import AuditEvent, Secret, SecretVersion
from app.services.policies.resource_budget_policy import ResourceBudgetPolicy
from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user
from tests.test_secrets import _create_secret


@pytest.fixture()
def workspace(client, db):
    owner = _make_user(db)
    project = _make_project(db, slug="resource-tests", created_by=owner.id)
    _assign_member(db, project_id=project.id, user_id=owner.id)
    return owner, project, _login(client)


@pytest.fixture()
def limits(monkeypatch):
    def apply(**values):
        for key, value in values.items():
            monkeypatch.setenv("RESOURCE_" + key, str(value))
        get_settings.cache_clear()

    yield apply
    get_settings.cache_clear()


def test_record_safety_budget_is_independent_of_unlimited_commercial_plan(
    client, db, workspace, limits
):
    _, project, token = workspace
    limits(MAX_SECRETS_PER_ORG=1)
    assert _create_secret(client, token, project.slug, keyName="ONE").status_code == 200
    rejected = _create_secret(client, token, project.slug, keyName="TWO")
    assert rejected.status_code == 413
    assert rejected.json()["code"] == "RESOURCE_STORAGE_LIMIT"
    assert len(db.scalars(select(Secret)).all()) == 1


def test_byte_budget_rejection_rolls_back_value_and_new_history(client, db, workspace, limits):
    _, project, token = workspace
    first = _create_secret(client, token, project.slug, keyName="ONE")
    assert first.status_code == 200
    limits(MAX_BYTES_PER_ORG=600)
    rejected = client.patch(
        "/secrets/" + first.json()["id"],
        json={
            "encryptedValue": {
                "scheme": "zkn-v1",
                "algorithm": "AES-256-GCM",
                "nonce": "synthetic",
                "ciphertext": "x" * 800,
            }
        },
        headers=_auth_header(token),
    )
    assert rejected.status_code == 413
    assert db.scalars(select(SecretVersion)).all() == []
    row = db.scalar(select(Secret))
    assert row.key_version == 1
    assert json.loads(row.encrypted_payload) == first.json()["encryptedValue"]


def test_global_logical_byte_budget_applies_across_organizations(client, db, workspace, limits):
    _, project, token = workspace
    limits(MAX_TOTAL_BYTES=900)
    assert _create_secret(client, token, project.slug, keyName="ONE").status_code == 200
    other = _make_user(db, email="other-resource@test.com")
    other_project = _make_project(db, slug="other-resource", created_by=other.id)
    _assign_member(db, project_id=other_project.id, user_id=other.id)
    other_token = _login(client, other.email)
    rejected = _create_secret(
        client,
        other_token,
        other_project.slug,
        encryptedValue={
            "scheme": "zkn-v1",
            "algorithm": "AES-256-GCM",
            "nonce": "synthetic",
            "ciphertext": "x" * 800,
        },
    )
    assert rejected.status_code == 413
    assert len(db.scalars(select(Secret)).all()) == 1


def test_write_velocity_is_persisted_and_does_not_block_reads_or_deletes(
    client, db, workspace, limits
):
    _, project, token = workspace
    limits(WRITES_PER_MINUTE=2)
    created = _create_secret(client, token, project.slug, keyName="ONE")
    assert created.status_code == 200
    assert _create_secret(client, token, project.slug, keyName="TWO").status_code == 200
    assert _create_secret(client, token, project.slug, keyName="THREE").status_code == 429
    assert client.get("/search", headers=_auth_header(token)).status_code == 200
    assert (
        client.delete("/secrets/" + created.json()["id"], headers=_auth_header(token)).status_code
        == 204
    )


def test_over_budget_tenant_can_shrink_metadata_and_delete(client, workspace, limits):
    _, project, token = workspace
    first = _create_secret(client, token, project.slug, context={"description": "x" * 1200})
    assert first.status_code == 200
    limits(MAX_BYTES_PER_ORG=100)
    shrunk = client.patch(
        "/secrets/" + first.json()["id"], json={"context": {}}, headers=_auth_header(token)
    )
    assert shrunk.status_code == 200
    assert (
        client.delete("/secrets/" + first.json()["id"], headers=_auth_header(token)).status_code
        == 204
    )


def test_page_query_loads_ciphertext_only_after_sql_limit(client, db, workspace):
    _, project, token = workspace
    for index in range(4):
        assert (
            _create_secret(client, token, project.slug, keyName=f"ITEM_{index}").status_code == 200
        )
    statements = []
    engine = db.get_bind()

    def capture(connection, cursor, statement, params, context, executemany):
        statements.append(statement.lower())

    event.listen(engine, "before_cursor_execute", capture)
    try:
        response = client.get(
            "/search", params={"limit": 1, "q": "stripe"}, headers=_auth_header(token)
        )
    finally:
        event.remove(engine, "before_cursor_execute", capture)
    assert response.status_code == 200
    assert response.json()["total"] == 4
    assert len(response.json()["items"]) == 1
    payload_queries = [
        s
        for s in statements
        if s.lstrip().startswith("select") and "secrets.encrypted_payload" in s
    ]
    assert payload_queries
    assert all("limit" in s for s in payload_queries), payload_queries


def test_sql_search_preserves_unicode_whitespace_and_literal_wildcards(client, workspace):
    _, project, token = workspace
    first = _create_secret(
        client,
        token,
        project.slug,
        name="Straße Key",
        context={"description": "Cost_100% /srv/My\tProject"},
    )
    assert first.status_code == 200
    for query in ("STRASSE", "Cost_100%", "/srv/My   Project"):
        result = client.get("/search", params={"q": query}, headers=_auth_header(token))
        assert [x["id"] for x in result.json()["items"]] == [first.json()["id"]]


def test_account_export_streams_bounded_payload_queries(client, db, workspace):
    _, project, token = workspace
    assert _create_secret(client, token, project.slug).status_code == 200
    statements = []
    engine = db.get_bind()

    def capture(connection, cursor, statement, params, context, executemany):
        statements.append(statement.lower())

    event.listen(engine, "before_cursor_execute", capture)
    try:
        response = client.get("/me/export", headers=_auth_header(token))
    finally:
        event.remove(engine, "before_cursor_execute", capture)
    assert response.status_code == 200
    assert len(response.json()["projects"][0]["secrets"]) == 1
    payload_queries = [
        s
        for s in statements
        if s.lstrip().startswith("select") and "secrets.encrypted_payload" in s
    ]
    assert payload_queries
    assert all("limit" in s for s in payload_queries)


def test_tag_row_fanout_is_bounded_before_database_insertion(client, db, workspace):
    _, project, token = workspace
    result = _create_secret(client, token, project.slug, tags=[f"tag_{i}" for i in range(51)])
    assert result.status_code == 422
    assert db.scalars(select(Secret)).all() == []


def test_metadata_only_growth_obeys_the_same_byte_budget(client, db, workspace, limits):
    owner, project, token = workspace
    created = _create_secret(client, token, project.slug)
    before = ResourceBudgetPolicy(db).usage(owner.organization_id)[1]
    limits(MAX_BYTES_PER_ORG=before)
    result = client.patch(
        "/secrets/" + created.json()["id"],
        json={"notes": "larger synthetic note" * 20},
        headers=_auth_header(token),
    )
    assert result.status_code == 413
    assert (
        client.get("/search", headers=_auth_header(token)).json()["items"][0]["notes"] == "Test key"
    )


def test_restore_history_growth_is_rejected_atomically(client, db, workspace, limits):
    owner, project, token = workspace
    created = _create_secret(client, token, project.slug)
    secret_id = created.json()["id"]
    changed = client.patch(
        "/secrets/" + secret_id,
        json={
            "encryptedValue": {
                "scheme": "zkn-v1",
                "algorithm": "AES-256-GCM",
                "nonce": "synthetic",
                "ciphertext": "x" * 400,
            }
        },
        headers=_auth_header(token),
    )
    assert changed.status_code == 200
    before = ResourceBudgetPolicy(db).usage(owner.organization_id)[1]
    limits(MAX_BYTES_PER_ORG=before)
    result = client.post(f"/secrets/{secret_id}/versions/1/restore", headers=_auth_header(token))
    assert result.status_code == 413
    db.expire_all()
    row = db.scalar(select(Secret))
    assert row.key_version == 2
    assert len(db.scalars(select(SecretVersion)).all()) == 1


def test_export_same_timestamp_audit_batches_terminate_without_duplicates(client, db, workspace):
    owner, project, token = workspace
    for index in range(205):
        db.add(
            AuditEvent(
                actor_user_id=owner.id,
                action="synthetic-event",
                target_type="test",
                meta={"index": index},
            )
        )
    db.commit()
    expected = db.scalar(
        select(func.count(AuditEvent.id)).where(AuditEvent.actor_user_id == owner.id)
    )
    response = client.get("/me/export", headers=_auth_header(token))
    assert response.status_code == 200
    exported = response.json()["auditEvents"]
    assert len(exported) == expected
    assert sorted(
        item["metadata"]["index"] for item in exported if item["action"] == "synthetic-event"
    ) == list(range(205))
