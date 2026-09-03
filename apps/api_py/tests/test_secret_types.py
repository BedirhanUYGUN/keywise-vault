"""Secret tip dogrulamasi (Kapsam genisletme plani Adim 1).

Tip serbesttir (yeni tipler migration istemez) ama slug bicimine sokulur.
Cok alanli tiplerin *icerigi* sunucuya opak kalir; burada yalnizca etiket
dogrulanir.
"""

import pytest

from app.core.normalize import STRUCTURED_SECRET_TYPES, normalize_secret_type
from app.schemas.vault import MAX_SECRET_CIPHERTEXT_CHARS
from app.db.models.enums import RoleEnum
from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user


ENCRYPTED_VALUE = {
    "scheme": "zkn-v1",
    "algorithm": "AES-256-GCM",
    "nonce": "nonce-base64url",
    "ciphertext": "ciphertext-base64url",
}


class TestNormalizeSecretType:
    @pytest.mark.parametrize(
        "raw,expected",
        [
            ("SSH ", "ssh"),
            ("Database", "database"),
            ("key", "key"),
            ("api key", "api-key"),
            ("Şifre", "sifre"),
        ],
    )
    def test_slug_bicimine_getirir(self, raw, expected):
        assert normalize_secret_type(raw) == expected

    @pytest.mark.parametrize("raw", ["", "   ", "bad!", "-baslangic", "x" * 101])
    def test_gecersiz_tip_reddedilir(self, raw):
        with pytest.raises(ValueError):
            normalize_secret_type(raw)

    def test_cok_alanli_tipler_slug_olarak_gecerlidir(self):
        for secret_type in STRUCTURED_SECRET_TYPES:
            assert normalize_secret_type(secret_type) == secret_type


class TestSecretTypeApi:
    def _setup(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        return _login(client, "admin@test.com")

    def _create(self, client, token, secret_type: str):
        return client.post(
            "/projects/proj/secrets",
            json={
                "name": "Prod sunucu",
                "provider": "custom",
                "type": secret_type,
                "environment": "dev",
                "keyName": "PROD_SSH",
                "encryptedValue": ENCRYPTED_VALUE,
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )

    def test_cok_alanli_tip_kabul_edilir(self, client, db):
        token = self._setup(client, db)
        resp = self._create(client, token, "SSH")
        assert resp.status_code == 200, resp.text
        assert resp.json()["type"] == "ssh"

    def test_gecersiz_tip_422_doner(self, client, db):
        token = self._setup(client, db)
        assert self._create(client, token, "ssh!").status_code == 422


class TestFileSecretSize:
    """Dosya sirlari (Adim 3): ciphertext siniri secret'lara ozeldir."""

    def _setup(self, client, db):
        admin = _make_user(db, email="dosya@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="dosya", name="Dosya", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        return _login(client, "dosya@test.com")

    def _create(self, client, token, ciphertext: str, key_name: str = "GCP_SERVICE_ACCOUNT"):
        return client.post(
            "/projects/dosya/secrets",
            json={
                "name": "Servis hesabi",
                "provider": "Google",
                "type": "file",
                "environment": "dev",
                "keyName": key_name,
                "encryptedValue": {**ENCRYPTED_VALUE, "ciphertext": ciphertext},
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        )

    def test_eski_4096_sinirindan_buyuk_kayit_kabul_edilir(self, client, db):
        token = self._setup(client, db)
        resp = self._create(client, token, "a" * 200_000)
        assert resp.status_code == 200, resp.text

    def test_ust_sinirin_uzerindeki_kayit_422_doner(self, client, db):
        token = self._setup(client, db)
        resp = self._create(client, token, "a" * (MAX_SECRET_CIPHERTEXT_CHARS + 1), key_name="COK_BUYUK")
        assert resp.status_code == 422

    def test_vault_zarfi_dar_sinirda_kalir(self, client, db):
        """Private key zarfi buyumez; genis sinir yalnizca secret degerleri icin."""
        from app.schemas.vault import AesGcmEncryptedPayload

        field = AesGcmEncryptedPayload.model_fields["ciphertext"]
        constraint = next(m for m in field.metadata if hasattr(m, "max_length"))
        assert constraint.max_length == 4_096
