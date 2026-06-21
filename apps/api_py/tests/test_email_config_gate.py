"""E-posta gonderim yapilandirmasi gate'i.

E-posta dogrulamasi login'i bloke ettiginden, mail saglayici hic
yapilandirilmamissa:
  - kayit (register) kullaniciyi OLUSTURMADAN 503 doner (sessiz kalici kilit
    yerine gurultulu hata),
  - /resend-verification de gercek "yapilandirilmamis" durumunu 503 ile yuzeye
    cikarir (eskiden bu dal arka-plan task'i yuzunden erisilemezdi).

Not: conftest e-postayi YAPILANDIRILMIS sayar; bu testler `is_email_configured`'i
tek tek False'a cevirerek yapilandirilmamis durumu simule eder.
"""

from sqlalchemy import select

from app.db.models import User
from tests.conftest import _make_user


def _register_payload(email: str) -> dict:
    return {
        "firstName": "Net",
        "lastName": "User",
        "email": email,
        "password": "StrongPass1!",
        "purpose": "personal",
        "organizationMode": "create",
    }


class TestEmailConfigGate:
    def test_register_email_yapilandirilmamissa_503_ve_kullanici_olusmaz(
        self, client, db, monkeypatch
    ):
        monkeypatch.setattr(
            "app.services.email_service.is_email_configured", lambda: False
        )

        resp = client.post("/auth/register", json=_register_payload("locked@test.com"))

        assert resp.status_code == 503
        # Dogrulanamayacak (kalici 403) bir kullanici olusturulmamali.
        user = db.scalar(select(User).where(User.email == "locked@test.com"))
        assert user is None

    def test_register_email_yapilandirildiysa_201(self, client, db):
        # conftest e-postayi yapilandirilmis sayar -> normal akis 201.
        resp = client.post("/auth/register", json=_register_payload("ok@test.com"))

        assert resp.status_code == 201
        user = db.scalar(select(User).where(User.email == "ok@test.com"))
        assert user is not None
        assert user.email_verified is False

    def test_resend_verification_email_yapilandirilmamissa_503(
        self, client, db, monkeypatch
    ):
        _make_user(
            db,
            email="pending@test.com",
            password="pass123",
            email_verified=False,
        )
        monkeypatch.setattr(
            "app.services.email_service.is_email_configured", lambda: False
        )

        resp = client.post(
            "/auth/resend-verification", json={"email": "pending@test.com"}
        )

        assert resp.status_code == 503
