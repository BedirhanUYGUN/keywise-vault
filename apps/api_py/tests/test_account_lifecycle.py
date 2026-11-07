"""Hesap yasam dongusu: veri disa aktarma ve hesap silme (Faz 3).

KVKK m.7 / GDPR m.17 (silme) ve GDPR m.20 (tasinabilirlik).
"""

import pytest
from sqlalchemy import select

from app.db.models import (
    Environment,
    EnvironmentAccess,
    Organization,
    Project,
    ProjectMember,
    Secret,
    User,
)
from app.db.models.enums import EnvironmentEnum, RoleEnum
from tests.conftest import (
    _assign_member,
    _auth_header,
    _login,
    _make_project,
    _make_user,
    _org_of,
)


def _encrypted_value(label: str):
    return {
        "scheme": "zkn-v1",
        "algorithm": "AES-256-GCM",
        "nonce": f"nonce-{label}",
        "ciphertext": f"cipher-{label}",
    }


def _kur(client, db, email="admin@test.com", slug="proj"):
    user = _make_user(db, email=email)
    project = _make_project(db, slug=slug, name="Proje", created_by=str(user.id))
    _assign_member(db, project_id=project.id, user_id=user.id, role=RoleEnum.admin)
    token = _login(client, email)
    resp = client.post(
        f"/projects/{slug}/secrets",
        json={
            "name": "Stripe",
            "provider": "Stripe",
            "type": "key",
            "environment": "dev",
            "keyName": "STRIPE_KEY",
            "encryptedValue": _encrypted_value("stripe"),
            "tags": [],
            "notes": "",
        },
        headers=_auth_header(token),
    )
    assert resp.status_code == 200, resp.text
    return user, project, token


class TestDataExport:
    @pytest.mark.parametrize("role", list(RoleEnum))
    @pytest.mark.parametrize("can_read,can_export", [(False, False), (False, True), (True, False), (True, True)])
    def test_prod_kaydi_icin_okuma_ve_export_izni_birlikte_gerekir(
        self, client, db, role, can_read, can_export
    ):
        owner, project, owner_token = _kur(client, db)
        response = client.post(
            "/projects/proj/secrets",
            json={
                "name": "Production credential",
                "provider": "Cloudflare",
                "type": "token",
                "environment": "prod",
                "keyName": "PROD_CREDENTIAL",
                "encryptedValue": _encrypted_value("restricted-prod"),
                "context": {"description": "restricted-prod-context"},
            },
            headers=_auth_header(owner_token),
        )
        assert response.status_code == 200, response.text
        member = _make_user(db, email="member@test.com", organization=_org_of(db, owner))
        _assign_member(db, project_id=project.id, user_id=member.id, role=role, grant_envs=False)
        prod = db.scalar(select(Environment).where(
            Environment.project_id == project.id, Environment.name == EnvironmentEnum.prod
        ))
        db.add(EnvironmentAccess(
            environment_id=prod.id, user_id=member.id, can_read=can_read, can_export=can_export
        ))
        db.commit()

        result = client.get("/me/export", headers=_auth_header(_login(client, member.email)))
        assert result.status_code == 200, result.text
        exported_project = result.json()["projects"][0]
        assert exported_project["slug"] == "proj"
        assert exported_project["myRole"] == role.value
        expected = can_read and can_export
        assert ("PROD_CREDENTIAL" in result.text) is expected
        assert ("restricted-prod-context" in result.text) is expected
        assert ("cipher-restricted-prod" in result.text) is expected
        # Membership permits reading dev, but must not imply export permission.
        assert "STRIPE_KEY" not in result.text
        assert len(exported_project["secrets"]) == int(expected)

    @pytest.mark.parametrize("environment", [EnvironmentEnum.local, EnvironmentEnum.dev])
    def test_export_izni_degistiginde_sonraki_istege_yansir(self, client, db, environment):
        owner, project, owner_token = _kur(client, db)
        if environment == EnvironmentEnum.local:
            response = client.post(
                "/projects/proj/secrets",
                json={
                    "name": "Local credential", "provider": "Local", "type": "key",
                    "environment": "local", "keyName": "LOCAL_CREDENTIAL",
                    "encryptedValue": _encrypted_value("local"),
                },
                headers=_auth_header(owner_token),
            )
            assert response.status_code == 200, response.text
        member = _make_user(db, email="member@test.com", organization=_org_of(db, owner))
        _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.viewer, grant_envs=False)
        env = db.scalar(select(Environment).where(
            Environment.project_id == project.id, Environment.name == environment
        ))
        access = EnvironmentAccess(environment_id=env.id, user_id=member.id, can_read=True, can_export=False)
        db.add(access)
        db.commit()
        token = _login(client, member.email)

        def records():
            response = client.get("/me/export", headers=_auth_header(token))
            assert response.status_code == 200, response.text
            assert response.json()["user"]["email"] == member.email
            return response.json()["projects"][0]["secrets"]

        assert records() == []
        access.can_export = True
        db.commit()
        assert [record["environment"] for record in records()] == [environment.value]
        access.can_export = False
        db.commit()
        assert records() == []

    def test_disa_aktarma_hesabin_tum_verisini_icerir(self, client, db):
        user, project, token = _kur(client, db)

        resp = client.get("/me/export", headers=_auth_header(token))
        assert resp.status_code == 200, resp.text
        body = resp.json()

        assert body["user"]["email"] == "admin@test.com"
        assert body["organization"]["isOwner"] is True
        assert len(body["projects"]) == 1
        assert body["projects"][0]["slug"] == "proj"
        assert body["projects"][0]["myRole"] == "admin"

        kayit = body["projects"][0]["secrets"][0]
        assert kayit["keyName"] == "STRIPE_KEY"
        assert kayit["environment"] == "dev"

        # Denetim kaydi da kisiye ait veridir.
        assert any(e["action"] == "secret_created" for e in body["auditEvents"])

    def test_kayit_degerleri_sifreli_cikar(self, client, db):
        """Sunucu degerleri zaten cozemez; disa aktarmada da cozulmus gibi
        gosterilmemeli."""
        _, _, token = _kur(client, db)

        body = client.get("/me/export", headers=_auth_header(token)).json()
        kayit = body["projects"][0]["secrets"][0]

        assert kayit["encryptionMode"] == "client"
        assert "cipher-stripe" in kayit["encryptedValue"]
        assert "şifreli" in body["notice"]

    def test_baska_kiracinin_verisi_disa_aktarilmaz(self, client, db):
        _, _, token = _kur(client, db)
        yabanci = _make_user(db, email="yabanci@baska.com")
        _make_project(db, slug="gizli", name="Gizli", created_by=str(yabanci.id))

        govde = client.get("/me/export", headers=_auth_header(token)).text
        assert "gizli" not in govde
        assert "yabanci@baska.com" not in govde

    def test_oturumsuz_disa_aktarma_yapilamaz(self, client, db):
        assert client.get("/me/export").status_code == 401


