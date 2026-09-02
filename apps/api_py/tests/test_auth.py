"""Auth endpoint testleri: login, refresh, logout."""

from datetime import datetime, timezone
from types import SimpleNamespace

from fastapi import HTTPException

from tests.conftest import _auth_header, _login, _make_user

from app.db.models.enums import RoleEnum
from app.api.routes.auth import _resolve_client_ip
from app.db.models import EmailVerificationToken, PasswordResetToken


class TestLogin:
    def test_client_ip_guvenilmeyen_x_forwarded_for_basligini_yoksayar(self):
        request = SimpleNamespace(
            headers={"x-forwarded-for": "203.0.113.1"},
            client=SimpleNamespace(host="10.0.0.5"),
        )

        assert _resolve_client_ip(request) == "10.0.0.5"

    def test_login_basarili(self, client, db):
        _make_user(db, email="user@test.com", password="pass123")
        resp = client.post(
            "/auth/login", json={"email": "user@test.com", "password": "pass123"}
        )
        assert resp.status_code == 200
        data = resp.json()
        assert "accessToken" in data
        assert "refreshToken" in data
        assert data["tokenType"] == "bearer"

    def test_login_yanlis_sifre(self, client, db):
        _make_user(db, email="user@test.com", password="dogru_sifre")
        resp = client.post(
            "/auth/login", json={"email": "user@test.com", "password": "yanlis"}
        )
        assert resp.status_code == 401

    def test_login_olmayan_kullanici(self, client):
        resp = client.post(
            "/auth/login", json={"email": "yok@test.com", "password": "pass"}
        )
        assert resp.status_code == 401

    def test_login_deaktif_kullanici(self, client, db):
        _make_user(
            db,
            email="inactive@test.com",
            password="pass123",
            is_active=False,
        )
        resp = client.post(
            "/auth/login", json={"email": "inactive@test.com", "password": "pass123"}
        )
        assert resp.status_code == 401

    def test_login_supabase_enabled_iken_local_kullanici_supabase_ile_esitlenir(
        self, client, db, monkeypatch
    ):
        user = _make_user(
            db,
            email="bridge@test.com",
            display_name="Bridge User",
            password="pass123",
            role=RoleEnum.member,
        )

        monkeypatch.setattr(
            "app.services.auth_service.get_settings",
            lambda: SimpleNamespace(
                SUPABASE_AUTH_ENABLED=True,
                ACCESS_TOKEN_EXPIRE_MINUTES=30,
                REFRESH_TOKEN_EXPIRE_DAYS=30,
            ),
        )

        state = {"attempt": 0}

        def fake_supabase_login(*, email: str, password: str):
            state["attempt"] += 1
            if state["attempt"] == 1:
                raise HTTPException(status_code=401, detail="Invalid credentials")
            return {
                "accessToken": "supabase-access",
                "refreshToken": "supabase-refresh",
                "tokenType": "bearer",
                "expiresAt": datetime(2030, 1, 1, tzinfo=timezone.utc),
            }

        monkeypatch.setattr(
            "app.services.auth_service.login_with_supabase_password",
            fake_supabase_login,
        )
        monkeypatch.setattr(
            "app.services.auth_service.create_supabase_user",
            lambda **kwargs: {"id": "supabase-user-1"},
        )
        monkeypatch.setattr(
            "app.services.auth_service.resolve_user_from_supabase_token",
            lambda db, access_token: user,
        )

        resp = client.post(
            "/auth/login", json={"email": "bridge@test.com", "password": "pass123"}
        )

        assert resp.status_code == 200
        assert "accessToken" in resp.json()
        assert resp.json()["accessToken"] != "supabase-access"
        db.refresh(user)
        assert user.supabase_user_id == "supabase-user-1"


