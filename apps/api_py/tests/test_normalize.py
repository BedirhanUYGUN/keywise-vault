"""Ad/saglayici normalizasyonu (Temizlik plani Adim 2).

Birim testler + API tarafinda validator davranisi. Kurallar
`packages/crypto/src/normalize.ts` ile ayni olmalidir.
"""

import re
from pathlib import Path

import pytest

from app.core.normalize import (
    _PROVIDER_CATALOG,
    fold_to_ascii,
    humanize_key_name,
    normalize_key_name,
    normalize_provider,
    normalize_secret_name,
)
from app.db.models.enums import RoleEnum
from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user


ENCRYPTED_VALUE = {
    "scheme": "zkn-v1",
    "algorithm": "AES-256-GCM",
    "nonce": "nonce-base64url",
    "ciphertext": "ciphertext-base64url",
}


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("personel ac token", "PERSONEL_AC_TOKEN"),
        ("stripe-secret-key", "STRIPE_SECRET_KEY"),
        ("  openai api key  ", "OPENAI_API_KEY"),
        ("ŞİFRE_ÇÖZ", "SIFRE_COZ"),
        ("güncelleme anahtarı", "GUNCELLEME_ANAHTARI"),
        ("API__KEY", "API_KEY"),
        ("_leading_and_trailing_", "LEADING_AND_TRAILING"),
        ("db.url", "DB_URL"),
        ("ALREADY_FINE", "ALREADY_FINE"),
        ("v2 token", "V2_TOKEN"),
        ("", ""),
        ("___", ""),
    ],
)
def test_normalize_key_name(raw, expected):
    assert normalize_key_name(raw) == expected


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("OPENAI", "OpenAI"),
        ("openai", "OpenAI"),
        ("Open AI", "OpenAI"),
        ("Open   AI", "OpenAI"),
        ("FİGMA", "Figma"),
        ("Github Action", "GitHub"),
        ("aws", "AWS"),
        ("postgres", "PostgreSQL"),
        ("hugging face", "Hugging Face"),
        ("  stripe  ", "Stripe"),
    ],
)
def test_normalize_provider(raw, expected):
    assert normalize_provider(raw) == expected


def test_normalize_provider_katalog_disini_uydurmadan_birakir():
    assert normalize_provider("AcmeHub") == "AcmeHub"
    assert normalize_provider("  Ic Sistem  ") == "Ic Sistem"
    assert normalize_provider("") == ""


def test_fold_to_ascii_ve_humanize():
    assert fold_to_ascii("ŞİFRE çöz") == "SIFRE coz"
    assert humanize_key_name("STRIPE_SECRET_KEY") == "Stripe Secret Key"
    assert normalize_secret_name("", "OPENAI_API_KEY") == "Openai Api Key"
    assert normalize_secret_name("  Prod anahtari ", "OPENAI_API_KEY") == "Prod anahtari"


def test_python_katalogu_detect_provider_ile_ayni_saglayicilari_kapsar():
    """detectProvider.ts'e yeni saglayici eklenirse Python katalogu da guncellenmeli."""
    source = (
        Path(__file__).resolve().parents[3]
        / "packages"
        / "crypto"
        / "src"
        / "detectProvider.ts"
    ).read_text(encoding="utf-8")
    ts_providers = set(re.findall(r'provider: "([^"]+)"', source))
    assert ts_providers, "detectProvider.ts icinden saglayici adi okunamadi"
    assert ts_providers <= set(_PROVIDER_CATALOG)


class TestSecretMetadataNormalization:
    def _setup(self, client, db):
        admin = _make_user(db, email="admin@test.com", role=RoleEnum.admin)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id)
        return _login(client, "admin@test.com")

    def _create(self, client, token, **overrides):
        payload = {
            "name": "Stripe Key",
            "provider": "Stripe",
            "type": "key",
            "environment": "dev",
            "keyName": "STRIPE_API_KEY",
            "encryptedValue": ENCRYPTED_VALUE,
            "tags": [],
            "notes": "",
        }
        payload.update(overrides)
        return client.post("/projects/proj/secrets", json=payload, headers=_auth_header(token))

    def test_create_duzensiz_ad_ve_saglayiciyi_normalize_eder(self, client, db):
        token = self._setup(client, db)

        resp = self._create(client, token, keyName="personel ac token", provider="open ai")

        assert resp.status_code == 200
        data = resp.json()
        assert data["keyName"] == "PERSONEL_AC_TOKEN"
        assert data["provider"] == "OpenAI"

    def test_create_bos_ad_key_name_den_turetilir(self, client, db):
        token = self._setup(client, db)

        resp = self._create(client, token, name="   ", keyName="openai api key")

        assert resp.status_code == 200
        assert resp.json()["name"] == "Openai Api Key"

    def test_update_bos_ad_key_name_den_turetilir(self, client, db):
        token = self._setup(client, db)
        secret_id = self._create(client, token).json()["id"]

        resp = client.patch(
            f"/secrets/{secret_id}",
            json={"name": "", "keyName": "yeni anahtar"},
            headers=_auth_header(token),
        )

        assert resp.status_code == 200
        assert resp.json()["name"] == "Yeni Anahtar"

    def test_create_gecersiz_key_name_422_doner(self, client, db):
        token = self._setup(client, db)

        resp = self._create(client, token, keyName="___")

        assert resp.status_code == 422

    def test_create_ayni_ada_dusen_ikinci_kayit_409_doner(self, client, db):
        token = self._setup(client, db)
        assert self._create(client, token, keyName="API_KEY").status_code == 200

        resp = self._create(client, token, keyName="api key")

        assert resp.status_code == 409

    def test_update_duzensiz_ad_ve_saglayiciyi_normalize_eder(self, client, db):
        token = self._setup(client, db)
        created = self._create(client, token)
        secret_id = created.json()["id"]

        resp = client.patch(
            f"/secrets/{secret_id}",
            json={"keyName": "yeni  anahtar", "provider": "GITHUB"},
            headers=_auth_header(token),
        )

        assert resp.status_code == 200
        assert resp.json()["keyName"] == "YENI_ANAHTAR"
        assert resp.json()["provider"] == "GitHub"

    def test_update_mevcut_ada_carpisirsa_409_doner(self, client, db):
        token = self._setup(client, db)
        assert self._create(client, token, keyName="FIRST_KEY").status_code == 200
        second = self._create(client, token, keyName="SECOND_KEY")
        secret_id = second.json()["id"]

        resp = client.patch(
            f"/secrets/{secret_id}",
            json={"keyName": "first key"},
            headers=_auth_header(token),
        )

        assert resp.status_code == 409