class TestAccountDeletion:
    def test_yalniz_kullanici_hesabini_siler(self, client, db):
        user, project, token = _kur(client, db)
        user_id = user.id
        project_id = project.id
        org_id = user.organization_id

        resp = client.request(
            "DELETE",
            "/me/account",
            json={"password": "testpass123"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200, resp.text
        assert resp.json()["deleted"] is True
        assert resp.json()["projects"] == 1
        assert resp.json()["secrets"] == 1

        db.expire_all()
        assert db.scalar(select(User.id).where(User.id == user_id)) is None
        assert db.scalar(select(Project.id).where(Project.id == project_id)) is None
        # Tek basina olan sahip gidince organizasyon da gider.
        assert db.scalar(select(Organization.id).where(Organization.id == org_id)) is None
        assert db.scalar(select(Secret.id).where(Secret.project_id == project_id)) is None

    def test_yanlis_sifreyle_silinemez(self, client, db):
        user, _, token = _kur(client, db)

        resp = client.request(
            "DELETE",
            "/me/account",
            json={"password": "yanlis-sifre"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 400, resp.text
        db.expire_all()
        assert db.scalar(select(User.id).where(User.id == user.id)) is not None

    def test_baska_uyeler_varken_sahip_silinemez(self, client, db):
        """Sahibi silmek diger uyeleri sessizce erisimsiz birakirdi."""
        sahip, project, token = _kur(client, db, email="owner@test.com")
        _make_user(db, email="uye@test.com", organization=_org_of(db, sahip))

        resp = client.request(
            "DELETE",
            "/me/account",
            json={"password": "testpass123"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 409, resp.text
        assert "başka kullanıcılar" in resp.json()["detail"]
        db.expire_all()
        assert db.scalar(select(User.id).where(User.id == sahip.id)) is not None
        assert db.scalar(select(Project.id).where(Project.id == project.id)) is not None

    def test_uye_ayrilinca_organizasyon_ve_projeler_kalir(self, client, db):
        sahip, project, _ = _kur(client, db, email="owner@test.com")
        uye = _make_user(db, email="uye@test.com", organization=_org_of(db, sahip))
        _assign_member(db, project_id=project.id, user_id=uye.id, role=RoleEnum.member)
        uye_id = uye.id
        org_id = sahip.organization_id

        resp = client.request(
            "DELETE",
            "/me/account",
            json={"password": "testpass123"},
            headers=_auth_header(_login(client, "uye@test.com")),
        )
        assert resp.status_code == 200, resp.text
        assert resp.json()["projects"] == 0

        db.expire_all()
        assert db.scalar(select(User.id).where(User.id == uye_id)) is None
        # Ekibin verisi ayrilan uyeyle birlikte gitmemeli.
        assert db.scalar(select(Organization.id).where(Organization.id == org_id)) is not None
        assert db.scalar(select(Project.id).where(Project.id == project.id)) is not None
        assert db.scalar(select(ProjectMember.id).where(ProjectMember.user_id == uye_id)) is None

    def test_silinen_kullanici_giris_yapamaz(self, client, db):
        _, _, token = _kur(client, db)

        client.request(
            "DELETE",
            "/me/account",
            json={"password": "testpass123"},
            headers=_auth_header(token),
        )

        resp = client.post(
            "/auth/login", json={"email": "admin@test.com", "password": "testpass123"}
        )
        assert resp.status_code in (400, 401), resp.text
