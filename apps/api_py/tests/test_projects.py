"""Proje CRUD testleri."""

from datetime import datetime, timedelta, timezone
import pytest

from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user, _org_of

from app.db.models import AuditEvent, Environment, Secret, ServiceToken
from app.db.models.enums import RoleEnum


class TestProjectList:
    @pytest.mark.parametrize("role", [RoleEnum.viewer, RoleEnum.member, RoleEnum.admin])
    @pytest.mark.parametrize("grant_envs", [False, True])
    def test_kart_ozeti_aciklama_ve_yalniz_erisilebilir_ortamlari_sayar(self, client, db, role, grant_envs):
        owner = _make_user(db, email="owner@test.com")
        member = _make_user(db, email="member@test.com")
        project = _make_project(db, slug="summary", name="Summary", created_by=str(owner.id))
        project.description = "Uygulama erişimleri"
        _assign_member(db, project_id=project.id, user_id=member.id, role=role, grant_envs=grant_envs)
        for env in db.query(Environment).filter_by(project_id=project.id).all():
            db.add(Secret(project_id=project.id, environment_id=env.id, name="Sample", provider="Demo", type="key", key_name="DEMO_" + env.name.value, value_encrypted=b"encrypted-only", created_by=owner.id, updated_by=owner.id))
        db.commit()
        token = _login(client, "member@test.com")
        response = client.get("/projects", headers=_auth_header(token))
        assert response.status_code == 200
        summary = response.json()[0]
        assert summary["description"] == "Uygulama erişimleri"
        assert summary["managementId"] == str(project.id)
        assert summary["environmentCounts"] == {"local": 1, "dev": 1, "prod": 1 if grant_envs else 0}
        assert summary["keyCount"] == (3 if grant_envs else 2)
        assert summary["updatedAt"]

    def test_kullaniciya_atanmis_projeleri_listeler(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        project = _make_project(db, slug="proj-1", name="Proje 1", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        resp = client.get("/projects", headers=_auth_header(token))
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) == 1
        assert data[0]["name"] == "Proje 1"
        assert "keyCount" in data[0]

    def test_atanmamis_projeleri_gormez(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        member = _make_user(db, email="member@test.com")
        _make_project(db, slug="gizli", name="Gizli Proje", created_by=str(admin.id))
        token = _login(client, "member@test.com")

        resp = client.get("/projects", headers=_auth_header(token))
        assert resp.status_code == 200
        assert len(resp.json()) == 0


class TestProjectManageCRUD:
    def test_admin_proje_olusturur(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/projects/manage",
            json={
                "name": "Yeni Proje",
                "slug": "yeni-proje",
                "description": "Aciklama",
                "tags": ["api", "web"],
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 201
        data = resp.json()
        assert data["name"] == "Yeni Proje"
        assert data["slug"] == "yeni-proje"
        assert "api" in data["tags"]

        event = db.query(AuditEvent).filter_by(action="project_created").one()
        assert event.actor_user_id == admin.id
        assert event.target_type == "project"
        assert str(event.target_id) == data["id"]
        assert event.meta["slug"] == "yeni-proje"

    def test_ayni_slug_ile_olusturulamaz(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        _make_project(db, slug="mevcut", name="Mevcut", created_by=str(admin.id))
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/projects/manage",
            json={"name": "Tekrar", "slug": "mevcut"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 409

    def test_admin_projeyi_gunceller(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        project = _make_project(db, slug="proj", name="Eski", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        resp = client.patch(
            f"/projects/manage/{project.id}",
            json={"name": "Yeni Ad", "tags": ["updated"]},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["name"] == "Yeni Ad"
        assert "updated" in resp.json()["tags"]

        event = db.query(AuditEvent).filter_by(action="project_updated").one()
        assert event.project_id == project.id
        assert event.target_type == "project"
        assert event.meta["changedFields"] == ["name", "tags"]

    def test_admin_projeyi_siler(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        project = _make_project(db, slug="silinecek", name="Silinecek", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        resp = client.delete(f"/projects/manage/{project.id}", headers=_auth_header(token))
        assert resp.status_code == 204

        event = db.query(AuditEvent).filter_by(action="project_deleted").one()
        assert event.target_type == "project"
        assert event.target_id == project.id
        assert event.meta["slug"] == "silinecek"

        # Silinen proje tekrar listelenemez
        resp2 = client.get("/projects/manage", headers=_auth_header(token))
        assert len(resp2.json()) == 0

    def test_member_yonettigi_proje_yoksa_bos_liste_alir(self, client, db):
        _make_user(db, email="member@test.com")
        token = _login(client, "member@test.com")

        resp = client.get("/projects/manage", headers=_auth_header(token))
        assert resp.status_code == 200
        assert resp.json() == []

    def test_member_admin_oldugu_projeyi_yonetebilir(self, client, db):
        owner = _make_user(db, email="owner@test.com")
        member = _make_user(db, email="member@test.com")
        project = _make_project(db, slug="manage-me", name="Manage Me", created_by=str(owner.id))
        _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.admin)
        token = _login(client, "member@test.com")

        list_resp = client.get("/projects/manage", headers=_auth_header(token))
        assert list_resp.status_code == 200
        assert len(list_resp.json()) == 1
        assert list_resp.json()[0]["slug"] == "manage-me"

        update_resp = client.patch(
            f"/projects/manage/{project.id}",
            json={"description": "Updated by member-admin"},
            headers=_auth_header(token),
        )
        assert update_resp.status_code == 200
        assert update_resp.json()["description"] == "Updated by member-admin"

    def test_member_admin_olmadigi_projeyi_yonetemez(self, client, db):
        owner = _make_user(db, email="owner@test.com")
        member = _make_user(db, email="member@test.com")
        project = _make_project(db, slug="forbidden", name="Forbidden", created_by=str(owner.id))
        _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)
        token = _login(client, "member@test.com")

        resp = client.patch(
            f"/projects/manage/{project.id}", json={"name": "Hack"}, headers=_auth_header(token)
        )
        assert resp.status_code == 403

    def test_member_proje_olusturunca_kendisi_admin_olarak_eklenir(self, client, db):
        _make_user(db, email="member@test.com")
        token = _login(client, "member@test.com")

        create_resp = client.post(
            "/projects/manage",
            json={
                "name": "Member Workspace",
                "slug": "member-workspace",
                "description": "Member created",
                "tags": [],
            },
            headers=_auth_header(token),
        )
        assert create_resp.status_code == 201
        created = create_resp.json()

        list_resp = client.get("/projects", headers=_auth_header(token))
        assert list_resp.status_code == 200
        assert any(project["id"] == created["slug"] for project in list_resp.json())


class TestProjectMembers:
    def test_yonetilen_projede_izinleri_uye_ve_ortam_bazinda_dondurur(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        member = _make_user(db, email="member@test.com", organization=_org_of(db, admin))
        projects = [
            _make_project(db, slug=slug, name=slug, created_by=admin.id)
            for slug in ("portal", "integration")
        ]
        for project in projects:
            _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
            _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.viewer, grant_envs=False)
        headers = _auth_header(_login(client, "admin@test.com"))

        for environment, can_read in (("dev", False), ("prod", True)):
            updated = client.post(
                f"/projects/manage/{projects[0].id}/access",
                json={"userId": str(member.id), "environment": environment, "canRead": can_read, "canExport": True},
                headers=headers,
            )
            assert updated.status_code == 200

        response = client.get("/projects/manage", headers=headers)
        assert response.status_code == 200
        permissions = {
            project["slug"]: {
                access["environment"]: (access["canRead"], access["canExport"])
                for access in next(row for row in project["members"] if row["userId"] == str(member.id))["environmentAccess"]
            }
            for project in response.json()
        }
        assert permissions == {
            "portal": {"local": (True, False), "dev": (True, True), "prod": (True, True)},
            "integration": {"local": (True, False), "dev": (True, False), "prod": (False, False)},
        }

        # Viewer membership does not expose the management matrix.
        member_headers = _auth_header(_login(client, "member@test.com"))
        member_response = client.get("/projects/manage", headers=member_headers)
        assert member_response.status_code == 200
        assert member_response.json() == []

    def test_uye_eklenir_ve_cikarilir(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        member = _make_user(db, email="member@test.com")
        project = _make_project(db, slug="proj", name="Test", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        # Uye ekle
        resp = client.post(
            f"/projects/manage/{project.id}/members",
            json={"userId": str(member.id), "role": "member"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["email"] == "member@test.com"

        added_event = db.query(AuditEvent).filter_by(action="member_added").one()
        assert added_event.project_id == project.id
        assert added_event.target_type == "user"
        assert added_event.target_id == member.id
        assert added_event.meta["role"] == "member"

        # Uye cikar
        resp2 = client.delete(
            f"/projects/manage/{project.id}/members/{member.id}", headers=_auth_header(token)
        )
        assert resp2.status_code == 204

        removed_event = db.query(AuditEvent).filter_by(action="member_removed").one()
        assert removed_event.project_id == project.id
        assert removed_event.target_id == member.id

    def test_uye_rolu_guncellenince_audit_kaydi_yazilir(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        member = _make_user(db, email="member@test.com")
        project = _make_project(db, slug="proj", name="Test", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)
        token = _login(client, "admin@test.com")

        resp = client.patch(
            f"/projects/manage/{project.id}/members/{member.id}",
            json={"role": "admin"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200

        event = db.query(AuditEvent).filter_by(action="member_role_changed").one()
        assert event.project_id == project.id
        assert event.target_id == member.id
        assert event.meta["role"] == "admin"

    def test_ortam_erisim_degisikligi_audit_kaydi_yazilir(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        member = _make_user(db, email="member@test.com")
        project = _make_project(db, slug="proj", name="Test", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        resp = client.post(
            f"/projects/manage/{project.id}/access",
            json={
                "userId": str(member.id),
                "environment": "prod",
                "canRead": True,
                "canExport": False,
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 200

        event = db.query(AuditEvent).filter_by(action="env_access_changed").one()
        assert event.project_id == project.id
        assert event.target_id == member.id
        assert event.meta["environment"] == "prod"
        assert event.meta["canRead"] is True
        assert event.meta["canExport"] is False


class TestServiceTokens:
    def test_admin_servis_token_olusturur_ve_listeler(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        create_resp = client.post(
            f"/projects/manage/{project.id}/service-tokens",
            json={"name": "GitHub Actions"},
            headers=_auth_header(token),
        )
        assert create_resp.status_code == 201
        created = create_resp.json()
        assert created["token"].startswith("srv_")

        created_event = db.query(AuditEvent).filter_by(action="service_token_created").one()
        assert created_event.project_id == project.id
        assert created_event.target_type == "service_token"
        assert str(created_event.target_id) == created["id"]
        assert created_event.meta["name"] == "GitHub Actions"

        list_resp = client.get(
            f"/projects/manage/{project.id}/service-tokens", headers=_auth_header(token)
        )
        assert list_resp.status_code == 200
        assert len(list_resp.json()) == 1
        assert list_resp.json()[0]["name"] == "GitHub Actions"

        revoke_resp = client.delete(
            f"/projects/manage/{project.id}/service-tokens/{created['id']}",
            headers=_auth_header(token),
        )
        assert revoke_resp.status_code == 204

        revoked_event = db.query(AuditEvent).filter_by(action="service_token_revoked").one()
        assert revoked_event.project_id == project.id
        assert str(revoked_event.target_id) == created["id"]

    def test_servis_token_ile_plaintext_export_devre_disi(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        secret_resp = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Stripe Key",
                "provider": "Stripe",
                "type": "key",
                "environment": "dev",
                "keyName": "STRIPE_KEY",
                "encryptedValue": {
                    "scheme": "zkn-v1",
                    "algorithm": "AES-256-GCM",
                    "nonce": "nonce",
                    "ciphertext": "ciphertext",
                },
                "tags": ["api"],
                "notes": "test",
            },
            headers=_auth_header(token),
        )
        assert secret_resp.status_code == 200

        create_resp = client.post(
            f"/projects/manage/{project.id}/service-tokens",
            json={"name": "CI Export"},
            headers=_auth_header(token),
        )
        service_token = create_resp.json()["token"]

        export_resp = client.get(
            "/service-access/projects/proj/exports?env=dev&format=env",
            headers={"X-Service-Token": service_token},
        )
        assert export_resp.status_code == 410
        assert "client tarafinda" in export_resp.json()["detail"]

    def test_servis_token_farkli_projeye_erisim_saglayamaz(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        project_a = _make_project(db, slug="proj-a", name="Proje A", created_by=str(admin.id))
        project_b = _make_project(db, slug="proj-b", name="Proje B", created_by=str(admin.id))
        _assign_member(db, project_id=project_a.id, user_id=admin.id, role=RoleEnum.admin)
        _assign_member(db, project_id=project_b.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        create_resp = client.post(
            f"/projects/manage/{project_a.id}/service-tokens",
            json={"name": "CI Export"},
            headers=_auth_header(token),
        )
        service_token = create_resp.json()["token"]

        export_resp = client.get(
            "/service-access/projects/proj-b/exports?env=dev&format=env",
            headers={"X-Service-Token": service_token},
        )

        assert export_resp.status_code == 401

    def test_suresi_dolmus_servis_token_reddedilir(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        create_resp = client.post(
            f"/projects/manage/{project.id}/service-tokens",
            json={"name": "CI Export"},
            headers=_auth_header(token),
        )
        service_token = create_resp.json()["token"]
        row = db.query(ServiceToken).one()
        row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.add(row)
        db.commit()

        export_resp = client.get(
            "/service-access/projects/proj/exports?env=dev&format=env",
            headers={"X-Service-Token": service_token},
        )

        assert export_resp.status_code == 401
