"""Project-key initialization must never replace an established key generation."""

import json

import pytest
from sqlalchemy import delete, select

from app.db.models import (
    AuditEvent,
    Environment,
    ProjectMember,
    ProjectVaultKey,
    Secret,
    SecretVersion,
)
from app.db.models.enums import RoleEnum
from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user


def _envelope(label="first"):
    # These are inert schema fixtures, not plaintext keys or encrypted credentials.
    return {
        "scheme": "zkn-v1",
        "algorithm": "ECDH-ES+A256GCM",
        "ephemeralPublicKey": {"kty": "EC", "crv": "P-256", "x": "x", "y": "y"},
        "nonce": "fixture-nonce",
        "ciphertext": f"fixture-envelope-{label}",
    }


def _setup(client, db):
    admin = _make_user(db, email="manager@test.com")
    project = _make_project(db, slug="vault-init", name="Vault init", created_by=admin.id)
    _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
    return admin, project, _login(client, admin.email)


def _put(client, token, project, target, envelope):
    return client.put(
        f"/projects/manage/{project.slug}/vault-keys/{target.id}",
        json={"encryptedProjectKey": envelope},
        headers=_auth_header(token),
    )


def _audit_count(db):
    return db.query(AuditEvent).filter(AuditEvent.action == "project_vault_key_wrapped").count()


def _seed_record(db, project, user, *, client_current=False, client_history=False):
    env = db.scalar(select(Environment).where(Environment.project_id == project.id))
    fixture_payload = json.dumps({"scheme": "zkn-v1", "algorithm": "AES-256-GCM", "nonce": "n", "ciphertext": "inert-test-ciphertext"})
    record = Secret(
        project_id=project.id,
        environment_id=env.id,
        name="Fixture",
        provider="Fixture",
        type="token",
        key_name="FIXTURE_RECORD",
        value_encrypted=b"inert-test-backend-ciphertext",
        encryption_mode="client" if client_current else "backend",
        encrypted_payload=fixture_payload if client_current else None,
        created_by=user.id,
        updated_by=user.id,
    )
    db.add(record)
    db.flush()
    if client_history:
        db.add(SecretVersion(
            secret_id=record.id,
            version=1,
            value_encrypted=b"",
            encryption_mode="client",
            encrypted_payload=fixture_payload,
            created_by=user.id,
        ))
    db.commit()
    return record


def test_different_self_envelope_conflicts_without_replacing_key_or_audit(client, db):
    admin, project, token = _setup(client, db)
    assert _put(client, token, project, admin, _envelope()).status_code == 200
    before_audits = _audit_count(db)

    response = _put(client, token, project, admin, _envelope("losing-candidate"))

    assert response.status_code == 409
    assert response.json()["code"] == "PROJECT_VAULT_KEY_EXISTS"
    persisted = client.get(f"/projects/manage/{project.id}/vault-key", headers=_auth_header(token))
    assert persisted.json()["encryptedProjectKey"] == _envelope()
    assert _audit_count(db) == before_audits
    assert db.query(ProjectVaultKey).count() == 1


def test_identical_self_retry_is_idempotent_without_duplicate_audit(client, db):
    admin, project, token = _setup(client, db)
    first = _put(client, token, project, admin, _envelope())
    assert first.status_code == 200
    audits = _audit_count(db)

    retry = _put(client, token, project, admin, _envelope())

    assert retry.status_code == 200
    assert retry.json() == first.json()
    assert _audit_count(db) == audits
    assert db.query(ProjectVaultKey).count() == 1


def test_alternate_uuid_spelling_cannot_replace_own_envelope(client, db):
    admin, project, token = _setup(client, db)
    assert _put(client, token, project, admin, _envelope()).status_code == 200

    response = client.put(
        f"/projects/manage/{project.id}/vault-keys/{str(admin.id).upper()}",
        json={"encryptedProjectKey": _envelope("losing-candidate")},
        headers=_auth_header(token),
    )

    assert response.status_code == 409
    persisted = client.get(f"/projects/manage/{project.slug}/vault-key", headers=_auth_header(token))
    assert persisted.json()["encryptedProjectKey"] == _envelope()


