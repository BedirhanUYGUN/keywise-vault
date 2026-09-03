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


class TestSecretSourceRef:
    """"Nerede kullaniliyor" isaretcisi (Adim 4): runbook'a baglanti, sir degil."""

    def _setup(self, client, db):
        admin = _make_user(db, email="kaynak@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="kaynak", name="Kaynak", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        return _login(client, "kaynak@test.com")

    def _create(self, client, token, source_ref=None):
        payload = {
            "name": "Deploy anahtari",
            "provider": "custom",
            "type": "key",
            "environment": "dev",
            "keyName": "DEPLOY_KEY",
            "encryptedValue": ENCRYPTED_VALUE,
            "tags": [],
            "notes": "",
        }
        if source_ref is not None:
            payload["sourceRef"] = source_ref
        return client.post("/projects/kaynak/secrets", json=payload, headers=_auth_header(token))

    def test_olustururken_kaydedilir_ve_geri_doner(self, client, db):
        token = self._setup(client, db)
        resp = self._create(client, token, "secrets/tbr-project.md#deploy")
        assert resp.status_code == 200, resp.text
        assert resp.json()["sourceRef"] == "secrets/tbr-project.md#deploy"

    def test_verilmezse_bos_kalir(self, client, db):
        token = self._setup(client, db)
        assert self._create(client, token).json()["sourceRef"] is None

    def test_duzenlemede_guncellenir_ve_temizlenir(self, client, db):
        token = self._setup(client, db)
        secret_id = self._create(client, token, "eski/yol.md").json()["id"]

        resp = client.patch(
            f"/secrets/{secret_id}",
            json={"sourceRef": "secrets/seckin-banyo.md#vps"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["sourceRef"] == "secrets/seckin-banyo.md#vps"

        cleared = client.patch(
            f"/secrets/{secret_id}", json={"sourceRef": "  "}, headers=_auth_header(token)
        )
        assert cleared.json()["sourceRef"] is None

    def test_300_karakterden_uzun_isaretci_reddedilir(self, client, db):
        token = self._setup(client, db)
        assert self._create(client, token, "x" * 301).status_code == 422


class TestVersionRetention:
    """Surum saklama politikasi (Adim 3): dosya sirlari gecmisi sisirmesin."""

    def _setup(self, client, db):
        admin = _make_user(db, email="surum@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="surum", name="Surum", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        return _login(client, "surum@test.com")

    def _create(self, client, token):
        return client.post(
            "/projects/surum/secrets",
            json={
                "name": "Deger",
                "provider": "custom",
                "type": "key",
                "environment": "dev",
                "keyName": "ROTATE_ME",
                "encryptedValue": ENCRYPTED_VALUE,
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(token),
        ).json()["id"]

    def _rotate(self, client, token, secret_id, ciphertext):
        return client.patch(
            f"/secrets/{secret_id}",
            json={"encryptedValue": {**ENCRYPTED_VALUE, "ciphertext": ciphertext}},
            headers=_auth_header(token),
        )

    def _versions(self, client, token, secret_id):
        return client.get(f"/secrets/{secret_id}/versions", headers=_auth_header(token)).json()

    def test_kucuk_kayitlarda_20_surum_korunur(self, client, db):
        from app.db.repositories.secret_repo import MAX_SECRET_VERSIONS

        token = self._setup(client, db)
        secret_id = self._create(client, token)
        for i in range(25):
            assert self._rotate(client, token, secret_id, f"cipher-{i}").status_code == 200

        versions = self._versions(client, token, secret_id)
        # Aktif surum + saklanan gecmis; gecmis MAX_SECRET_VERSIONS ile sinirli.
        assert len(versions) <= MAX_SECRET_VERSIONS + 1
        assert versions[0]["isCurrent"] is True

    def test_buyuk_degerlerde_butce_asilinca_en_eskiler_silinir(self, client, db):
        from app.db.repositories.secret_repo import MIN_SECRET_VERSIONS_KEPT

        token = self._setup(client, db)
        secret_id = self._create(client, token)
        # Ust sinira yakin (600 KB) degerler: 4 MB butcesi birkac rotasyonda asilir.
        for i in range(10):
            assert self._rotate(client, token, secret_id, "x" * 600_000 + str(i)).status_code == 200

        versions = self._versions(client, token, secret_id)
        history = len(versions) - 1
        # Butce devreye girdi: 10 rotasyonun hepsi saklanmadi...
        assert history < 10
        # ...ama taban korundu ve en yeni surum her zaman duruyor.
        assert history >= MIN_SECRET_VERSIONS_KEPT
        assert versions[0]["isCurrent"] is True

    def test_geri_yukleme_sonrasi_da_budanir(self, client, db):
        token = self._setup(client, db)
        secret_id = self._create(client, token)
        for i in range(3):
            self._rotate(client, token, secret_id, f"cipher-{i}")

        before = self._versions(client, token, secret_id)
        target = next(v["version"] for v in before if not v["isCurrent"])
        resp = client.post(
            f"/secrets/{secret_id}/versions/{target}/restore", headers=_auth_header(token)
        )
        assert resp.status_code == 200
        after = self._versions(client, token, secret_id)
        assert after[0]["isCurrent"] is True
