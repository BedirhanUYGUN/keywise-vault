"""Import / Export testleri."""

from tests.conftest import (
    _assign_member,
    _auth_header,
    _login,
    _make_project,
    _make_user,
)

from app.db.models.enums import RoleEnum


class TestImportPreview:
    def test_preview_plaintext_backend_tarafinda_devre_disi(self, client, db):
        _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/imports/preview",
            json={"content": "[Apollo API]\nSTRIPE_KEY=sk_xxx\nDB_HOST=localhost"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 410
        assert "client tarafinda" in resp.json()["detail"]

    def test_preview_bos_icerik(self, client, db):
        _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/imports/preview",
            json={"content": ""},
            headers=_auth_header(token),
        )
        assert resp.status_code == 410

    def test_preview_viewer_icin_de_devre_disi(self, client, db):
        """Uc herkese kapali (410); rol bazli 403 beklentisi kalkti."""
        _make_user(db, email="viewer@test.com", role=RoleEnum.viewer)
        token = _login(client, "viewer@test.com")

        resp = client.post(
            "/imports/preview",
            json={"content": "KEY=val"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 410, resp.text


class TestImportCommit:
    def test_commit_plaintext_backend_tarafinda_devre_disi(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/imports/commit",
            json={
                "projectId": "proj",
                "environment": "dev",
                "content": "API_KEY=value1\nDB_URL=postgres://",
                "provider": "Imported",
                "type": "key",
                "conflictStrategy": "skip",
                "tags": ["imported"],
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 410
        assert "client tarafinda" in resp.json()["detail"]

    def test_commit_conflict_skip(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/imports/commit",
            json={
                "projectId": "proj",
                "environment": "dev",
                "content": "EXISTING_KEY=new_value",
                "provider": "Imported",
                "type": "key",
                "conflictStrategy": "skip",
                "tags": [],
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 410

    def test_commit_conflict_overwrite(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/imports/commit",
            json={
                "projectId": "proj",
                "environment": "dev",
                "content": "KEY=new",
                "provider": "Imported",
                "type": "key",
                "conflictStrategy": "overwrite",
                "tags": [],
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 410

    def test_commit_new_version_stratejisi_gecersiz(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/imports/commit",
            json={
                "projectId": "proj",
                "environment": "dev",
                "content": "KEY=value",
                "provider": "Imported",
                "type": "key",
                "conflictStrategy": "new_version",
                "tags": [],
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 422


class TestExport:
    def _seed_secrets(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key A",
                "provider": "Imported",
                "type": "key",
                "environment": "dev",
                "keyName": "KEY_A",
                "encryptedValue": {
                    "scheme": "zkn-v1",
                    "algorithm": "AES-256-GCM",
                    "nonce": "nonce-a",
                    "ciphertext": "cipher-a",
                },
                "tags": ["api"],
                "notes": "",
            },
            headers=_auth_header(token),
        )
        client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key B",
                "provider": "Imported",
                "type": "key",
                "environment": "dev",
                "keyName": "KEY_B",
                "encryptedValue": {
                    "scheme": "zkn-v1",
                    "algorithm": "AES-256-GCM",
                    "nonce": "nonce-b",
                    "ciphertext": "cipher-b",
                },
                "tags": ["api"],
                "notes": "",
            },
            headers=_auth_header(token),
        )
        return token

    def test_export_env_formati_backend_tarafinda_devre_disi(self, client, db):
        token = self._seed_secrets(client, db)

        resp = client.get(
            "/exports/proj?env=dev&format=env&reason=automation-export",
            headers=_auth_header(token),
        )
        assert resp.status_code == 410
        assert "client tarafinda" in resp.json()["detail"]

    def test_export_json_formati(self, client, db):
        token = self._seed_secrets(client, db)

        resp = client.get(
            "/exports/proj?env=dev&format=json&reason=automation-export",
            headers=_auth_header(token),
        )
        assert resp.status_code == 410

    def test_export_all_envs(self, client, db):
        token = self._seed_secrets(client, db)

        resp = client.get(
            "/exports/proj/all?format=json&reason=automation-export",
            headers=_auth_header(token),
        )
        assert resp.status_code == 410

    def test_export_viewer_erisemez(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        viewer = _make_user(db, email="viewer@test.com", role=RoleEnum.viewer)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(
            db, project_id=project.id, user_id=viewer.id, role=RoleEnum.viewer
        )
        token = _login(client, "viewer@test.com")

        resp = client.get(
            "/exports/proj?env=dev&format=env&reason=automation-export",
            headers=_auth_header(token),
        )
        assert resp.status_code == 403

    def test_export_tag_filtresi(self, client, db):
        token = self._seed_secrets(client, db)

        resp = client.get(
            "/exports/proj?env=dev&format=json&tag=api&reason=automation-export",
            headers=_auth_header(token),
        )
        assert resp.status_code == 410

    def test_export_olmayan_tag(self, client, db):
        token = self._seed_secrets(client, db)

        resp = client.get(
            "/exports/proj?env=dev&format=json&tag=nonexistent&reason=automation-export",
            headers=_auth_header(token),
        )
        assert resp.status_code == 410
