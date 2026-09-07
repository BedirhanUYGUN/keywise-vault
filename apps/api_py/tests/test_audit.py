"""Audit log testleri."""

from tests.conftest import (
    _assign_member,
    _auth_header,
    _login,
    _make_project,
    _make_user,
    _org_of,
)

from app.db.models import AuditEvent
from app.db.models.enums import RoleEnum


def _encrypted_value(label: str):
    return {
        "scheme": "zkn-v1",
        "algorithm": "AES-256-GCM",
        "nonce": f"nonce-{label}",
        "ciphertext": f"cipher-{label}",
    }


class TestAuditCopy:
    def test_copy_event_kaydedilir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        # Bir secret olustur
        create_resp = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "AWS_KEY",
                "encryptedValue": _encrypted_value("copy"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )
        secret_id = create_resp.json()["id"]

        # Copy event gonder
        resp = client.post(
            "/audit/copy",
            json={"projectId": "proj", "secretId": secret_id},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["ok"] is True
        event = db.query(AuditEvent).filter(AuditEvent.action == "secret_copied").one()
        assert event.meta["secretName"] == "AWS_KEY"

    def test_project_id_olmadan_copy_event_reddedilir(self, client, db):
        _make_user(db, email="member@test.com", role=RoleEnum.member)
        token = _login(client, "member@test.com")

        resp = client.post(
            "/audit/copy",
            json={"secretId": "00000000-0000-0000-0000-000000000001"},
            headers=_auth_header(token),
        )

        assert resp.status_code == 400

    def test_erisim_olmayan_proje_icin_copy_engellenir(self, client, db):
        _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        member = _make_user(db, email="member@test.com", role=RoleEnum.member)
        admin = _make_user(db, email="admin2@test.com", role=RoleEnum.admin)
        project = _make_project(
            db, slug="gizli", name="Gizli", created_by=str(admin.id)
        )
        token = _login(client, "member@test.com")

        resp = client.post(
            "/audit/copy",
            json={"projectId": "gizli", "secretId": "fake-id"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 403


class TestAuditList:
    def test_admin_audit_listeler(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        # Secret olustur (audit event uretir)
        client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "TEST_KEY",
                "encryptedValue": _encrypted_value("list"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )

        resp = client.get("/audit", headers=_auth_header(token))
        assert resp.status_code == 200
        events = resp.json()
        assert len(events) >= 1
        assert events[0]["action"] == "secret_created"

    def test_org_sahibi_olmayan_audit_erisemez(self, client, db):
        """Denetim kaydi tum organizasyonu gosterir: yalnizca org sahibine acik.

        Eskiden olcut global `admin` roluydu; o rol kiraci tanimadigi icin bir
        kiracinin admin'i digerinin denetim kaydini goruyordu.
        """
        sahip = _make_user(db, email="owner@test.com", role=RoleEnum.admin)
        _make_user(
            db,
            email="member@test.com",
            role=RoleEnum.member,
            organization=_org_of(db, sahip),
        )
        token = _login(client, "member@test.com")

        resp = client.get("/audit", headers=_auth_header(token))
        assert resp.status_code == 403

    def test_audit_filtreleme(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        # Secret olustur
        client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "FK",
                "encryptedValue": _encrypted_value("filter"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )

        # Action filtresi
        resp = client.get("/audit?action=secret_created", headers=_auth_header(token))
        assert resp.status_code == 200
        assert all(e["action"] == "secret_created" for e in resp.json())

        # Olmayan action
        resp2 = client.get("/audit?action=nonexistent", headers=_auth_header(token))
        assert resp2.status_code == 200
        assert len(resp2.json()) == 0

class TestMyActivity:
    def test_activity_kullanicinin_kendi_event_lerini_doner(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        # Olusturma uzerinden audit event uretir
        client.post(
            "/projects/proj/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "MINE",
                "encryptedValue": _encrypted_value("mine"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )

        resp = client.get("/me/activity", headers=_auth_header(token))
        assert resp.status_code == 200
        events = resp.json()
        assert len(events) >= 1
        assert any(e["action"] == "secret_created" for e in events)
        assert events[0]["actor"] == "admin@test.com"

    def test_activity_member_olmadigi_projeyi_gormez(self, client, db):
        other_admin = _make_user(db, email="other@test.com", role=RoleEnum.admin)
        member = _make_user(db, email="member@test.com", role=RoleEnum.member)
        secret_project = _make_project(
            db, slug="gizli", name="Gizli", created_by=str(other_admin.id)
        )
        _assign_member(db, project_id=secret_project.id, user_id=other_admin.id)

        # other_admin gizli projede secret olusturur (audit yaratir)
        other_token = _login(client, "other@test.com")
        client.post(
            "/projects/gizli/secrets",
            json={
                "name": "Key",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "SECRET",
                "encryptedValue": _encrypted_value("hidden"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(other_token),
        )

        # member 'gizli'ye uye degil; o event'i gormemeli
        member_token = _login(client, "member@test.com")
        resp = client.get("/me/activity", headers=_auth_header(member_token))
        assert resp.status_code == 200
        events = resp.json()
        for event in events:
            assert event["projectId"] != "gizli"

    def test_activity_since_ile_yalniz_yeni_event_doner(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        client.post(
            "/projects/proj/secrets",
            json={
                "name": "First",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "FIRST",
                "encryptedValue": _encrypted_value("first"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )

        baseline = client.get("/me/activity", headers=_auth_header(token))
        first_event_ts = baseline.json()[0]["occurredAt"]

        # Ayni timestamp ile since gecip yeni event olmadigini dogrula
        resp = client.get(
            f"/me/activity?since={first_event_ts}",
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json() == []

    def test_activity_anonim_kullanici_401(self, client):
        resp = client.get("/me/activity")
        assert resp.status_code in (401, 403)


    def test_secret_silme_eventi_secret_deleted_olarak_kaydedilir(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        token = _login(client, "admin@test.com")

        create_resp = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Silinecek",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "DELETE_ME",
                "encryptedValue": _encrypted_value("delete"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )
        secret_id = create_resp.json()["id"]

        delete_resp = client.delete(f"/secrets/{secret_id}", headers=_auth_header(token))
        assert delete_resp.status_code == 204

        audit_resp = client.get("/audit?action=secret_deleted", headers=_auth_header(token))
        assert audit_resp.status_code == 200
        events = audit_resp.json()
        assert len(events) >= 1
        assert events[0]["action"] == "secret_deleted"
