from sqlalchemy import select

from app.db.models import ProjectInvite, ProjectMember, RoleEnum

from .conftest import (
    _assign_member,
    _auth_header,
    _login,
    _make_project,
    _make_user,
    _org_of,
)


class TestOrganizationsManaged:
    def test_sadece_admin_oldugu_organizasyonlari_listeler(self, client, db):
        user = _make_user(db, email="orgadmin@test.com")
        owner = _make_user(db, email="owner@test.com")

        p1 = _make_project(db, slug="alpha", name="Alpha", created_by=str(owner.id))
        p2 = _make_project(db, slug="beta", name="Beta", created_by=str(owner.id))

        _assign_member(db, project_id=p1.id, user_id=user.id, role=RoleEnum.admin)
        _assign_member(db, project_id=p2.id, user_id=user.id, role=RoleEnum.member)

        token = _login(client, "orgadmin@test.com")
        resp = client.get("/organizations/managed", headers=_auth_header(token))

        assert resp.status_code == 200
        body = resp.json()
        assert len(body) == 1
        assert body[0]["projectId"] == "alpha"


class TestOrganizationsInvites:
    def test_project_admin_invite_olusturabilir_ve_listeleyebilir(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        owner = _make_user(db, email="owner@test.com")
        project = _make_project(db, slug="nova", name="Nova", created_by=str(owner.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)

        token = _login(client, "admin@test.com")

        create_resp = client.post(
            "/organizations/nova/invites",
            json={"expiresInHours": 24, "maxUses": 3},
            headers=_auth_header(token),
        )
        assert create_resp.status_code == 200
        created = create_resp.json()
        assert len(created["code"]) == 12

        list_resp = client.get("/organizations/nova/invites", headers=_auth_header(token))
        assert list_resp.status_code == 200
        rows = list_resp.json()
        assert len(rows) == 1
        assert rows[0]["isActive"] is True

    def test_admin_olmayan_uye_invite_yonetemez(self, client, db):
        member = _make_user(db, email="member@test.com")
        owner = _make_user(db, email="owner@test.com")
        project = _make_project(db, slug="nova", name="Nova", created_by=str(owner.id))
        _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)

        token = _login(client, "member@test.com")
        resp = client.post(
            "/organizations/nova/invites",
            json={"expiresInHours": 24, "maxUses": 1},
            headers=_auth_header(token),
        )
        assert resp.status_code == 403

    def test_rotate_eski_aktif_keyleri_pasif_yapar(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        owner = _make_user(db, email="owner@test.com")
        project = _make_project(db, slug="nova", name="Nova", created_by=str(owner.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        first = client.post(
            "/organizations/nova/invites",
            json={"expiresInHours": 24, "maxUses": 0},
            headers=_auth_header(token),
        )
        assert first.status_code == 200

        rotate = client.post(
            "/organizations/nova/invites/rotate",
            json={"expiresInHours": 48, "maxUses": 5},
            headers=_auth_header(token),
        )
        assert rotate.status_code == 200
        assert rotate.json()["code"] != first.json()["code"]

        list_resp = client.get("/organizations/nova/invites", headers=_auth_header(token))
        rows = list_resp.json()
        assert len(rows) == 2
        active_count = len([row for row in rows if row["isActive"] is True])
        inactive_count = len([row for row in rows if row["isActive"] is False])
        assert active_count == 1
        assert inactive_count == 1

    def test_revoke_invite_key(self, client, db):
        admin = _make_user(db, email="admin@test.com")
        owner = _make_user(db, email="owner@test.com")
        project = _make_project(db, slug="nova", name="Nova", created_by=str(owner.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        created = client.post(
            "/organizations/nova/invites",
            json={"expiresInHours": 24, "maxUses": 0},
            headers=_auth_header(token),
        ).json()

        revoke = client.delete(
            f"/organizations/nova/invites/{created['id']}", headers=_auth_header(token)
        )
        assert revoke.status_code == 204

        invite = db.scalar(select(ProjectInvite).where(ProjectInvite.id == created["id"]))
        assert invite is not None
        assert invite.is_active is False

    def test_invite_create_rate_limit_asilirsa_429(self, client, db, monkeypatch):
        admin = _make_user(db, email="admin@test.com")
        owner = _make_user(db, email="owner@test.com")
        project = _make_project(db, slug="nova", name="Nova", created_by=str(owner.id))
        _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
        token = _login(client, "admin@test.com")

        monkeypatch.setattr("app.api.routes.organizations.check_rate_limit", lambda **kwargs: False)

        resp = client.post(
            "/organizations/nova/invites",
            json={"expiresInHours": 24, "maxUses": 0},
            headers=_auth_header(token),
        )
        assert resp.status_code == 429


class TestInviteAccept:
    """Mevcut hesapla davet kabul etme (Faz 2).

    Onceden davet yalnizca KAYIT sirasinda kullanilabiliyordu; hesabi olan biri
    daveti kullanamiyor, yeni bir e-postayla yeniden kaydolmak zorunda kaliyordu.
    """

    def _davet_uret(self, client, db, *, sahip_email="owner@test.com", slug="nova"):
        sahip = _make_user(db, email=sahip_email)
        project = _make_project(db, slug=slug, name=slug, created_by=str(sahip.id))
        _assign_member(db, project_id=project.id, user_id=sahip.id, role=RoleEnum.admin)
        token = _login(client, sahip_email)
        resp = client.post(
            f"/organizations/{slug}/invites",
            json={"expiresInHours": 24, "maxUses": 5},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200, resp.text
        return sahip, project, resp.json()["code"]

    def test_ayni_organizasyondaki_uye_daveti_kabul_eder(self, client, db):
        sahip, project, code = self._davet_uret(client, db)
        katilan = _make_user(db, email="katilan@test.com", organization=_org_of(db, sahip))
        token = _login(client, "katilan@test.com")

        resp = client.post(
            "/organizations/invites/accept",
            json={"code": code},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200, resp.text
        assert resp.json()["projectId"] == "nova"
        assert resp.json()["role"] == "viewer"

        uyelik = db.scalar(
            select(ProjectMember).where(
                ProjectMember.project_id == project.id,
                ProjectMember.user_id == katilan.id,
            )
        )
        assert uyelik is not None
        assert uyelik.role == RoleEnum.viewer

    def test_bos_hesap_baska_organizasyona_gecebilir(self, client, db):
        """Kisisel hesap acip sonra bir ekibe davet edilen kullanici.

        Hesabinda proje ve ekip arkadasi olmadigi icin tasinmasi kimseyi veri
        kaybina ugratmaz.
        """
        sahip, project, code = self._davet_uret(client, db)
        yeni = _make_user(db, email="yeni@baska.com")
        eski_org = yeni.organization_id
        token = _login(client, "yeni@baska.com")

        resp = client.post(
            "/organizations/invites/accept",
            json={"code": code},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200, resp.text

        db.refresh(yeni)
        assert yeni.organization_id == project.organization_id
        assert yeni.organization_id != eski_org

    def test_projesi_olan_kullanici_baska_organizasyona_gecemez(self, client, db):
        """Kiraci siniri: tasinmak kendi projelerine erisimini kaybettirirdi."""
        sahip, project, code = self._davet_uret(client, db)
        disaridan = _make_user(db, email="disaridan@baska.com")
        kendi_projesi = _make_project(db, slug="kendi", name="Kendi", created_by=str(disaridan.id))
        _assign_member(db, project_id=kendi_projesi.id, user_id=disaridan.id, role=RoleEnum.admin)
        token = _login(client, "disaridan@baska.com")

        resp = client.post(
            "/organizations/invites/accept",
            json={"code": code},
            headers=_auth_header(token),
        )
        assert resp.status_code == 403, resp.text

        db.refresh(disaridan)
        assert disaridan.organization_id != project.organization_id

    def test_gecersiz_kod_reddedilir(self, client, db):
        _make_user(db, email="biri@test.com")
        token = _login(client, "biri@test.com")

        resp = client.post(
            "/organizations/invites/accept",
            json={"code": "GECERSIZKOD1"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 400, resp.text

    def test_pasif_davet_reddedilir(self, client, db):
        sahip, project, code = self._davet_uret(client, db)
        invite = db.scalar(select(ProjectInvite).where(ProjectInvite.project_id == project.id))
        invite.is_active = False
        db.add(invite)
        db.commit()

        katilan = _make_user(db, email="gec@test.com", organization=_org_of(db, sahip))
        token = _login(client, "gec@test.com")

        resp = client.post(
            "/organizations/invites/accept",
            json={"code": code},
            headers=_auth_header(token),
        )
        assert resp.status_code == 400, resp.text
        assert katilan is not None

    def test_ikinci_kabul_yeni_uyelik_acmaz(self, client, db):
        """Idempotent: ayni davet iki kez kullanilirsa ikinci uyelik olusmaz."""
        sahip, project, code = self._davet_uret(client, db)
        katilan = _make_user(db, email="tekrar@test.com", organization=_org_of(db, sahip))
        token = _login(client, "tekrar@test.com")

        for _ in range(2):
            resp = client.post(
                "/organizations/invites/accept",
                json={"code": code},
                headers=_auth_header(token),
            )
            assert resp.status_code == 200, resp.text

        uyelikler = (
            db.execute(
                select(ProjectMember).where(
                    ProjectMember.project_id == project.id,
                    ProjectMember.user_id == katilan.id,
                )
            )
            .scalars()
            .all()
        )
        assert len(uyelikler) == 1
