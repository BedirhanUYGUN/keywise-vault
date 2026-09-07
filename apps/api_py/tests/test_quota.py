"""Plan kotasi testleri (Faz 3).

Kota **backend'de** uygulanmali: arayuzde butonu gizlemek yetmez, ayni uclar
CLI ve MCP uzerinden de cagriliyor.

Olculen iki kaynak: organizasyondaki kullanici sayisi ve organizasyonun
projelerindeki sir sayisi.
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
from app.services.policies.quota_policy import PLANS, FREE_PLAN, limits_for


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


class TestPlanLimits:
    def test_bilinmeyen_plan_ucretsize_duser(self):
        """Guvenli taraf: tanimsiz plan adi sinirsiz erisim vermemeli."""
        assert limits_for("boyle-bir-plan-yok") is PLANS[FREE_PLAN]
        assert limits_for(None) is PLANS[FREE_PLAN]

    def test_ekip_planinda_sinir_yok(self):
        limits = limits_for("team")
        assert limits.max_members is None
        assert limits.max_secrets is None


class TestSecretQuota:
    def _proje(self, client, db, plan="free"):
        admin = _make_user(db, email="admin@test.com", plan=plan)
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        return admin, project, _login(client, "admin@test.com")

    def test_sinir_dolunca_yeni_kayit_reddedilir(self, client, db, monkeypatch):
        # Sinira hizli ulasmak icin ucretsiz plan gecici olarak 2 kayda cekildi.
        monkeypatch.setitem(PLANS, FREE_PLAN, limits_for(FREE_PLAN).__class__("Ücretsiz", 1, 2))
        _, _, token = self._proje(client, db)

        assert _create_secret(client, token, "proj", "BIR").status_code == 200
        assert _create_secret(client, token, "proj", "IKI").status_code == 200

        resp = _create_secret(client, token, "proj", "UC")
        assert resp.status_code == 402, resp.text
        assert "Ücretsiz" in resp.json()["detail"]

    def test_ekip_planinda_sinir_uygulanmaz(self, client, db, monkeypatch):
        monkeypatch.setitem(PLANS, FREE_PLAN, limits_for(FREE_PLAN).__class__("Ücretsiz", 1, 2))
        _, _, token = self._proje(client, db, plan="team")

        for ad in ("BIR", "IKI", "UC", "DORT"):
            assert _create_secret(client, token, "proj", ad).status_code == 200


class TestMemberQuota:
    def test_ucretsiz_planda_ikinci_kullanici_acilamaz(self, client, db):
        """Ücretsiz plan tek kişiliktir; ekip kurmak yükseltme gerektirir."""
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

    def test_ekip_planinda_kullanici_acilir(self, client, db):
        _make_user(db, email="admin@test.com", plan="team")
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

    def test_kota_dolu_organizasyona_davetle_girilemez(self, client, db):
        """Plan sınırı davet üzerinden sessizce aşılabilmemeli."""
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


class TestQuotaSnapshot:
    def test_kullanim_ve_sinir_birlikte_doner(self, client, db):
        admin = _make_user(db, email="admin@test.com", plan="free")
        project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")
        _create_secret(client, token, "proj", "BIR")

        resp = client.get("/me/quota", headers=_auth_header(token))
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["plan"] == "free"
        assert body["members"] == {"used": 1, "limit": 1}
        assert body["secrets"]["used"] == 1
        assert body["secrets"]["limit"] == 25

    def test_ekip_planinda_sinir_null_doner(self, client, db):
        sahip = _make_user(db, email="owner@test.com", plan="team")
        _make_user(db, email="uye@test.com", organization=_org_of(db, sahip))
        token = _login(client, "owner@test.com")

        body = client.get("/me/quota", headers=_auth_header(token)).json()
        assert body["plan"] == "team"
        assert body["members"] == {"used": 2, "limit": None}
        assert body["secrets"]["limit"] is None

    def test_plan_degisince_sinir_da_degisir(self, client, db):
        admin = _make_user(db, email="admin@test.com", plan="free")
        token = _login(client, "admin@test.com")
        assert client.get("/me/quota", headers=_auth_header(token)).json()["plan"] == "free"

        _set_plan(db, admin, "team")
        body = client.get("/me/quota", headers=_auth_header(token)).json()
        assert body["plan"] == "team"
        assert body["members"]["limit"] is None
