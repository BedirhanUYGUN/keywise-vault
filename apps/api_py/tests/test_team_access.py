from sqlalchemy import select

from app.db.models import AccountTypeEnum, ProjectMember, RoleEnum, TeamGrant, TeamMember, User
from app.services.policies.project_access_policy import ProjectAccessPolicy
from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user, _org_of
from tests.test_company_vault_access import install_profile, legacy_envelope, public_key
from tests.test_secrets import _create_secret
from tests.test_vault_initialization import _envelope


def test_company_can_rename_manage_and_remove_a_team_without_removing_direct_access(client, db):
    owner = _make_user(db, email="team-owner@example.com")
    member = _make_user(db, email="team-member@example.com", organization=_org_of(db, owner))
    outsider = _make_user(db, email="other-owner@example.com")
    for user in (owner, member, outsider):
        user.account_type = AccountTypeEnum.company
    db.commit()
    project = _make_project(db, slug="company-team-management", created_by=owner.id)
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.viewer, grant_envs=False)
    admin = _auth_header(_login(client, owner.email))
    recipient = _auth_header(_login(client, member.email))
    outside = _auth_header(_login(client, outsider.email))
    team = client.post("/teams", headers=admin, json={"name": "Platform"}).json()
    foreign_team = client.post("/teams", headers=outside, json={"name": "Outside"}).json()
    path = f"/teams/{team['id']}"
    people = f"/teams/people/{member.id}/teams"
    assert client.patch(path, headers=recipient, json={"name": "Operations"}).status_code == 403
    assert client.patch(path, headers=outside, json={"name": "Operations"}).status_code == 404
    assert client.patch(path, headers=admin, json={"name": "Operations"}).status_code == 204
    assert client.post("/teams", headers=admin, json={"name": "operations"}).status_code == 409
    assert client.put(people, headers=admin, json={"teamIds": [team['id'], foreign_team['id']]}).status_code == 404
    assert client.put(people, headers=admin, json={"teamIds": [team['id']]}).status_code == 204
    assert client.put(f"{path}/projects/{project.id}", headers=admin, json={"environments": [
        {"environment": "prod", "level": "read"},
    ]}).status_code == 204
    assert client.get("/projects", headers=recipient).json()[0]["readEnvironments"] == ["local", "dev", "prod"]
    assert client.delete(path, headers=recipient).status_code == 403
    assert client.delete(path, headers=admin).status_code == 204
    assert client.get("/teams", headers=admin).json()["teams"] == []
    assert client.get("/projects", headers=recipient).json()[0]["readEnvironments"] == ["local", "dev"]


def test_team_vault_queue_tracks_setup_and_only_accepts_the_current_recipient_key(client, db):
    owner = _make_user(db, email="vault-owner@example.com")
    member = _make_user(db, email="vault-member@example.com", organization=_org_of(db, owner))
    outsider = _make_user(db, email="vault-outsider@example.com")
    for user in (owner, member, outsider):
        user.account_type = AccountTypeEnum.company
    db.commit()
    project = _make_project(db, slug="team-vault-project", created_by=owner.id)
    legacy_envelope(db, owner, project, "owner")
    admin = _auth_header(_login(client, owner.email))
    recipient = _auth_header(_login(client, member.email))
    outside = _auth_header(_login(client, outsider.email))
    team = client.post("/teams", headers=admin, json={"name": "Platform", "memberIds": [str(member.id)]}).json()
    team_path = f"/teams/{team['id']}"
    assert client.put(f"{team_path}/projects/{project.id}", headers=admin, json={"environments": [
        {"environment": "dev", "level": "read"}, {"environment": "prod", "level": "read"},
    ]}).status_code == 204
    queue = f"{team_path}/vault-access"
    assert client.get(queue, headers=recipient).status_code == 403
    assert client.get(queue, headers=outside).status_code == 404
    waiting = {"userId": str(member.id), "displayName": member.display_name, "email": member.email, "projectId": str(project.id),
               "projectName": project.name, "vaultConfigured": False}
    assert client.get(queue, headers=admin).json() == [waiting]

    current_key = install_profile(db, member)
    assert client.get(queue, headers=admin).json() == [{**waiting, "vaultConfigured": True}]
    vault = f"/projects/manage/{project.slug}"
    share = f"{vault}/vault-keys/{member.id}?ifMissing=true"
    envelope = {"encryptedProjectKey": _envelope("member")}
    failed = client.put(share, headers=admin, json={**envelope, "recipientPublicKey": public_key("old")})
    assert failed.status_code == 409
    assert client.get(f"{vault}/vault-key", headers=recipient).status_code == 404
    assert client.put(share, headers=admin, json={**envelope, "recipientPublicKey": current_key}).status_code == 200
    assert client.get(queue, headers=admin).json() == []
    assert client.get(f"{vault}/vault-key", headers=recipient).json()["encryptedProjectKey"] == envelope["encryptedProjectKey"]


