"""ADR-009 tek sifre modeli: /me/credentials, zkn-v2 vault profili,
kurtarma anahtariyla / vault silerek sifre sifirlama."""

from tests.conftest import _auth_header, _login, _make_project, _make_user

from app.db.models import AuditEvent, ProjectVaultKey, UserVaultProfile
from app.db.models.enums import RoleEnum

AUTH_KEY_A = "kw2." + "A" * 43
AUTH_KEY_B = "kw2." + "b" * 43


def _v2_profile(x="pub-x", recovery=True):
    profile = {
        "publicKey": {"kty": "EC", "crv": "P-256", "x": x, "y": "pub-y"},
        "encryptedPrivateKey": {
            "scheme": "zkn-v2",
            "algorithm": "AES-256-GCM",
            "nonce": "nonce",
            "ciphertext": "wrapped-with-vault-key",
        },
        "kdf": {"name": "PBKDF2-SHA-256", "iterations": 600000, "salt": "email-salt"},
    }
    if recovery:
        profile["recoveryEnvelope"] = {
            "scheme": "zkn-v2",
            "algorithm": "AES-256-GCM",
            "nonce": "nonce-2",
            "ciphertext": "wrapped-with-recovery-key",
        }
    return profile


def _v1_profile():
    return {
        "publicKey": {"kty": "EC", "crv": "P-256", "x": "pub-x", "y": "pub-y"},
        "encryptedPrivateKey": {
            "scheme": "zkn-v1",
            "algorithm": "AES-256-GCM",
            "nonce": "nonce",
            "ciphertext": "wrapped-with-vault-password",
        },
        "kdf": {"name": "PBKDF2-SHA-256", "iterations": 600000, "salt": "random-salt"},
    }


class TestVaultProfileV2:
    def test_v2_profil_recovery_envelope_ile_kaydedilir_ve_okunur(self, client, db):
        _make_user(db, email="u@test.com")
        token = _login(client, "u@test.com")

        resp = client.put("/me/vault-profile", json=_v2_profile(), headers=_auth_header(token))
        assert resp.status_code == 200
        body = resp.json()
        assert body["encryptedPrivateKey"]["scheme"] == "zkn-v2"
        assert body["recoveryEnvelope"]["ciphertext"] == "wrapped-with-recovery-key"

        get_resp = client.get("/me/vault-profile", headers=_auth_header(token))
        assert get_resp.json()["recoveryEnvelope"]["scheme"] == "zkn-v2"

        audit = db.query(AuditEvent).filter(AuditEvent.action == "vault_profile_updated").one()
        assert audit.meta["scheme"] == "zkn-v2"
        assert audit.meta["hasRecoveryEnvelope"] is True

    def test_v1_profil_recovery_olmadan_hala_kabul_edilir(self, client, db):
        _make_user(db, email="u@test.com")
        token = _login(client, "u@test.com")

        resp = client.put("/me/vault-profile", json=_v1_profile(), headers=_auth_header(token))
        assert resp.status_code == 200
        assert resp.json()["recoveryEnvelope"] is None


class TestAuthKeyLogin:
    def test_turetilmis_auth_key_ile_kayit_ve_login(self, client, db, monkeypatch):
        monkeypatch.setattr(
            "app.services.email_service.send_email_verification", lambda *a, **k: None
        )
        resp = client.post(
            "/auth/register",
            json={
                "firstName": "Ali",
                "lastName": "Veli",
                "email": "ali@test.com",
                "password": AUTH_KEY_A,
                "purpose": "personal",
            },
        )
        assert resp.status_code == 201, resp.text

        from app.db.models import User

        user = db.query(User).filter(User.email == "ali@test.com").one()
        user.email_verified = True
        db.commit()

        login = client.post("/auth/login", json={"email": "ali@test.com", "password": AUTH_KEY_A})
        assert login.status_code == 200
        wrong = client.post("/auth/login", json={"email": "ali@test.com", "password": AUTH_KEY_B})
        assert wrong.status_code == 401

    def test_ham_zayif_sifre_kayitta_reddedilir(self, client):
        resp = client.post(
            "/auth/register",
            json={
                "firstName": "Ali",
                "lastName": "Veli",
                "email": "ali@test.com",
                "password": "zayif",
                "purpose": "personal",
            },
        )
        assert resp.status_code == 422


