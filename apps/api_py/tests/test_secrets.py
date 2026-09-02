"""Secret CRUD testleri."""

from tests.conftest import (
    _assign_member,
    _auth_header,
    _login,
    _make_project,
    _make_user,
)

from sqlalchemy import select

from app.core.crypto import encrypt_secret_value
from app.db.models import AuditEvent, Environment, Secret
from app.db.models.enums import RoleEnum


def _create_secret(client, token, project_slug, **overrides):
    encrypted_payload = overrides.pop(
        "encryptedValue",
        {
            "scheme": "zkn-v1",
            "algorithm": "AES-256-GCM",
            "nonce": "nonce-base64url",
            "ciphertext": "ciphertext-base64url",
        },
    )
    payload = {
        "name": "Stripe Key",
        "provider": "Stripe",
        "type": "key",
        "environment": "dev",
        "keyName": "STRIPE_API_KEY",
        "encryptedValue": encrypted_payload,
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
        assert data["encryptionMode"] == "client"
        assert data["valueMasked"] == "********"
        assert "sk_test" not in data["valueMasked"]
        assert "xxx" not in data["valueMasked"]
        assert "payment" in data["tags"]

    def test_plaintext_secret_olusturma_reddedilir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Stripe Key",
                "provider": "Stripe",
                "type": "key",
                "environment": "dev",
                "keyName": "STRIPE_API_KEY",
                "value": "sk_test_xxx",
                "tags": ["payment"],
                "notes": "Test key",
            },
            headers=_auth_header(token),
        )

        assert resp.status_code == 422

    def test_zero_knowledge_secret_backend_decrypt_etmeden_saklanir_ve_doner(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        encrypted_payload = {
            "scheme": "zkn-v1",
            "algorithm": "AES-256-GCM",
            "nonce": "nonce-base64url",
            "ciphertext": "ciphertext-base64url",
        }
        resp = _create_secret(
            client,
            token,
            "proj",
            value=None,
            encryptedValue=encrypted_payload,
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["encryptionMode"] == "client"
        assert data["encryptedValue"] == encrypted_payload
        assert "value" not in data

        secret_id = data["id"]
        reveal_resp = client.get(
            f"/secrets/{secret_id}/reveal",
            headers=_auth_header(token),
        )
        assert reveal_resp.status_code == 200
        reveal_data = reveal_resp.json()
        assert reveal_data["encryptedValue"] == encrypted_payload
        assert "value" not in reveal_data

    def test_zero_knowledge_secret_backend_export_ile_plaintext_uretmez(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        resp = _create_secret(
            client,
            token,
            "proj",
            value=None,
            encryptedValue={
                "scheme": "zkn-v1",
                "algorithm": "AES-256-GCM",
                "nonce": "nonce-base64url",
                "ciphertext": "ciphertext-base64url",
            },
        )
        assert resp.status_code == 200

        export_resp = client.get(
            "/exports/proj?env=dev&format=env&reason=backup",
            headers=_auth_header(token),
        )
        assert export_resp.status_code == 410
        assert "client tarafinda" in export_resp.json()["detail"]

    def test_legacy_backend_encrypted_secret_reveal_plaintext_dondurmez(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")
        env = db.scalar(
            select(Environment).where(
                Environment.project_id == project.id,
                Environment.name == "dev",
            )
        )
        legacy = Secret(
            project_id=project.id,
            environment_id=env.id,
            name="Legacy",
            provider="Internal",
            type="key",
            key_name="LEGACY_KEY",
            value_encrypted=encrypt_secret_value("legacy-plaintext"),
            encryption_mode="backend",
            encrypted_payload=None,
            created_by=admin.id,
            updated_by=admin.id,
        )
        db.add(legacy)
        db.commit()

        reveal_resp = client.get(
            f"/secrets/{legacy.id}/reveal",
            headers=_auth_header(token),
        )

        assert reveal_resp.status_code == 410
        assert "migration" in reveal_resp.json()["detail"]
        assert "legacy-plaintext" not in reveal_resp.text

    def test_legacy_kayit_yukseltme_ile_client_moduna_tasinir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")
        env = db.scalar(
            select(Environment).where(Environment.project_id == project.id, Environment.name == "dev")
        )
        legacy = Secret(
            project_id=project.id, environment_id=env.id, name="Legacy", provider="Internal",
            type="key", key_name="LEGACY_KEY", value_encrypted=encrypt_secret_value("legacy-plaintext"),
            encryption_mode="backend", encrypted_payload=None, created_by=admin.id, updated_by=admin.id,
        )
        db.add(legacy)
        db.commit()

        # Yukseltme icin deger bir kez verilir (audit'e duser).
        up = client.post(f"/secrets/{legacy.id}/legacy-upgrade-value", headers=_auth_header(token))
        assert up.status_code == 200, up.text
        assert up.json()["value"] == "legacy-plaintext"
        assert up.json()["encryptionMode"] == "backend"
        assert db.query(AuditEvent).filter(AuditEvent.action == "secret_legacy_upgrade_revealed").count() == 1

        # Client yeniden sifreleyip PATCH eder -> mod client olur, reveal artik calisir.
        patch = client.patch(
            f"/secrets/{legacy.id}",
            json={"encryptedValue": {"scheme": "zkn-v1", "algorithm": "AES-256-GCM", "nonce": "n", "ciphertext": "c"}},
            headers=_auth_header(token),
        )
        assert patch.status_code == 200, patch.text
        assert patch.json()["encryptionMode"] == "client"
        assert client.get(f"/secrets/{legacy.id}/reveal", headers=_auth_header(token)).status_code == 200

        # Zaten client modunda: 409, deger yok.
        again = client.post(f"/secrets/{legacy.id}/legacy-upgrade-value", headers=_auth_header(token))
        assert again.status_code == 409
        assert "legacy-plaintext" not in again.text

    def test_secret_listelenir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        _create_secret(client, token, "proj", keyName="KEY_1", name="Key 1")
        _create_secret(client, token, "proj", keyName="KEY_2", name="Key 2")

        resp = client.get("/projects/proj/secrets?env=dev", headers=_auth_header(token))
        assert resp.status_code == 200
        data = resp.json()
        assert data["total"] == 2
        assert data["limit"] == 20
        assert data["offset"] == 0
        assert data["hasMore"] is False
        assert len(data["items"]) == 2

    def test_secret_listesi_sayfalanir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        for idx in range(25):
            _create_secret(
                client,
                token,
                "proj",
                keyName=f"KEY_{idx:02d}",
                name=f"Key {idx:02d}",
            )

        first = client.get("/projects/proj/secrets?env=dev", headers=_auth_header(token))
        assert first.status_code == 200
        first_data = first.json()
        assert first_data["total"] == 25
        assert len(first_data["items"]) == 20
        assert first_data["hasMore"] is True

        second = client.get(
            "/projects/proj/secrets?env=dev&limit=20&offset=20",
            headers=_auth_header(token),
        )
        assert second.status_code == 200
        second_data = second.json()
        assert second_data["total"] == 25
        assert len(second_data["items"]) == 5
        assert second_data["hasMore"] is False

    def test_secret_listesi_limit_validasyonu(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        resp = client.get(
            "/projects/proj/secrets?limit=101&offset=0",
            headers=_auth_header(token),
        )
        assert resp.status_code == 422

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
        assert resp.json()["valueMasked"] == "********"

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
        assert len(resp2.json()["items"]) == 0

    def test_secret_reveal(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        encrypted_value = {
            "scheme": "zkn-v1",
            "algorithm": "AES-256-GCM",
            "nonce": "nonce-super",
            "ciphertext": "cipher-super",
        }
        create_resp = _create_secret(client, token, "proj", encryptedValue=encrypted_value)
        secret_id = create_resp.json()["id"]

        resp = client.get(
            f"/secrets/{secret_id}/reveal",
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["encryptedValue"] == encrypted_value
        assert "value" not in resp.json()

    def test_secret_reveal_reason_olmadan_calisir(self, client, db):
        """Reveal artik reason parametresi olmadan calisir."""
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        create_resp = _create_secret(client, token, "proj")
        secret_id = create_resp.json()["id"]

        resp = client.get(f"/secrets/{secret_id}/reveal", headers=_auth_header(token))
        assert resp.status_code == 200

    def test_secret_surumleri_listelenir_ve_geri_yuklenir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        encrypted_v1 = {
            "scheme": "zkn-v1",
            "algorithm": "AES-256-GCM",
            "nonce": "nonce-v1",
            "ciphertext": "cipher-v1",
        }
        encrypted_v2 = {
            "scheme": "zkn-v1",
            "algorithm": "AES-256-GCM",
            "nonce": "nonce-v2",
            "ciphertext": "cipher-v2",
        }
        create_resp = _create_secret(client, token, "proj", encryptedValue=encrypted_v1)
        secret_id = create_resp.json()["id"]

        update_resp = client.patch(
            f"/secrets/{secret_id}",
            json={"encryptedValue": encrypted_v2},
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
        assert versions[0]["maskedValue"] == "********"
        assert any(item["version"] == 1 for item in versions)

        restore_resp = client.post(
            f"/secrets/{secret_id}/versions/1/restore",
            headers=_auth_header(token),
        )
        assert restore_resp.status_code == 200
        restored = restore_resp.json()
        assert restored["version"] == 3
        assert restored["valueMasked"] == "********"

        reveal_resp = client.get(
            f"/secrets/{secret_id}/reveal",
            headers=_auth_header(token),
        )
        assert reveal_resp.status_code == 200
        assert reveal_resp.json()["encryptedValue"] == encrypted_v1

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
        assert len(resp.json()["items"]) == 1
        assert resp.json()["items"][0]["provider"] == "AWS"

        # type filtresi
        resp2 = client.get(
            "/projects/proj/secrets?env=dev&type=token", headers=_auth_header(token)
        )
        assert len(resp2.json()["items"]) == 1
        assert resp2.json()["items"][0]["type"] == "token"

    def test_search_sayfalanir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        for idx in range(22):
            _create_secret(
                client,
                token,
                "proj",
                keyName=f"SEARCH_KEY_{idx:02d}",
                name=f"Search Key {idx:02d}",
            )

        resp = client.get("/search?q=SEARCH_KEY", headers=_auth_header(token))
        assert resp.status_code == 200
        data = resp.json()
        assert data["total"] == 22
        assert len(data["items"]) == 20
        assert data["hasMore"] is True

        resp2 = client.get(
            "/search?q=SEARCH_KEY&limit=20&offset=20",
            headers=_auth_header(token),
        )
        assert resp2.status_code == 200
        data2 = resp2.json()
        assert data2["total"] == 22
        assert len(data2["items"]) == 2
        assert data2["hasMore"] is False


def test_search_proje_filtresi_ile_daraltilir(client, db):
    admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
    p1 = _make_project(db, slug="proj-a", name="Proje A", created_by=str(admin.id))
    p2 = _make_project(db, slug="proj-b", name="Proje B", created_by=str(admin.id))
    _assign_member(db, project_id=p1.id, user_id=admin.id)
    _assign_member(db, project_id=p2.id, user_id=admin.id)
    token = _login(client, "admin@test.com")
    for project in (p1, p2):
        resp = client.post(
            f"/projects/{project.slug}/secrets",
            json={
                "name": f"Key {project.slug}",
                "provider": "Stripe",
                "type": "key",
                "environment": "dev",
                "keyName": f"KEY_{project.slug.upper().replace('-', '_')}",
                "encryptedValue": {
                    "scheme": "zkn-v1",
                    "algorithm": "AES-256-GCM",
                    "nonce": "nonce",
                    "ciphertext": "ciphertext",
                },
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 200, resp.text

    all_resp = client.get("/search", headers=_auth_header(token))
    assert all_resp.status_code == 200
    assert all_resp.json()["total"] == 2

    one = client.get("/search?project=proj-b", headers=_auth_header(token))
    assert one.status_code == 200
    assert [item["projectId"] for item in one.json()["items"]] == ["proj-b"]
