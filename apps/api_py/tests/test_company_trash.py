from uuid import UUID

from sqlalchemy import select

from app.db.models import AccountTypeEnum, Project, RoleEnum, Secret
from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user, _org_of
from tests.test_company_vault_access import install_profile
from tests.test_secrets import _create_secret


def test_company_trash_keeps_data_until_admin_reviews(client, db):
    owner = _make_user(db, email="owner@test.com", display_name="Derya")
    member = _make_user(db, email="member@test.com", display_name="Ada", organization=_org_of(db, owner))
    outsider = _make_user(db, email="outsider@test.com")
    for user in (owner, member, outsider):
        user.account_type = AccountTypeEnum.company
    db.commit()
    project = _make_project(db, slug="company-trash", created_by=member.id)
    project_id = project.id
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member, grant_envs=False,
                   grant_project_operations=True)
    member_token = _login(client, "member@test.com")
    headers = _auth_header(member_token)
    admin = _auth_header(_login(client, "owner@test.com"))
    other = _auth_header(_login(client, "outsider@test.com"))
    parent = f"/projects/manage/{project_id}"
    active = f"/projects/{project.slug}/secrets"
    assert client.get("/projects", headers=admin).json()[0]["managementId"] == str(project_id)
    assert client.patch(parent, json={"description": "Updated by member"}, headers=headers).status_code == 200
    hidden_response = _create_secret(client, member_token, project.slug)
    visible_response = _create_secret(client, member_token, project.slug, keyName="SECOND_KEY")
    assert hidden_response.status_code == visible_response.status_code == 200
    assert client.get(f"{active}?env=dev&forExport=true", headers=headers).status_code == 403
    assert client.get(f"{active}?env=dev&forExport=true", headers=admin).status_code == 200
    hidden_id = hidden_response.json()["id"]
    visible_id = visible_response.json()["id"]

    assert client.delete(f"/secrets/{hidden_id}", headers=headers).status_code == 204
    assert db.scalar(select(Secret.__table__.c.id).where(Secret.__table__.c.id == UUID(hidden_id)))
    assert client.get(f"/secrets/{hidden_id}/reveal", headers=admin).status_code == 404
    assert client.get("/search", params={"q": "STRIPE_API_KEY"}, headers=admin).json()["total"] == 0
    assert [item["id"] for item in client.get(active, headers=admin).json()["items"]] == [visible_id]
    entry = client.get("/trash", headers=headers).json()[0]
    assert entry["status"] == "pending"
    assert entry["kind"] == "secret"
    assert entry["requestedBy"] == "Ada"
    target = f"/trash/{entry['id']}"
    assert client.delete(target, headers=headers).status_code == 403
    assert client.post(f"{target}/restore", headers=headers).status_code == 403
    assert client.get("/trash", headers=other).json() == []
    assert client.post(f"{target}/restore", headers=other).status_code == 404

    assert client.delete(parent, headers=headers).status_code == 204
    assert db.scalar(select(Project.__table__.c.id).where(Project.__table__.c.id == project_id))
    assert client.get("/projects", headers=admin).json() == []
    assert client.get(f"/secrets/{visible_id}/reveal", headers=admin).status_code == 404
    queue = client.get("/trash", headers=admin).json()
    assert [item["kind"] for item in queue] == ["project"]
    project_entry = f"/trash/{queue[0]['id']}"
    assert client.post(f"{project_entry}/restore", headers=admin).status_code == 204
    assert [item["id"] for item in client.get(active, headers=admin).json()["items"]] == [visible_id]
    assert client.post(f"{target}/restore", headers=admin).status_code == 204
    assert len(client.get(active, headers=headers).json()["items"]) == 2
    assert {item["status"] for item in client.get("/trash", headers=headers).json()} == {"restored"}

    assert client.delete(f"/secrets/{hidden_id}", headers=admin).status_code == 204
    next_entry = client.get("/trash", headers=admin).json()[0]
    assert client.delete(f"/trash/{next_entry['id']}", headers=admin).status_code == 204
    assert db.scalar(select(Secret.__table__.c.id).where(Secret.__table__.c.id == UUID(hidden_id))) is None
    assert client.delete(f"/secrets/{visible_id}", headers=headers).status_code == 204
    assert client.delete(parent, headers=admin).status_code == 204
    final_entry = client.get("/trash", headers=admin).json()[0]
    assert client.delete(f"/trash/{final_entry['id']}", headers=admin).status_code == 204
    assert client.post(f"/trash/{final_entry['id']}/restore", headers=admin).status_code == 409
    assert db.scalar(select(Project.__table__.c.id).where(Project.__table__.c.id == project_id)) is None
    assert db.scalar(select(Secret.__table__.c.id).where(Secret.__table__.c.id == UUID(visible_id))) is None
    assert {item["status"] for item in client.get("/trash", headers=headers).json()} == {"restored", "purged"}


def test_company_admin_role_can_be_delegated_within_the_company(client, db):
    owner = _make_user(db, email="owner@test.com")
    org = _org_of(db, owner)
    colleague = _make_user(db, email="colleague@test.com", organization=org)
    colleague.account_type = owner.account_type = AccountTypeEnum.company
    db.commit()
    install_profile(db, colleague)
    admin = _auth_header(_login(client, owner.email))
    colleague_headers = _auth_header(_login(client, colleague.email))
    project = _make_project(db, slug="delegate", created_by=owner.id)
    assert client.get("/projects", headers=colleague_headers).json() == []
    response = client.patch(f"/users/{colleague.id}", json={"companyRole": "admin"}, headers=admin)
    assert response.status_code == 200
    assert response.json()["companyRole"] == "admin"
    assert client.get("/projects", headers=colleague_headers).json()[0]["id"] == project.slug
    assert client.get("/audit", headers=colleague_headers).status_code == 200
    assert client.patch(f"/users/{owner.id}", json={"companyRole": "member"}, headers=colleague_headers).status_code == 403