class TestChangeCredentials:
    def test_legacy_sifre_ve_vault_tek_istekte_tasinir(self, client, db):
        user = _make_user(db, email="u@test.com", password="Legacy123!")
        token = _login(client, "u@test.com", password="Legacy123!")

        resp = client.post(
            "/me/credentials",
            json={
                "currentPassword": "Legacy123!",
                "newPassword": AUTH_KEY_A,
                "vaultProfile": _v2_profile(),
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 200, resp.text

        # Eski sifre artik gecmez, authKey gecer.
        assert (
            client.post(
                "/auth/login", json={"email": "u@test.com", "password": "Legacy123!"}
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/auth/login", json={"email": "u@test.com", "password": AUTH_KEY_A}
            ).status_code
            == 200
        )

        profile = db.query(UserVaultProfile).filter(UserVaultProfile.user_id == user.id).one()
        assert "zkn-v2" in profile.encrypted_private_key
        assert profile.recovery_envelope is not None

        audit = db.query(AuditEvent).filter(AuditEvent.action == "password_changed").one()
        assert audit.meta["method"] == "credentials"
        assert audit.meta["scheme"] == "zkn-v2"

    def test_yanlis_mevcut_sifre_hicbir_seyi_degistirmez(self, client, db):
        user = _make_user(db, email="u@test.com", password="Legacy123!")
        token = _login(client, "u@test.com", password="Legacy123!")

        resp = client.post(
            "/me/credentials",
            json={
                "currentPassword": "Yanlis123!",
                "newPassword": AUTH_KEY_A,
                "vaultProfile": _v2_profile(),
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 400
        assert db.query(UserVaultProfile).filter(UserVaultProfile.user_id == user.id).count() == 0
        assert (
            client.post(
                "/auth/login", json={"email": "u@test.com", "password": "Legacy123!"}
            ).status_code
            == 200
        )

    def test_mevcut_oturum_korunur_digerleri_iptal_edilir(self, client, db):
        _make_user(db, email="u@test.com", password="Legacy123!")
        # Iki ayri oturum ac: biri cookie'li (mevcut), biri baska cihaz.
        other = client.post("/auth/login", json={"email": "u@test.com", "password": "Legacy123!"})
        other_refresh = other.json()["refreshToken"]
        current = client.post("/auth/login", json={"email": "u@test.com", "password": "Legacy123!"})
        current_refresh = current.json()["refreshToken"]
        current_access = current.json()["accessToken"]
        # Secure cookie http://testserver'a otomatik gitmez; mevcut oturumun
        # refresh cookie'sini elle tasi (tarayicida httpOnly cookie olarak gider).
        client.cookies.set("refresh_token", current_refresh)

        resp = client.post(
            "/me/credentials",
            json={
                "currentPassword": "Legacy123!",
                "newPassword": AUTH_KEY_A,
                "vaultProfile": _v2_profile(),
            },
            headers=_auth_header(current_access),
        )
        assert resp.status_code == 200, resp.text

        client.cookies.clear()
        assert client.post("/auth/refresh", json={"refreshToken": other_refresh}).status_code == 401
        assert (
            client.post("/auth/refresh", json={"refreshToken": current_refresh}).status_code == 200
        )

    def test_v2_vaultlu_hesapta_eski_password_endpointi_reddedilir(self, client, db):
        _make_user(db, email="u@test.com", password="Legacy123!")
        token = _login(client, "u@test.com", password="Legacy123!")
        client.put("/me/vault-profile", json=_v2_profile(), headers=_auth_header(token))

        resp = client.patch(
            "/me/password",
            json={"currentPassword": "Legacy123!", "newPassword": "Another123!"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 409


class TestPasswordResetV2:
    def _request_reset(self, client, monkeypatch, email):
        tokens = []
        monkeypatch.setattr(
            "app.services.email_service.send_password_reset_email",
            lambda _email, token: tokens.append(token),
        )
        monkeypatch.setattr(
            "app.services.email_service.send_password_changed_email", lambda _email: None
        )
        client.post("/auth/forgot-password", json={"email": email})
        return tokens[0]

    def test_prepare_vault_profilini_dondurur_ve_tokeni_tuketmez(self, client, db, monkeypatch):
        _make_user(db, email="r@test.com", password="Legacy123!")
        token = _login(client, "r@test.com", password="Legacy123!")
        client.put("/me/vault-profile", json=_v2_profile(), headers=_auth_header(token))
        client.cookies.clear()

        reset_token = self._request_reset(client, monkeypatch, "r@test.com")

        prep = client.post("/auth/reset-password/prepare", json={"token": reset_token})
        assert prep.status_code == 200
        body = prep.json()
        assert body["email"] == "r@test.com"
        assert body["vaultProfile"]["configured"] is True
        assert body["vaultProfile"]["recoveryEnvelope"]["scheme"] == "zkn-v2"

        # Ikinci prepare de calisir: token tuketilmedi.
        assert (
            client.post("/auth/reset-password/prepare", json={"token": reset_token}).status_code
            == 200
        )
        assert (
            client.post("/auth/reset-password/prepare", json={"token": "bogus"}).status_code == 400
        )

    def test_kurtarma_ile_yeniden_sarilmis_profil_kaydedilir(self, client, db, monkeypatch):
        user = _make_user(db, email="r@test.com", password="Legacy123!")
        token = _login(client, "r@test.com", password="Legacy123!")
        client.put("/me/vault-profile", json=_v2_profile(), headers=_auth_header(token))
        client.cookies.clear()
        reset_token = self._request_reset(client, monkeypatch, "r@test.com")

        rewrapped = _v2_profile()
        rewrapped["encryptedPrivateKey"]["ciphertext"] = "rewrapped-with-new-vault-key"
        resp = client.post(
            "/auth/reset-password",
            json={"token": reset_token, "newPassword": AUTH_KEY_B, "vaultProfile": rewrapped},
        )
        assert resp.status_code == 200, resp.text

        profile = db.query(UserVaultProfile).filter(UserVaultProfile.user_id == user.id).one()
        assert "rewrapped-with-new-vault-key" in profile.encrypted_private_key
        assert (
            client.post(
                "/auth/login", json={"email": "r@test.com", "password": AUTH_KEY_B}
            ).status_code
            == 200
        )

        audit = db.query(AuditEvent).filter(AuditEvent.action == "password_reset").one()
        assert audit.meta["vault"] == "rewrapped"

    def test_sifirlamada_public_key_degistirilemez(self, client, db, monkeypatch):
        _make_user(db, email="r@test.com", password="Legacy123!")
        token = _login(client, "r@test.com", password="Legacy123!")
        client.put("/me/vault-profile", json=_v2_profile(), headers=_auth_header(token))
        client.cookies.clear()
        reset_token = self._request_reset(client, monkeypatch, "r@test.com")

        resp = client.post(
            "/auth/reset-password",
            json={
                "token": reset_token,
                "newPassword": AUTH_KEY_B,
                "vaultProfile": _v2_profile(x="other-x"),
            },
        )
        assert resp.status_code == 400

    def test_discard_vault_profili_ve_project_keyleri_siler(self, client, db, monkeypatch):
        user = _make_user(db, email="r@test.com", password="Legacy123!")
        project = _make_project(db, slug="proj", name="Proje", created_by=str(user.id))
        token = _login(client, "r@test.com", password="Legacy123!")
        client.put("/me/vault-profile", json=_v2_profile(), headers=_auth_header(token))
        db.add(
            ProjectVaultKey(
                project_id=project.id,
                user_id=user.id,
                encrypted_project_key='{"x":1}',
                created_by=user.id,
            )
        )
        db.commit()
        client.cookies.clear()
        reset_token = self._request_reset(client, monkeypatch, "r@test.com")

        resp = client.post(
            "/auth/reset-password",
            json={"token": reset_token, "newPassword": AUTH_KEY_B, "discardVault": True},
        )
        assert resp.status_code == 200, resp.text
        assert db.query(UserVaultProfile).filter(UserVaultProfile.user_id == user.id).count() == 0
        assert db.query(ProjectVaultKey).filter(ProjectVaultKey.user_id == user.id).count() == 0

    def test_v2_istemci_profil_vermeden_vaultlu_hesabi_sifirlayamaz(self, client, db, monkeypatch):
        _make_user(db, email="r@test.com", password="Legacy123!")
        token = _login(client, "r@test.com", password="Legacy123!")
        client.put("/me/vault-profile", json=_v2_profile(), headers=_auth_header(token))
        client.cookies.clear()
        reset_token = self._request_reset(client, monkeypatch, "r@test.com")

        resp = client.post(
            "/auth/reset-password", json={"token": reset_token, "newPassword": AUTH_KEY_B}
        )
        assert resp.status_code == 400

    def test_vaultsuz_hesap_sadece_sifre_degistirir(self, client, db, monkeypatch):
        _make_user(db, email="r@test.com", password="Legacy123!")
        reset_token = self._request_reset(client, monkeypatch, "r@test.com")

        resp = client.post(
            "/auth/reset-password", json={"token": reset_token, "newPassword": AUTH_KEY_B}
        )
        assert resp.status_code == 200, resp.text
        assert (
            client.post(
                "/auth/login", json={"email": "r@test.com", "password": AUTH_KEY_B}
            ).status_code
            == 200
        )