class TestRefresh:
    def test_refresh_basarili(self, client, db):
        _make_user(db, email="user@test.com", password="pass123")
        login_resp = client.post(
            "/auth/login", json={"email": "user@test.com", "password": "pass123"}
        )
        refresh_token = login_resp.json()["refreshToken"]

        resp = client.post("/auth/refresh", json={"refreshToken": refresh_token})
        assert resp.status_code == 200
        data = resp.json()
        assert "accessToken" in data
        assert "refreshToken" in data

    def test_refresh_gecersiz_token(self, client):
        resp = client.post("/auth/refresh", json={"refreshToken": "invalid-token"})
        assert resp.status_code == 401

    def test_refresh_token_replay_ayni_family_oturumlarini_iptal_eder(self, client, db):
        _make_user(db, email="user@test.com", password="pass123")
        login_resp = client.post(
            "/auth/login", json={"email": "user@test.com", "password": "pass123"}
        )
        old_refresh_token = login_resp.json()["refreshToken"]

        refresh_resp = client.post(
            "/auth/refresh", json={"refreshToken": old_refresh_token}
        )
        assert refresh_resp.status_code == 200
        new_refresh_token = refresh_resp.json()["refreshToken"]

        replay_resp = client.post(
            "/auth/refresh", json={"refreshToken": old_refresh_token}
        )
        assert replay_resp.status_code == 401

        family_resp = client.post(
            "/auth/refresh", json={"refreshToken": new_refresh_token}
        )
        assert family_resp.status_code == 401


class TestPasswordReset:
    def test_reset_password_basarili_olunca_bildirim_maili_gonderilir(
        self, client, db, monkeypatch
    ):
        _make_user(db, email="reset@test.com", password="oldpass123")
        reset_tokens = []
        changed_notifications = []

        monkeypatch.setattr(
            "app.services.email_service.send_password_reset_email",
            lambda email, token: reset_tokens.append(token),
        )
        monkeypatch.setattr(
            "app.services.email_service.send_password_changed_email",
            lambda email: changed_notifications.append(email),
        )

        request_resp = client.post(
            "/auth/forgot-password",
            json={"email": "reset@test.com"},
        )
        assert request_resp.status_code == 200
        assert len(reset_tokens) == 1
        db_token = db.query(PasswordResetToken).one()
        assert db_token.token_hash != reset_tokens[0]
        assert db_token.used_at is None

        resp = client.post(
            "/auth/reset-password",
            json={"token": reset_tokens[0], "newPassword": "Newpass123!"},
        )

        assert resp.status_code == 200
        db.refresh(db_token)
        assert db_token.used_at is not None
        assert changed_notifications == ["reset@test.com"]

    def test_reset_password_token_tekrar_kullanilamaz(self, client, db, monkeypatch):
        _make_user(db, email="reset@test.com", password="oldpass123")
        reset_tokens = []

        monkeypatch.setattr(
            "app.services.email_service.send_password_reset_email",
            lambda email, token: reset_tokens.append(token),
        )
        monkeypatch.setattr(
            "app.services.email_service.send_password_changed_email",
            lambda email: None,
        )

        client.post("/auth/forgot-password", json={"email": "reset@test.com"})
        token = reset_tokens[0]

        first = client.post(
            "/auth/reset-password",
            json={"token": token, "newPassword": "Newpass123!"},
        )
        second = client.post(
            "/auth/reset-password",
            json={"token": token, "newPassword": "Anotherpass123!"},
        )

        assert first.status_code == 200
        assert second.status_code == 400


