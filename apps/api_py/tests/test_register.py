from types import SimpleNamespace

from sqlalchemy import select

from app.db.models import (
    AccountTypeEnum,
    Organization,
    ProjectInvite,
    ProjectMember,
    RoleEnum,
    User,
)
from tests.conftest import _make_user


class TestRegister:
    def test_open_registration_kapaliyken_davetsiz_kayit_reddedilir(self, client, monkeypatch):
        monkeypatch.setattr(
            "app.services.registration_service.get_settings",
            lambda: SimpleNamespace(ALLOW_OPEN_REGISTRATION=False),
        )

        resp = client.post(
            "/auth/register",
            json={
                "firstName": "Ada",
                "lastName": "Lovelace",
                "email": "ada@example.com",
                "password": "StrongPass1!",
                "purpose": "personal",
                "organizationMode": "create",
            },
        )

        assert resp.status_code == 403

    def test_personel_kaydi_workspace_ve_admin_uyelik_olusturur(self, client, db):
        resp = client.post(
            "/auth/register",
            json={
                "firstName": "Ali",
                "lastName": "Yilmaz",
                "email": "ali@test.com",
                "password": "StrongPass1!",
                "purpose": "personal",
                "organizationMode": "create",
            },
        )

        assert resp.status_code == 201
        body = resp.json()
        assert body["membershipRole"] == "admin"
        assert body["inviteCode"] is None

        user = db.scalar(select(User).where(User.email == "ali@test.com"))
        assert user is not None
        assert user.account_type == AccountTypeEnum.personal

        membership = db.scalar(select(ProjectMember).where(ProjectMember.user_id == user.id))
        assert membership is not None
        assert membership.role == RoleEnum.admin

    def test_organizasyon_olusturma_davet_key_uretir(self, client, db):
        resp = client.post(
            "/auth/register",
            json={
                "firstName": "Ayse",
                "lastName": "Kaya",
                "email": "ayse@test.com",
                "password": "StrongPass1!",
                "purpose": "organization",
                "organizationMode": "create",
                "organizationName": "Nova Labs",
            },
        )

        assert resp.status_code == 201
        body = resp.json()
        assert body["membershipRole"] == "admin"
        assert body["inviteCode"] is not None
        assert len(body["inviteCode"]) == 12

        owner = db.scalar(select(User).where(User.email == "ayse@test.com"))
        assert owner is not None
        assert owner.account_type == AccountTypeEnum.company

        invite = db.scalar(select(ProjectInvite).where(ProjectInvite.created_by == owner.id))
        assert invite is not None
        assert invite.code_hash != body["inviteCode"]

    def test_davet_key_ile_katilan_kullanici_viewer_olur(self, client, db):
        owner_resp = client.post(
            "/auth/register",
            json={
                "firstName": "Org",
                "lastName": "Owner",
                "email": "owner@test.com",
                "password": "StrongPass1!",
                "purpose": "organization",
                "organizationMode": "create",
                "organizationName": "Apollo Team",
            },
        )
        assert owner_resp.status_code == 201
        invite_code = owner_resp.json()["inviteCode"]

        # Kayitla acilan organizasyon `free` plana duser ve ucretsiz planda tek
        # kullanici olabilir. Bu test davet akisini olcuyor, kotayi degil:
        # organizasyona yer aciyoruz. Kota davranisi test_quota.py'de.
        owner = db.scalar(select(User).where(User.email == "owner@test.com"))
        org = db.get(Organization, owner.organization_id)
        org.plan = "team"
        db.add(org)
        db.commit()

        join_resp = client.post(
            "/auth/register",
            json={
                "firstName": "Can",
                "lastName": "Demir",
                "email": "can@test.com",
                "password": "StrongPass1!",
                "purpose": "organization",
                "organizationMode": "join",
                "inviteCode": invite_code,
            },
        )
        assert join_resp.status_code == 201
        body = join_resp.json()
        assert body["membershipRole"] == "viewer"

        user = db.scalar(select(User).where(User.email == "can@test.com"))
        assert user is not None
        assert user.account_type == AccountTypeEnum.company

        membership = db.scalar(select(ProjectMember).where(ProjectMember.user_id == user.id))
        assert membership is not None
        assert membership.role == RoleEnum.viewer

    def test_register_zayif_sifre_icin_422_doner(self, client):
        resp = client.post(
            "/auth/register",
            json={
                "firstName": "Ali",
                "lastName": "Yilmaz",
                "email": "weak@test.com",
                "password": "weakpass",
                "purpose": "personal",
                "organizationMode": "create",
            },
        )
        assert resp.status_code == 422

    def test_register_mevcut_aktif_email_409_doner(self, client, db):
        """Aktif bir kayit varsa ayni e-posta ile tekrar kayit 409 doner."""
        _make_user(db, email="exists@test.com", password="StrongPass1!")

        resp = client.post(
            "/auth/register",
            json={
                "firstName": "Test",
                "lastName": "User",
                "email": "exists@test.com",
                "password": "StrongPass1!",
                "purpose": "personal",
                "organizationMode": "create",
            },
        )

        assert resp.status_code == 409

    def test_register_inaktif_kullanici_yeniden_kayit_olabilir(self, client, db):
        """Inaktif kayit uzerine yazilir; e-posta dogrulamasi sifirlanir."""
        _make_user(db, email="legacy@test.com", password="StrongPass1!", is_active=False)

        resp = client.post(
            "/auth/register",
            json={
                "firstName": "Legacy",
                "lastName": "User",
                "email": "legacy@test.com",
                "password": "StrongPass1!",
                "purpose": "personal",
                "organizationMode": "create",
            },
        )

        assert resp.status_code == 201
        user = db.scalar(select(User).where(User.email == "legacy@test.com"))
        assert user is not None
        assert user.is_active is True
        assert user.email_verified is False

    def test_register_rate_limit_asilirsa_429_doner(self, client, monkeypatch):
        monkeypatch.setattr("app.api.routes.auth.check_rate_limit", lambda **kwargs: False)

        resp = client.post(
            "/auth/register",
            json={
                "firstName": "Ali",
                "lastName": "Yilmaz",
                "email": "ali-limit@test.com",
                "password": "StrongPass1!",
                "purpose": "personal",
                "organizationMode": "create",
            },
        )
        assert resp.status_code == 429
