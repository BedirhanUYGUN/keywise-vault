"""Yetkilendirme testleri: rol bazli erisim kontrolleri."""

from tests.conftest import (
    _assign_member,
    _auth_header,
    _login,
    _make_project,
    _make_user,
    _org_of,
)

from app.db.models.enums import RoleEnum


def _encrypted_value(label: str = "cipher"):
    return {
        "scheme": "zkn-v1",
        "algorithm": "AES-256-GCM",
        "nonce": f"nonce-{label}",
        "ciphertext": f"cipher-{label}",
    }


class TestViewerKisitlamalari:
    """Viewer rolu: sadece okuma, CRUD yapamaz."""

    def test_viewer_secret_olusturamaz(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        viewer = _make_user(db, email="viewer@test.com", role=RoleEnum.viewer)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(
            db, project_id=project.id, user_id=viewer.id, role=RoleEnum.viewer
        )
        token = _login(client, "viewer@test.com")

        resp = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "K",
                "encryptedValue": _encrypted_value("viewer-create"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 403

    def test_viewer_secret_guncelleyemez(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        viewer = _make_user(db, email="viewer@test.com", role=RoleEnum.viewer)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        _assign_member(
            db, project_id=project.id, user_id=viewer.id, role=RoleEnum.viewer
        )

        admin_token = _login(client, "admin@test.com")
        resp = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "K",
                "encryptedValue": _encrypted_value("viewer-update"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(admin_token),
        )
        secret_id = resp.json()["id"]

        viewer_token = _login(client, "viewer@test.com")
        resp2 = client.patch(
            f"/secrets/{secret_id}",
            json={"name": "Hacked"},
            headers=_auth_header(viewer_token),
        )
        assert resp2.status_code == 403

    def test_viewer_secret_silemez(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        viewer = _make_user(db, email="viewer@test.com", role=RoleEnum.viewer)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        # Viewer projenin GERCEK uyesi: yetki karari proje rolunden gelmeli.
        _assign_member(
            db, project_id=project.id, user_id=viewer.id, role=RoleEnum.viewer
        )

        admin_token = _login(client, "admin@test.com")
        resp = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "K",
                "encryptedValue": _encrypted_value("viewer-delete"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(admin_token),
        )
        secret_id = resp.json()["id"]

        viewer_token = _login(client, "viewer@test.com")
        resp2 = client.delete(
            f"/secrets/{secret_id}", headers=_auth_header(viewer_token)
        )
        assert resp2.status_code == 403

    def test_viewer_surum_geri_yukleyemez(self, client, db):
        """Geri yukleme bir YAZMA islemidir; proje viewer'i yapamamali.

        Bu kontrol daha once rota katmanindaki global rol kapisi sayesinde
        dolayli calisiyordu. Kapi kalkinca `restore_secret_version` icine
        proje rolu kontrolu eklendi; bu test onu korur.
        """
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        viewer = _make_user(db, email="viewer@test.com", role=RoleEnum.viewer)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        _assign_member(
            db, project_id=project.id, user_id=viewer.id, role=RoleEnum.viewer
        )

        admin_token = _login(client, "admin@test.com")
        created = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "K",
                "encryptedValue": _encrypted_value("restore-v1"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(admin_token),
        )
        secret_id = created.json()["id"]

        # Ikinci surum olustur ki geri yuklenecek bir gecmis olsun.
        client.patch(
            f"/secrets/{secret_id}",
            json={"encryptedValue": _encrypted_value("restore-v2")},
            headers=_auth_header(admin_token),
        )

        viewer_token = _login(client, "viewer@test.com")
        resp = client.post(
            f"/secrets/{secret_id}/versions/1/restore",
            headers=_auth_header(viewer_token),
        )
        assert resp.status_code == 403, resp.text

    def test_viewer_kullanici_olusturamaz(self, client, db):
        """Kullanici ACMA org sahibine ozeldir; LISTELEME herkese acik (kendi org'u)."""
        sahip = _make_user(db, email="owner@test.com", role=RoleEnum.admin)
        _make_user(
            db,
            email="viewer@test.com",
            role=RoleEnum.viewer,
            organization=_org_of(db, sahip),
        )
        token = _login(client, "viewer@test.com")

        resp = client.post(
            "/users",
            json={
                "email": "yeni@test.com",
                "displayName": "Yeni",
                "role": "member",
                "password": "Sifre123!",
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 403

    def test_viewer_yonetilen_proje_goremez(self, client, db):
        """Yonetim listesi artik role gore degil, UYELIGE gore filtreleniyor.

        Viewer'in yonettigi proje olmadigi icin liste bos doner; 403 yerine
        bos 200 dondurmek dogru davranistir (sizacak veri yok).
        """
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        viewer = _make_user(db, email="viewer@test.com", role=RoleEnum.viewer)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        _assign_member(
            db, project_id=project.id, user_id=viewer.id, role=RoleEnum.viewer
        )
        token = _login(client, "viewer@test.com")

        resp = client.get("/projects/manage", headers=_auth_header(token))
        assert resp.status_code == 200, resp.text
        assert resp.json() == []

    def test_import_ucu_herkese_kapali(self, client, db):
        """Plaintext import backend'de devre disi: rol ne olursa olsun 410."""
        _make_user(db, email="viewer@test.com", role=RoleEnum.viewer)
        token = _login(client, "viewer@test.com")

        resp = client.post(
            "/imports/preview",
            json={"content": "KEY=val"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 410, resp.text


class TestMemberKisitlamalari:
    """Member rolu: secret CRUD yapabilir, kullanici/proje yonetemez."""

    def test_member_secret_olusturabilir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        member = _make_user(db, email="member@test.com", role=RoleEnum.member)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(
            db, project_id=project.id, user_id=member.id, role=RoleEnum.member
        )
        token = _login(client, "member@test.com")

        resp = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "MK",
                "encryptedValue": _encrypted_value("member-create"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 200

    def test_member_secret_silemez(self, client, db):
        """Sadece admin secret silebilir."""
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        member = _make_user(db, email="member@test.com", role=RoleEnum.member)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        _assign_member(
            db, project_id=project.id, user_id=member.id, role=RoleEnum.member
        )

        admin_token = _login(client, "admin@test.com")
        resp = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "K2",
                "encryptedValue": _encrypted_value("member-delete"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(admin_token),
        )
        secret_id = resp.json()["id"]

        member_token = _login(client, "member@test.com")
        resp2 = client.delete(
            f"/secrets/{secret_id}", headers=_auth_header(member_token)
        )
        assert resp2.status_code == 403

    def test_member_kullanici_yonetemez(self, client, db):
        """Org uyesi ekibi gorur ama yeni kullanici acamaz (bu org sahibinin isi)."""
        sahip = _make_user(db, email="owner@test.com", role=RoleEnum.admin)
        _make_user(
            db,
            email="member@test.com",
            role=RoleEnum.member,
            organization=_org_of(db, sahip),
        )
        token = _login(client, "member@test.com")

        resp = client.get("/users", headers=_auth_header(token))
        assert resp.status_code == 200

        resp_create = client.post(
            "/users",
            json={
                "email": "new-user@test.com",
                "displayName": "Yeni",
                "role": "member",
                "password": "Sifre123!",
            },
            headers=_auth_header(token),
        )
        assert resp_create.status_code == 403

    def test_member_proje_olusturabilir(self, client, db):
        _make_user(db, email="member@test.com", role=RoleEnum.member)
        token = _login(client, "member@test.com")

        resp = client.post(
            "/projects/manage",
            json={"name": "Hack", "slug": "hack"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 201

    def test_uye_olmadigi_projeye_secret_olusturamaz(self, client, db):
        owner = _make_user(db, email="owner@test.com", role=RoleEnum.admin)
        stranger = _make_user(db, email="stranger@test.com", role=RoleEnum.member)
        _make_project(db, slug="gizli", name="Gizli", created_by=str(owner.id))
        token = _login(client, "stranger@test.com")

        resp = client.post(
            "/projects/gizli/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "HIDDEN_KEY",
                "encryptedValue": _encrypted_value("stranger-create"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 403

    def test_uye_olmadigi_projedeki_secret_id_ile_reveal_edemez(self, client, db):
        """IDOR: stranger known secret_id ile GET /secrets/{id}/reveal -> 403."""
        owner = _make_user(db, email="owner@test.com", role=RoleEnum.admin)
        _make_user(db, email="stranger@test.com", role=RoleEnum.member)
        project = _make_project(db, slug="gizli", name="Gizli", created_by=str(owner.id))
        _assign_member(db, project_id=project.id, user_id=owner.id)
        owner_token = _login(client, "owner@test.com")
        stranger_token = _login(client, "stranger@test.com")

        create_resp = client.post(
            "/projects/gizli/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "HIDDEN_KEY",
                "encryptedValue": _encrypted_value("owner-create"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(owner_token),
        )
        assert create_resp.status_code in (200, 201), create_resp.text
        secret_id = create_resp.json()["id"]

        reveal_resp = client.get(
            f"/secrets/{secret_id}/reveal",
            headers=_auth_header(stranger_token),
        )
        # Reject either with 403 (no access) or 404 (don't leak existence) —
        # both are acceptable. What is NOT acceptable: returning the payload
        # or any 2xx status.
        assert reveal_resp.status_code in (403, 404), (
            f"Stranger reveal must be rejected, got {reveal_resp.status_code}: "
            f"{reveal_resp.text}"
        )
        # Encrypted payload must never leak in the rejection body.
        body = reveal_resp.text
        assert "owner-create" not in body
        assert "encryptedValue" not in body


class TestTokensuzErisim:
    def test_tokensuz_projects(self, client):
        resp = client.get("/projects")
        assert resp.status_code in (401, 403)

    def test_tokensuz_secrets(self, client):
        resp = client.get("/projects/proj/secrets")
        assert resp.status_code in (401, 403)

    def test_tokensuz_users(self, client):
        resp = client.get("/users")
        assert resp.status_code in (401, 403)

    def test_tokensuz_audit(self, client):
        resp = client.get("/audit")
        assert resp.status_code in (401, 403)
