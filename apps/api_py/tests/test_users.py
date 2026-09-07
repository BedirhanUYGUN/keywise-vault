"""Kullanici CRUD testleri."""

from tests.conftest import _auth_header, _login, _make_user, _org_of

from app.db.models import AuditEvent
from app.db.models.enums import RoleEnum


class TestUserList:
    """Kullanici listesi ORGANIZASYON kapsamlidir; global rolle ilgisi yoktur."""

    def test_ayni_organizasyonun_kullanicilari_listelenir(self, client, db):
        sahip = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        _make_user(
            db,
            email="user2@test.com",
            display_name="Ikinci",
            role=RoleEnum.member,
            organization=_org_of(db, sahip),
        )
        token = _login(client, "admin@test.com")

        resp = client.get("/users", headers=_auth_header(token))
        assert resp.status_code == 200
        assert {u["email"] for u in resp.json()} == {"admin@test.com", "user2@test.com"}

    def test_baska_organizasyonun_kullanicisi_gorunmez(self, client, db):
        """Onceden bu davranis TERSI test edilirdi (member herkesi gorurdu).

        Capraz kiraci sizintisiydi; artik yalnizca kendi organizasyonu gorunur.
        """
        _make_user(db, email="member@test.com", role=RoleEnum.member)
        _make_user(db, email="yabanci@baska.com", role=RoleEnum.admin)
        token = _login(client, "member@test.com")

        resp = client.get("/users", headers=_auth_header(token))
        assert resp.status_code == 200
        emails = {u["email"] for u in resp.json()}
        assert emails == {"member@test.com"}
        assert "yabanci@baska.com" not in emails

    def test_viewer_kendi_organizasyonunu_gorebilir(self, client, db):
        """Listeleme artik role degil uyelige bagli: viewer da ekip arkadasini gorur.

        Projeye uye eklerken kime ekleyecegini gormek herkesin ihtiyaci; sizacak
        veri yok cunku kapsam zaten kendi organizasyonu.
        """
        sahip = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        _make_user(
            db,
            email="viewer@test.com",
            role=RoleEnum.viewer,
            organization=_org_of(db, sahip),
        )
        token = _login(client, "viewer@test.com")

        resp = client.get("/users", headers=_auth_header(token))
        assert resp.status_code == 200
        assert {u["email"] for u in resp.json()} == {"admin@test.com", "viewer@test.com"}


class TestUserCreate:
    def test_admin_kullanici_olusturur(self, client, db):
        _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/users",
            json={
                "email": "new@test.com",
                "displayName": "Yeni Kullanici",
                "role": "member",
                "password": "Sifre123!",
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 201
        data = resp.json()
        assert data["email"] == "new@test.com"
        assert data["displayName"] == "Yeni Kullanici"
        assert data["role"] == "member"
        assert data["isActive"] is True

        event = db.query(AuditEvent).filter_by(action="user_created").one()
        assert event.target_type == "user"
        assert str(event.target_id) == data["id"]
        assert event.meta["email"] == "new@test.com"
        assert event.meta["role"] == "member"

    def test_ayni_email_ile_kullanici_olusturulamaz(self, client, db):
        _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        _make_user(db, email="existing@test.com", role=RoleEnum.member)
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/users",
            json={
                "email": "existing@test.com",
                "displayName": "Tekrar",
                "role": "member",
                "password": "Sifre123!",
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 409


class TestUserUpdate:
    def test_admin_kullanici_gunceller(self, client, db):
        sahip = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        target = _make_user(
            db,
            email="target@test.com",
            display_name="Eski Ad",
            role=RoleEnum.member,
            organization=_org_of(db, sahip),
        )
        token = _login(client, "admin@test.com")

        resp = client.patch(
            f"/users/{target.id}",
            json={"displayName": "Yeni Ad", "role": "viewer"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["displayName"] == "Yeni Ad"
        assert data["role"] == "viewer"

        event = db.query(AuditEvent).filter_by(action="user_updated").one()
        assert event.target_type == "user"
        assert event.target_id == target.id
        assert event.meta["changedFields"] == ["displayName", "role"]

    def test_olmayan_kullanici_guncellenemez(self, client, db):
        _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        resp = client.patch(
            "/users/00000000-0000-0000-0000-000000000000",
            json={"displayName": "Yok"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 404

    def test_kullanici_deaktif_edilir(self, client, db):
        sahip = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        target = _make_user(
            db,
            email="target@test.com",
            role=RoleEnum.member,
            organization=_org_of(db, sahip),
        )
        token = _login(client, "admin@test.com")

        resp = client.patch(
            f"/users/{target.id}",
            json={"isActive": False},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["isActive"] is False

        event = db.query(AuditEvent).filter_by(action="user_disabled").one()
        assert event.target_id == target.id
        assert event.meta["isActive"] is False