def test_email_team_invite_registers_the_recipient_with_only_team_permissions(client, db, monkeypatch):
    owner = _make_user(db, email="owner@example.com")
    owner.account_type = AccountTypeEnum.company
    db.commit()
    project = _make_project(db, slug="invite-team-project", created_by=owner.id)
    admin = _auth_header(_login(client, owner.email))
    team = client.post("/teams", headers=admin, json={"name": "Backend"}).json()
    team_path = f"/teams/{team['id']}"
    assert client.put(f"{team_path}/projects/{project.id}", headers=admin, json={"environments": [
        {"environment": "prod", "level": "read", "canExport": False},
    ]}).status_code == 204
    captured = {}
    monkeypatch.setattr("app.services.team_service.send_team_invite_email", lambda email, **kwargs: captured.update(kwargs))
    verification = {}
    monkeypatch.setattr("app.services.email_service.send_email_verification", lambda email, token: verification.update(token=token))
    assert client.post(f"{team_path}/invites/email", headers=admin, json={"email": "invitee@example.com"}).status_code == 200
    first_invite = captured["invite_code"]
    payload = {"firstName": "Ada", "lastName": "Koç", "password": "StrongPass1!", "purpose": "organization",
               "organizationMode": "join", "inviteCode": captured["invite_code"]}
    assert client.post("/auth/register", json={**payload, "email": "wrong@example.com"}).status_code == 403
    registration = client.post("/auth/register", json={**payload, "email": "invitee@example.com"})
    assert registration.status_code == 201
    assert registration.json()["teamName"] == "Backend"
    assert registration.json()["projectId"] is None
    member = db.scalar(select(User).where(User.email == "invitee@example.com"))
    assert member.pending_invite_id is not None
    assert not db.scalar(select(ProjectMember.id).where(ProjectMember.user_id == member.id))
    assert not db.scalar(select(TeamMember).where(TeamMember.user_id == member.id))
    assert client.post("/auth/verify-email", json=verification).status_code == 409
    assert client.post("/auth/verify-email", json={**verification, "authKey": "different"}).status_code == 400
    malformed = "SYNTHETIC_AUTH_KEY_" * 30
    response = client.post("/auth/verify-email", json={**verification, "authKey": malformed})
    assert response.status_code == 400 and malformed not in response.text
    assert client.post("/auth/verify-email", json={**verification, "authKey": payload["password"]}).status_code == 200
    headers = _auth_header(_login(client, member.email, password=payload["password"]))
    assert client.get("/me", headers=headers).json()["companyRole"] == "member"
    projects = client.get("/projects", headers=headers).json()
    assert [(row["id"], row["readEnvironments"]) for row in projects] == [(project.slug, ["prod"])]
    assert client.get(f"/projects/{project.slug}/secrets?env=prod&forExport=true", headers=headers).status_code == 403
    assert client.post(f"{team_path}/invites/email", headers=admin, json={"email": "invitee@example.com"}).status_code == 200
    pending_reinvite = captured["invite_code"]
    assert client.put(f"{team_path}/members", headers=admin, json={"memberIds": []}).status_code == 204
    assert client.get("/projects", headers=headers).json() == []
    assert client.post("/organizations/invites/accept", headers=headers, json={"code": first_invite}).status_code == 400
    assert client.post("/organizations/invites/accept", headers=headers, json={"code": pending_reinvite}).status_code == 400