class TestEmailVerification:
    def test_login_dogrulanmamis_kullanici_icin_403_doner(self, client, db):
        _make_user(
            db,
            email="unverified@test.com",
            password="pass123",
            email_verified=False,
        )
        resp = client.post(
            "/auth/login",
            json={"email": "unverified@test.com", "password": "pass123"},
        )
        assert resp.status_code == 403
        detail = resp.json()["detail"]
        assert detail["code"] == "email_not_verified"
        assert detail["email"] == "unverified@test.com"

    def test_register_dogrulama_maili_atar_ve_kullanici_verified_olmaz(
        self, client, db, monkeypatch
    ):
        captured = []
        monkeypatch.setattr(
            "app.services.email_service.send_email_verification",
            lambda email, token: captured.append((email, token)),
        )

        resp = client.post(
            "/auth/register",
            json={
                "firstName": "Yeni",
                "lastName": "Kullanici",
                "email": "fresh@test.com",
                "password": "Strong1!a",
                "purpose": "personal",
            },
        )
        assert resp.status_code == 201
        assert len(captured) == 1
        sent_email, token = captured[0]
        assert sent_email == "fresh@test.com"
        assert token

        login_resp = client.post(
            "/auth/login",
            json={"email": "fresh@test.com", "password": "Strong1!a"},
        )
        assert login_resp.status_code == 403
        assert login_resp.json()["detail"]["code"] == "email_not_verified"

    def test_verify_email_tokeni_kullanici_dogrular(self, client, db, monkeypatch):
        captured = []
        monkeypatch.setattr(
            "app.services.email_service.send_email_verification",
            lambda email, token: captured.append(token),
        )
        client.post(
            "/auth/register",
            json={
                "firstName": "Yeni",
                "lastName": "Kullanici",
                "email": "verify@test.com",
                "password": "Strong1!a",
                "purpose": "personal",
            },
        )
        token = captured[0]

        resp = client.post("/auth/verify-email", json={"token": token})
        assert resp.status_code == 200

        login_resp = client.post(
            "/auth/login",
            json={"email": "verify@test.com", "password": "Strong1!a"},
        )
        assert login_resp.status_code == 200

    def test_verify_email_idempotent_dogrulanmis_kullanici_icin_200_doner(
        self, client, db, monkeypatch
    ):
        captured = []
        monkeypatch.setattr(
            "app.services.email_service.send_email_verification",
            lambda email, token: captured.append(token),
        )
        client.post(
            "/auth/register",
            json={
                "firstName": "Yeni",
                "lastName": "Kullanici",
                "email": "twice@test.com",
                "password": "Strong1!a",
                "purpose": "personal",
            },
        )
        token = captured[0]

        first = client.post("/auth/verify-email", json={"token": token})
        second = client.post("/auth/verify-email", json={"token": token})

        assert first.status_code == 200
        assert second.status_code == 200

    def test_verify_email_gecersiz_token_400_doner(self, client):
        resp = client.post("/auth/verify-email", json={"token": "gecersiz"})
        assert resp.status_code == 400

    def test_resend_verification_mail_atar(self, client, db, monkeypatch):
        _make_user(
            db,
            email="resend@test.com",
            password="Strong1!a",
            email_verified=False,
        )
        sent = []
        monkeypatch.setattr(
            "app.services.email_service.send_email_verification",
            lambda email, token: sent.append((email, token)),
        )

        resp = client.post(
            "/auth/resend-verification", json={"email": "resend@test.com"}
        )
        assert resp.status_code == 200
        assert len(sent) == 1
        assert sent[0][0] == "resend@test.com"

    def test_resend_verification_dogrulanmis_kullanici_icin_silent_doner(
        self, client, db, monkeypatch
    ):
        _make_user(
            db,
            email="already@test.com",
            password="Strong1!a",
            email_verified=True,
        )
        sent = []
        monkeypatch.setattr(
            "app.services.email_service.send_email_verification",
            lambda email, token: sent.append((email, token)),
        )

        resp = client.post(
            "/auth/resend-verification", json={"email": "already@test.com"}
        )
        assert resp.status_code == 200
        assert sent == []


