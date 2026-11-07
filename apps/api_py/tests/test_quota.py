"""Plan kotasi testleri (Faz 3).

Iki ayri sey test ediliyor:

1. **Bugunku politika**: hicbir plan sinirli degil. Odeme entegrasyonu olmadigi
   icin kimse kendi kendine yukseltemez; bir sinir koymak urunun kendi davet
   akisini kilitlerdi.
2. **Mekanizma**: sinir tanimlandiginda gercekten uygulaniyor mu. Bu testler
   sinirlari gecici olarak doldurur; odeme geldiginde `PLANS` icindeki iki
   sayiyi degistirmenin yeterli oldugunu bilerek yaziyoruz.

Kota **backend'de** uygulanir: arayuzde butonu gizlemek yetmez, ayni uclar CLI
ve MCP uzerinden de cagriliyor.
"""

from tests.conftest import (
    _assign_member,
    _auth_header,
    _login,
    _make_project,
    _make_user,
    _org_of,
    _set_plan,
)

from app.db.models.enums import RoleEnum
from app.services.policies.quota_policy import FREE_PLAN, PLANS, PlanLimits, limits_for


def _encrypted_value(label: str):
    return {
        "scheme": "zkn-v1",
        "algorithm": "AES-256-GCM",
        "nonce": f"nonce-{label}",
        "ciphertext": f"cipher-{label}",
    }


def _create_secret(client, token, slug, key_name):
    return client.post(
        f"/projects/{slug}/secrets",
        json={
            "name": key_name,
            "provider": "AWS",
            "type": "key",
            "environment": "dev",
            "keyName": key_name,
            "encryptedValue": _encrypted_value(key_name),
            "tags": [],
            "notes": "",
        },
        headers=_auth_header(token),
    )


def _sinirli_plan(monkeypatch, *, uye=None, sir=None):
    """Ucretsiz plani gecici olarak sinirlar (mekanizma testleri icin)."""
    monkeypatch.setitem(
        PLANS, FREE_PLAN, PlanLimits(label="Ücretsiz", max_members=uye, max_secrets=sir)
    )


# ---------------------------------------------------------------------------
# 1) Bugunku politika: sinir yok
# ---------------------------------------------------------------------------