def test_team_grants_environment_rights_and_revokes_them_on_removal(client, db, monkeypatch):
    owner = _make_user(db, email="owner@test.com")
    member = _make_user(db, email="member@test.com", organization=_org_of(db, owner))
    outsider = _make_user(db, email="outside@test.com")
    for user in (owner, member, outsider):
        user.account_type = AccountTypeEnum.company
    db.commit()
    project = _make_project(db, slug="team-project", created_by=owner.id)
    slug, project_id, member_id = project.slug, str(project.id), str(member.id)
    admin_token = _login(client, owner.email)
    member_token = _login(client, member.email)
    admin, headers = _auth_header(admin_token), _auth_header(member_token)
    outside = _auth_header(_login(client, outsider.email))
    for name in ("local", "dev", "prod"):
        assert _create_secret(client, admin_token, slug, environment=name, name=f"{name}-record").status_code == 200

    assert client.post("/teams", headers=headers, json={"name": "Backend"}).status_code == 403
    response = client.post("/teams", headers=admin, json={"name": "Backend"})
    assert response.status_code == 201
    team = f"/teams/{response.json()['id']}"
    assert client.put(f"{team}/members", headers=outside, json={"memberIds": [member_id]}).status_code == 404
    assert client.put(f"{team}/members", headers=admin, json={"memberIds": [member_id]}).status_code == 204
    assert client.put(f"{team}/projects/{project_id}", headers=admin, json={"environments": [
        {"environment": "dev", "level": "edit", "canExport": True},
        {"environment": "prod", "level": "read", "canExport": False},
    ]}).status_code == 204

    path = f"/projects/{slug}/secrets"
    assert client.get("/projects", headers=headers).json()[0]["readEnvironments"] == ["dev", "prod"]
    assert client.get("/projects", headers=headers).json()[0]["editEnvironments"] == ["dev"]
    assert client.get("/me", headers=headers).json()["assignments"][0]["role"] == "member"
    page = client.get(path, headers=headers).json()
    assert {item["environment"] for item in page["items"]} == {"dev", "prod"}
    assert page["total"] == 2
    assert client.get(f"{path}?env=dev&forExport=true", headers=headers).status_code == 200
    assert client.get(f"{path}?env=prod&forExport=true", headers=headers).status_code == 403
    records = {item["environment"]: item for item in page["items"]}
    assert records["prod"]["encryptedValue"] is None
    search = client.get("/search", params={"project": slug, "environment": "prod"}, headers=headers).json()
    assert search["items"][0]["encryptedValue"] is None
    assert client.get(f"/secrets/{records['prod']['id']}/reveal", headers=headers).json()["encryptedValue"]
    assert client.get(f"{path}?env=dev&forExport=true", headers=headers).json()["items"][0]["encryptedValue"]
    assert client.patch(f"/secrets/{records['dev']['id']}", headers=headers, json={"name": "Edited"}).status_code == 200
    assert client.patch(f"/secrets/{records['prod']['id']}", headers=headers, json={"name": "Blocked"}).status_code == 403
    vault_members = client.get(f"/projects/manage/{project_id}/vault-members", headers=admin).json()
    assert any(row["userId"] == member_id for row in vault_members)
    activity = client.get("/me/activity", headers=headers).json()
    assert "local-record" not in {event["secretName"] for event in activity}
    archive = client.get("/me/export", headers=headers).json()
    assert {secret["environment"] for secret in archive["projects"][0]["secrets"]} == {"dev"}
    assert _create_secret(client, member_token, slug, environment="dev", keyName="NEW_DEV").status_code == 200
    assert _create_secret(client, member_token, slug, environment="prod", keyName="NEW_PROD").status_code == 403
    assert _create_secret(client, member_token, slug, environment="local", keyName="NEW_LOCAL").status_code == 403
    assert client.patch(f"/projects/manage/{project_id}", headers=headers, json={"name": "Changed"}).status_code == 403

    # Revoke export after the route check while retaining read access.
    assert_export = ProjectAccessPolicy.assert_can_export_env

    def revoke_after_export_check(policy, *args):
        assert_export(policy, *args)
        grant = db.scalar(select(TeamGrant).where(TeamGrant.environment == "dev"))
        grant.can_export = False
        db.commit()

    with monkeypatch.context() as patch:
        patch.setattr(ProjectAccessPolicy, "assert_can_export_env", revoke_after_export_check)
        result = client.get(f"{path}?env=dev&forExport=true", headers=headers)
        assert result.status_code == 200 and result.json()["items"] == []

    assert client.get(f"{path}?env=dev", headers=headers).json()["total"] == 2

    assert client.put(f"{team}/members", headers=admin, json={"memberIds": []}).status_code == 204
    assert client.get("/projects", headers=headers).json() == []
    assert client.get(path, headers=headers).status_code == 403