class TestBootstrap:
    def test_bootstrap_token_olmadan_anonymous_doner(self, client):
        resp = client.post("/auth/bootstrap")

        assert resp.status_code == 200
        assert resp.json() == {"authenticated": False, "user": None, "tokens": None}

    def test_bootstrap_access_token_ile_kullanici_doner(self, client, db):
        _make_user(
            db,
            email="admin@test.com",
            display_name="Admin",
            role=RoleEnum.admin,
        )
        token = _login(client, "admin@test.com")

        resp = client.post("/auth/bootstrap", headers=_auth_header(token))

        assert resp.status_code == 200
        data = resp.json()
        assert data["authenticated"] is True
        assert data["tokens"] is None
        assert data["user"]["email"] == "admin@test.com"
        assert data["user"]["role"] == "admin"

    def test_bootstrap_refresh_token_ile_oturumu_yeniler(self, client, db):
        _make_user(db, email="user@test.com", password="pass123")
        login_resp = client.post(
            "/auth/login", json={"email": "user@test.com", "password": "pass123"}
        )
        refresh_token = login_resp.json()["refreshToken"]
        client.cookies.delete("access_token")

        resp = client.post("/auth/bootstrap", json={"refreshToken": refresh_token})

        assert resp.status_code == 200
        data = resp.json()
        assert data["authenticated"] is True
        assert data["user"]["email"] == "user@test.com"
        assert data["tokens"]["accessToken"]
        assert data["tokens"]["refreshToken"]

    def test_bootstrap_gecersiz_refresh_token_anonymous_doner(self, client):
        resp = client.post("/auth/bootstrap", json={"refreshToken": "invalid-token"})

        assert resp.status_code == 200
        assert resp.json() == {"authenticated": False, "user": None, "tokens": None}


class TestLogout:
    def test_logout_basarili(self, client, db):
        _make_user(db, email="user@test.com", password="pass123")
        login_resp = client.post(
            "/auth/login", json={"email": "user@test.com", "password": "pass123"}
        )
        refresh_token = login_resp.json()["refreshToken"]

        resp = client.post("/auth/logout", json={"refreshToken": refresh_token})
        assert resp.status_code == 200

        # Ayni refresh token ile tekrar refresh yapilamaz
        resp2 = client.post("/auth/refresh", json={"refreshToken": refresh_token})
        assert resp2.status_code == 401


class TestMe:
    def test_me_basarili(self, client, db):
        _make_user(
            db, email="admin@test.com", display_name="Admin", role=RoleEnum.admin
        )
        token = _login(client, "admin@test.com")

        resp = client.get("/me", headers=_auth_header(token))
        assert resp.status_code == 200
        data = resp.json()
        assert data["email"] == "admin@test.com"
        assert data["name"] == "Admin"
        assert data["role"] == "admin"

    def test_me_token_olmadan(self, client):
        resp = client.get("/me")
        assert resp.status_code in (401, 403)

    def test_me_preferences_guncelle(self, client, db):
        _make_user(db, email="user@test.com")
        token = _login(client, "user@test.com")

        resp = client.patch(
            "/me/preferences",
            json={"maskValues": False, "clipboardSeconds": 60},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["preferences"]["maskValues"] is False
        assert data["preferences"]["clipboardSeconds"] == 60

    def test_me_profile_guncelle(self, client, db):
        _make_user(db, email="user@test.com", display_name="Eski Ad")
        token = _login(client, "user@test.com")

        resp = client.patch(
            "/me/profile",
            json={"displayName": "Yeni Ad"},
            headers=_auth_header(token),
        )

        assert resp.status_code == 200
        assert resp.json()["name"] == "Yeni Ad"

    def test_me_sessions_listelenir_ve_sonlandirilir(self, client, db):
        _make_user(db, email="user@test.com", password="pass123")
        login_resp = client.post(
            "/auth/login", json={"email": "user@test.com", "password": "pass123"}
        )
        access_token = login_resp.json()["accessToken"]

        sessions_resp = client.get("/me/sessions", headers=_auth_header(access_token))
        assert sessions_resp.status_code == 200
        sessions = sessions_resp.json()
        assert len(sessions) == 1
        assert sessions[0]["sessionLabel"]

        revoke_resp = client.delete(
            f"/me/sessions/{sessions[0]['id']}", headers=_auth_header(access_token)
        )
        assert revoke_resp.status_code == 200

        sessions_after = client.get("/me/sessions", headers=_auth_header(access_token))
        assert sessions_after.status_code == 200
        assert sessions_after.json() == []