def test_manager_without_shared_key_cannot_initialize_another_generation(client, db):
    admin, project, token = _setup(client, db)
    waiting = _make_user(db, email="waiting@test.com")
    _assign_member(db, project_id=project.id, user_id=waiting.id, role=RoleEnum.admin)
    assert _put(client, token, project, admin, _envelope()).status_code == 200
    audits = _audit_count(db)

    response = _put(client, _login(client, waiting.email), project, waiting, _envelope("unshared"))

    assert response.status_code == 409
    assert response.json()["code"] == "PROJECT_VAULT_KEY_SHARE_REQUIRED"
    assert db.query(ProjectVaultKey).count() == 1
    assert _audit_count(db) == audits


def test_removed_member_envelope_still_blocks_new_initialization(client, db):
    admin, project, token = _setup(client, db)
    removed = _make_user(db, email="removed@test.com")
    _assign_member(db, project_id=project.id, user_id=removed.id, role=RoleEnum.member)
    # Legacy contract permits the first envelope to target another member.
    assert _put(client, token, project, removed, _envelope()).status_code == 200
    db.execute(delete(ProjectMember).where(ProjectMember.project_id == project.id, ProjectMember.user_id == removed.id))
    db.commit()

    members = client.get(f"/projects/manage/{project.slug}/vault-members", headers=_auth_header(token)).json()
    assert all(not row["hasProjectKey"] for row in members)
    response = _put(client, token, project, admin, _envelope("new"))

    assert response.status_code == 409
    assert db.query(ProjectVaultKey).count() == 1


@pytest.mark.parametrize("history", [False, True], ids=["current-client-record", "client-history-only"])
def test_lost_envelopes_with_client_encrypted_data_are_not_an_empty_vault(client, db, history):
    admin, project, token = _setup(client, db)
    record = _seed_record(db, project, admin, client_current=not history, client_history=history)
    current_payload = record.encrypted_payload

    response = _put(client, token, project, admin, _envelope())

    assert response.status_code == 409
    assert response.json()["code"] == "PROJECT_VAULT_KEY_SHARE_REQUIRED"
    assert db.query(ProjectVaultKey).count() == 0
    assert _audit_count(db) == 0
    db.expire_all()
    assert db.get(Secret, record.id).encrypted_payload == current_payload


def test_backend_only_legacy_record_allows_first_project_key(client, db):
    admin, project, token = _setup(client, db)
    _seed_record(db, project, admin)

    response = _put(client, token, project, admin, _envelope())

    assert response.status_code == 200
    assert db.query(ProjectVaultKey).count() == 1


def test_manager_holding_key_can_share_and_refresh_other_member_envelope(client, db):
    admin, project, token = _setup(client, db)
    member = _make_user(db, email="member@test.com")
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)
    assert _put(client, token, project, admin, _envelope()).status_code == 200
    assert _put(client, token, project, member, _envelope("member-first")).status_code == 200

    refreshed = _put(client, token, project, member, _envelope("member-refreshed"))

    assert refreshed.status_code == 200
    assert refreshed.json()["encryptedProjectKey"] == _envelope("member-refreshed")
    assert db.query(ProjectVaultKey).count() == 2


@pytest.mark.parametrize("role", [RoleEnum.member, RoleEnum.viewer])
def test_non_manager_cannot_initialize_even_an_empty_project(client, db, role):
    admin, project, _ = _setup(client, db)
    member = _make_user(db, email="nonmanager@test.com")
    _assign_member(db, project_id=project.id, user_id=member.id, role=role)

    response = _put(client, _login(client, member.email), project, member, _envelope())

    assert response.status_code == 403
    assert db.query(ProjectVaultKey).count() == 0
    assert _audit_count(db) == 0


def test_outsider_cannot_initialize_or_receive_project_key(client, db):
    admin, project, token = _setup(client, db)
    outsider = _make_user(db, email="outside@test.com")
    assert _put(client, _login(client, outsider.email), project, outsider, _envelope()).status_code == 403
    assert _put(client, token, project, outsider, _envelope()).status_code == 403
    assert db.query(ProjectVaultKey).count() == 0
