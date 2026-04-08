"""Secret CRUD testleri."""

from tests.conftest import (
    _assign_member,
    _auth_header,
    _login,
    _make_project,
    _make_user,
)

from app.db.models.enums import RoleEnum


def _create_secret(client, token, project_slug, **overrides):
    payload = {
        "name": "Stripe Key",
        "provider": "Stripe",
        "type": "key",
        "environment": "dev",
        "keyName": "STRIPE_API_KEY",
        "value": "sk_test_xxx",
        "tags": ["payment"],
        "notes": "Test key",
    }
    payload.update(overrides)
    return client.post(
        f"/projects/{project_slug}/secrets",
        json=payload,
        headers=_auth_header(token),
    )


class TestSecretCRUD:
    def test_secret_olusturulur(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        resp = _create_secret(client, token, "proj")
        assert resp.status_code == 200
        data = resp.json()
        assert data["name"] == "Stripe Key"
        assert data["keyName"] == "STRIPE_API_KEY"
        assert data["environment"] == "dev"
        assert "***" in data["valueMasked"] or "..." in data["valueMasked"]
        assert "payment" in data["tags"]

    def test_secret_listelenir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        _create_secret(client, token, "proj", keyName="KEY_1", name="Key 1")
        _create_secret(client, token, "proj", keyName="KEY_2", name="Key 2")

        resp = client.get("/projects/proj/secrets?env=dev", headers=_auth_header(token))
        assert resp.status_code == 200
        assert len(resp.json()) == 2

    def test_secret_guncellenir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        create_resp = _create_secret(client, token, "proj")
        secret_id = create_resp.json()["id"]

        resp = client.patch(
            f"/secrets/{secret_id}",
            json={"name": "Guncellenmis", "provider": "AWS"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["name"] == "Guncellenmis"
        assert resp.json()["provider"] == "AWS"

    def test_secret_silinir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        create_resp = _create_secret(client, token, "proj")
        secret_id = create_resp.json()["id"]

        resp = client.delete(f"/secrets/{secret_id}", headers=_auth_header(token))
        assert resp.status_code == 204

        # Silindikten sonra bos liste
        resp2 = client.get(
            "/projects/proj/secrets?env=dev", headers=_auth_header(token)
        )
        assert len(resp2.json()) == 0

    def test_secret_reveal(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        create_resp = _create_secret(client, token, "proj", value="super-secret-value")
        secret_id = create_resp.json()["id"]

        resp = client.get(
            f"/secrets/{secret_id}/reveal?reason=debug-check",
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["value"] == "super-secret-value"

    def test_secret_reveal_reason_gerekli_admin_bypass(self, client, db):
        """Admin reason vermeden reveal edebilir (otomatik 'Admin erişimi' sebebi atanir)."""
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        create_resp = _create_secret(client, token, "proj", value="super-secret-value")
        secret_id = create_resp.json()["id"]

        resp = client.get(f"/secrets/{secret_id}/reveal", headers=_auth_header(token))
        assert resp.status_code == 200
        assert resp.json()["value"] == "super-secret-value"

    def test_secret_reveal_reason_gerekli_member_icin(self, client, db):
        """Member reason vermeden reveal edemez, 400 donmeli."""
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        member = _make_user(db, email="member@test.com", role=RoleEnum.member)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)
        admin_token = _login(client, "admin@test.com")
        member_token = _login(client, "member@test.com")

        create_resp = _create_secret(client, admin_token, "proj", value="super-secret-value")
        secret_id = create_resp.json()["id"]

        resp = client.get(f"/secrets/{secret_id}/reveal", headers=_auth_header(member_token))
        assert resp.status_code == 400

    def test_secret_surumleri_listelenir_ve_geri_yuklenir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        create_resp = _create_secret(client, token, "proj", value="value-v1")
        secret_id = create_resp.json()["id"]

        update_resp = client.patch(
            f"/secrets/{secret_id}",
            json={"value": "value-v2"},
            headers=_auth_header(token),
        )
        assert update_resp.status_code == 200
        assert update_resp.json()["version"] == 2

        versions_resp = client.get(
            f"/secrets/{secret_id}/versions",
            headers=_auth_header(token),
        )
        assert versions_resp.status_code == 200
        versions = versions_resp.json()
        assert versions[0]["version"] == 2
        assert versions[0]["isCurrent"] is True
        assert any(item["version"] == 1 for item in versions)

        restore_resp = client.post(
            f"/secrets/{secret_id}/versions/1/restore",
            headers=_auth_header(token),
        )
        assert restore_resp.status_code == 200
        restored = restore_resp.json()
        assert restored["version"] == 3

        reveal_resp = client.get(
            f"/secrets/{secret_id}/reveal?reason=rollback-check",
            headers=_auth_header(token),
        )
        assert reveal_resp.status_code == 200
        assert reveal_resp.json()["value"] == "value-v1"

    def test_secret_filtreleme(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        _create_secret(
            client, token, "proj", keyName="KEY_A", name="A", provider="AWS", type="key"
        )
        _create_secret(
            client,
            token,
            "proj",
            keyName="KEY_B",
            name="B",
            provider="Azure",
            type="token",
        )

        # provider filtresi
        resp = client.get(
            "/projects/proj/secrets?env=dev&provider=AWS", headers=_auth_header(token)
        )
        assert len(resp.json()) == 1
        assert resp.json()[0]["provider"] == "AWS"

        # type filtresi
        resp2 = client.get(
            "/projects/proj/secrets?env=dev&type=token", headers=_auth_header(token)
        )
        assert len(resp2.json()) == 1
        assert resp2.json()[0]["type"] == "token"
