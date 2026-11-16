import json

import pytest

from app.db.models import AccountTypeEnum, ProjectVaultKey, RoleEnum, UserVaultProfile
from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user, _org_of
from tests.test_vault_initialization import _envelope


def public_key(name):
    return {"kty": "EC", "crv": "P-256", "x": f"{name}-x", "y": f"{name}-y"}


def install_profile(db, actor):
    key = public_key(actor.display_name)
    db.add(UserVaultProfile(user_id=actor.id, public_key=json.dumps(key), encrypted_private_key="{}", kdf="{}"))
    db.commit()
    return key


@pytest.fixture
def company(client, db):
    owner = _make_user(db, email="owner@test.com", display_name="Owner")
    org = _org_of(db, owner)
    member = _make_user(db, email="member@test.com", display_name="Member", organization=org)
    nominee = _make_user(db, email="nominee@test.com", display_name="Nominee", organization=org)
    for user in (owner, member, nominee):
        user.account_type = AccountTypeEnum.company
    db.commit()
    owner_key, member_key, nominee_key = [install_profile(db, user) for user in (owner, member, nominee)]
    auth = {user.id: _auth_header(_login(client, user.email)) for user in (owner, member, nominee)}
    project = _make_project(db, slug="company-vault", created_by=member.id)
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)
    return owner, member, nominee, owner_key, member_key, nominee_key, auth, project


def legacy_envelope(db, user, project, label):
    db.add(ProjectVaultKey(
        user_id=user.id, project_id=project.id, created_by=user.id, encrypted_project_key=json.dumps(_envelope(label))
    ))
    db.commit()


def test_company_first_key_requires_all_admin_envelopes_and_persists_atomically(client, db, company):
    owner, member, _, owner_key, member_key, _, auth, project = company
    path = f"/projects/manage/{project.slug}"
    put = f"{path}/vault-keys/{member.id}"
    headers = auth[member.id]
    self_payload = {"encryptedProjectKey": _envelope("member")}
    assert client.put(put, headers=headers, json=self_payload).status_code == 409
    assert client.get(f"{path}/vault-key", headers=headers).status_code == 404
    assert client.get(f"{path}/vault-initialization", headers=headers).json() == [
        {"userId": str(owner.id), "publicKey": owner_key}
    ]
    grant = {"userId": str(owner.id), "publicKey": owner_key, "encryptedProjectKey": _envelope("owner")}
    payload = self_payload | {"adminEnvelopes": [grant], "creatorPublicKey": member_key}
    assert client.put(put, headers=headers, json=payload).status_code == 200
    assert client.put(put, headers=headers, json=payload).status_code == 200
    assert client.get(f"{path}/vault-key", headers=auth[owner.id]).json()["encryptedProjectKey"] == grant["encryptedProjectKey"]


def test_company_admin_promotion_requires_envelopes_for_initialized_projects(client, db, company):
    owner, _, nominee, _, _, nominee_key, auth, project = company
    legacy_envelope(db, owner, project, "owner")
    target = f"/users/{nominee.id}"
    headers = auth[owner.id]
    assert client.patch(target, json={"companyRole": "admin"}, headers=headers).status_code == 409
    assert client.get("/me", headers=auth[nominee.id]).json()["companyRole"] == "member"
    plan = client.get(f"{target}/admin-vault", headers=headers)
    assert plan.status_code == 200
    assert plan.json() == {"publicKey": nominee_key, "projects": [
        {"projectId": str(project.id), "encryptedProjectKey": _envelope("owner")}
    ]}
    grant = {"projectId": str(project.id), "encryptedProjectKey": _envelope("nominee")}
    response = client.patch(target, headers=headers, json={
        "companyRole": "admin", "adminVault": {"publicKey": nominee_key, "projects": [grant]},
    })
    assert response.status_code == 200
    assert response.json()["companyRole"] == "admin"
    assert client.get(f"/projects/manage/{project.id}/vault-key", headers=auth[nominee.id]).json()["encryptedProjectKey"] == grant["encryptedProjectKey"]


def test_project_key_holder_can_transfer_legacy_company_keys_without_opening_records(client, db, company):
    owner, member, nominee, owner_key, _, _, auth, project = company
    legacy_envelope(db, member, project, "legacy")
    route = "/me/vault-admin-access"
    assert client.get(route, headers=auth[nominee.id]).json() == []
    plan = client.get(route, headers=auth[member.id])
    assert plan.status_code == 200
    assert plan.json() == [{
        "projectId": str(project.id), "encryptedProjectKey": _envelope("legacy"),
        "recipients": [{"userId": str(owner.id), "publicKey": owner_key}],
    }]
    grant = {"userId": str(owner.id), "publicKey": owner_key, "encryptedProjectKey": _envelope("owner")}
    request = {"projects": [{"projectId": str(project.id), "adminEnvelopes": [grant]}]}
    assert client.put(route, headers=auth[nominee.id], json=request).status_code == 403
    assert client.put(route, headers=auth[member.id], json=request).status_code == 204
    assert client.put(route, headers=auth[member.id], json=request).status_code == 204
    assert client.get(route, headers=auth[member.id]).json() == []
    assert client.get(f"/projects/manage/{project.id}/vault-key", headers=auth[owner.id]).json()["encryptedProjectKey"] == grant["encryptedProjectKey"]