class TestVarsayilanPolitika:
    def test_hicbir_plan_sinirli_degil(self):
        """Odeme entegrasyonu gelene kadar iki plan da sinirsiz olmali.

        Bu test bilincli bir urun kararini sabitler: biri yanlislikla sinir
        koyarsa burada kirmizi yanar ve karar tekrar konusulur.
        """
        for plan_adi, limits in PLANS.items():
            assert limits.max_members is None, plan_adi
            assert limits.max_secrets is None, plan_adi

    def test_ucretsiz_hesap_ekip_arkadasi_ekleyebilir(self, client, db):
        _make_user(db, email="admin@test.com", plan="free")
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/users",
            json={
                "email": "ikinci@test.com",
                "displayName": "Ikinci",
                "password": "Sifre123!",
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 201, resp.text

    def test_ucretsiz_hesap_kayit_sayisinda_sinirlanmaz(self, client, db):
        admin = _make_user(db, email="admin@test.com", plan="free")
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        for ad in ("BIR", "IKI", "UC", "DORT", "BES"):
            assert _create_secret(client, token, "proj", ad).status_code == 200


# ---------------------------------------------------------------------------
# 2) Mekanizma: sinir tanimlanirsa uygulaniyor mu
# ---------------------------------------------------------------------------


class TestPlanLimits:
    def test_bilinmeyen_plan_ucretsize_duser(self):
        """Guvenli taraf: tanimsiz plan adi kendi basina sinirsizlik vermemeli."""
        assert limits_for("boyle-bir-plan-yok") is PLANS[FREE_PLAN]
        assert limits_for(None) is PLANS[FREE_PLAN]


class TestSecretQuota:
    def _proje(self, client, db, plan="free"):
        admin = _make_user(db, email="admin@test.com", plan=plan)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        return admin, project, _login(client, "admin@test.com")

    def test_sinir_dolunca_yeni_kayit_reddedilir(self, client, db, monkeypatch):
        _sinirli_plan(monkeypatch, uye=1, sir=2)
        _, _, token = self._proje(client, db)

        assert _create_secret(client, token, "proj", "BIR").status_code == 200
        assert _create_secret(client, token, "proj", "IKI").status_code == 200

        resp = _create_secret(client, token, "proj", "UC")
        # 402: kullanici yetkili ama plani yetmiyor (403 "yetkin yok" demek olurdu).
        assert resp.status_code == 402, resp.text
        assert "Ücretsiz" in resp.json()["detail"]

    def test_sinirsiz_planda_kontrol_devreye_girmez(self, client, db, monkeypatch):
        _sinirli_plan(monkeypatch, uye=1, sir=2)
        _, _, token = self._proje(client, db, plan="team")

        for ad in ("BIR", "IKI", "UC", "DORT"):
            assert _create_secret(client, token, "proj", ad).status_code == 200


class TestMemberQuota:
    def test_uye_siniri_dolunca_kullanici_acilamaz(self, client, db, monkeypatch):
        _sinirli_plan(monkeypatch, uye=1)
        _make_user(db, email="admin@test.com", plan="free")
        token = _login(client, "admin@test.com")

        resp = client.post(
            "/users",
            json={
                "email": "ikinci@test.com",
                "displayName": "Ikinci",
                "password": "Sifre123!",
            },
            headers=_auth_header(token),
        )
        assert resp.status_code == 402, resp.text

    def test_uye_siniri_davetle_asilamaz(self, client, db, monkeypatch):
        """Sinir davet uzerinden sessizce asilabilmemeli."""
        _sinirli_plan(monkeypatch, uye=1)
        sahip = _make_user(db, email="owner@test.com", plan="free")
        project = _make_project(db, slug="nova", name="Nova", created_by=str(sahip.id))
        _assign_member(db, project_id=project.id, user_id=sahip.id, role=RoleEnum.admin)
        kod = client.post(
            "/organizations/nova/invites",
            json={"expiresInHours": 24, "maxUses": 5},
            headers=_auth_header(_login(client, "owner@test.com")),
        ).json()["code"]

        _make_user(db, email="disaridan@test.com", plan="free")
        resp = client.post(
            "/organizations/invites/accept",
            json={"code": kod},
            headers=_auth_header(_login(client, "disaridan@test.com")),
        )
        assert resp.status_code == 400, resp.text
        assert "Ücretsiz" in resp.json()["detail"]


# ---------------------------------------------------------------------------
# 3) Kullanim ozeti
# ---------------------------------------------------------------------------


class TestQuotaSnapshot:
    def test_kullanim_sayilari_dogru_doner(self, client, db):
        admin = _make_user(db, email="admin@test.com", plan="free")
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")
        _create_secret(client, token, "proj", "BIR")

        resp = client.get("/me/quota", headers=_auth_header(token))
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["plan"] == "free"
        # Sinir yok ama kullanim yine de gorunur: kullanici ne kadar sey
        # sakladigini bilmek istiyor.
        assert body["members"] == {"used": 1, "limit": None}
        assert body["secrets"] == {"used": 1, "limit": None}

    def test_uye_sayisi_organizasyon_kapsaminda(self, client, db):
        sahip = _make_user(db, email="owner@test.com", plan="team")
        _make_user(db, email="uye@test.com", organization=_org_of(db, sahip))
        # Baska bir kiracinin kullanicisi sayima girmemeli.
        _make_user(db, email="yabanci@baska.com")
        token = _login(client, "owner@test.com")

        body = client.get("/me/quota", headers=_auth_header(token)).json()
        assert body["members"]["used"] == 2

    def test_sinir_tanimliysa_ozette_gorunur(self, client, db, monkeypatch):
        _sinirli_plan(monkeypatch, uye=3, sir=25)
        admin = _make_user(db, email="admin@test.com", plan="free")
        token = _login(client, "admin@test.com")

        body = client.get("/me/quota", headers=_auth_header(token)).json()
        assert body["members"]["limit"] == 3
        assert body["secrets"]["limit"] == 25

        _set_plan(db, admin, "team")
        body = client.get("/me/quota", headers=_auth_header(token)).json()
        assert body["members"]["limit"] is None
