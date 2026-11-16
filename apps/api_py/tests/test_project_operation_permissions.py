from app.db.models import AccountTypeEnum
from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user, _org_of
from tests.test_secrets import _create_secret


def test_team_project_operations_are_independent_of_record_permissions(client, db):
    owner = _make_user(db, email="project-owner@example.com")
    member = _make_user(db, email="project-member@example.com", organization=_org_of(db, owner))
    owner.account_type = member.account_type = AccountTypeEnum.company
    db.commit()
    project = _make_project(db, slug="project-operations", created_by=owner.id)
    _assign_member(db, project_id=project.id, user_id=owner.id)
    token = _login(client, owner.email)
    admin, user = _auth_header(token), _auth_header(_login(client, member.email))
    assert _create_secret(client, token, project.slug, environment="prod").status_code == 200
    team = client.post("/teams", headers=admin, json={"name": "Platform", "memberIds": [str(member.id)]}).json()
    assign = f"/teams/{team['id']}/projects/{project.id}"
    manage = f"/projects/manage/{project.id}"

    assert client.put(assign, headers=admin, json={"environments": [{"environment": "dev", "level": "edit"}]}).status_code == 204
    assert client.patch(manage, headers=user, json={"name": "Denied"}).status_code == 403
    assert client.delete(manage, headers=user).status_code == 403

    def set_permissions(edit, trash):
        return client.put(assign, headers=admin, json={
            "environments": [], "projectPermissions": {"canEditProject": edit, "canTrashProject": trash},
        })

    assert set_permissions(True, False).status_code == 204
    summary = client.get("/projects", headers=user).json()[0]
    assert summary["canEditProject"] is True and summary["canTrashProject"] is False
    assert summary["readEnvironments"] == summary["editEnvironments"] == summary["exportEnvironments"] == []
    edited = client.patch(manage, headers=user, json={"name": "Updated"})
    assert edited.status_code == 200 and edited.json()["members"] == []
    assert client.get(f"{manage}/vault-key", headers=user).status_code == 403
    assert client.get(f"/projects/{project.slug}/secrets", headers=user).status_code == 403
    assert client.delete(manage, headers=user).status_code == 403

    assert set_permissions(False, True).status_code == 204
    summary = client.get("/projects", headers=user).json()[0]
    assert summary["canEditProject"] is False and summary["canTrashProject"] is True
    assert client.patch(manage, headers=user, json={"name": "Denied"}).status_code == 403
    assert client.delete(manage, headers=user).status_code == 204
    entry = client.get("/trash", headers=admin).json()[0]
    assert entry["kind"] == "project" and entry["status"] == "pending"
    target = f"/trash/{entry['id']}"
    assert client.delete(target, headers=user).status_code == 403
    assert client.post(f"{target}/restore", headers=user).status_code == 403
    assert client.post(f"{target}/restore", headers=admin).status_code == 204
    assert set_permissions(False, False).status_code == 204
    assert client.get("/projects", headers=user).json() == []


def test_direct_project_operation_permissions_stay_separate_from_record_role(client, db):
    owner = _make_user(db, email="direct-owner@example.com")
    member = _make_user(db, email="direct-member@example.com", organization=_org_of(db, owner))
    owner.account_type = member.account_type = AccountTypeEnum.company
    db.commit()
    project = _make_project(db, slug="direct-project-operations", created_by=owner.id)
    token = _login(client, owner.email)
    admin, user = _auth_header(token), _auth_header(_login(client, member.email))
    manage = f"/projects/manage/{project.id}"
    assert client.post(f"{manage}/members", headers=admin, json={"userId": str(member.id), "role": "member"}).status_code == 200
    assert client.patch(manage, headers=user, json={"name": "Denied"}).status_code == 403
    assert client.delete(manage, headers=user).status_code == 403
    direct = f"{manage}/members/{member.id}/project-permissions"
    permissions = {"canEditProject": True, "canTrashProject": False}
    assert client.put(direct, headers=user, json=permissions).status_code == 403
    assert client.put(direct, headers=admin, json=permissions).status_code == 204
    assert client.patch(f"{manage}/members/{member.id}", headers=admin, json={"role": "viewer"}).status_code == 200
    assert client.patch(manage, headers=user, json={"name": "Updated"}).status_code == 200
    assert client.delete(manage, headers=user).status_code == 403
