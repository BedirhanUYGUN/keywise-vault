"""Capraz kiraci sizinti testleri (Faz 1 - Adim 0).

Bu dosya bir SOZLESME testidir: iki bagimsiz kiracinin (organizasyonun)
birbirinin HICBIR verisini gorememesi gerektigini iddia eder.

Bugun kiraci (Organization) kavrami yok; yetki kararlarinin bir kismi global
`users.role` sutununa dayaniyor. Bu yuzden asagidaki testlerin bir kismi
KIRMIZI yanar ve kirmizi yanan her test, Faz 1'de kapatilacak bir sizintiyi
tek tek isaret eder. Faz 1 bittiginde dosyanin tamami yesil olmalidir.

Kiracilar:
  A -> ali@alfa-corp.com        projesi: alfa-api    sirri: ALFA_DB_PASSWORD
  B -> beril@beta-corp.com      projesi: beta-api    sirri: BETA_DB_PASSWORD

Ikisi arasinda hicbir ortak proje, uyelik veya davet yoktur.
"""

from typing import Dict

from tests.conftest import (
    _assign_member,
    _auth_header,
    _login,
    _make_project,
    _make_user,
)

from app.db.models.enums import RoleEnum


# B kiracisina ait, A tarafinda ASLA gorunmemesi gereken tanimlayicilar.
BETA_SIZINTI_IZLERI = ("beta-api", "beril@beta-corp.com", "BETA_DB_PASSWORD", "Beril")


def _encrypted_value(label: str) -> Dict:
    return {
        "scheme": "zkn-v1",
        "algorithm": "AES-256-GCM",
        "nonce": f"nonce-{label}",
        "ciphertext": f"cipher-{label}",
    }


def _seed_tenant(
    db,
    client,
    *,
    email: str,
    display_name: str,
    slug: str,
    key_name: str,
    global_role: RoleEnum,
) -> Dict:
    """Tek bir kiraci kurar: sahibi + projesi + bir sirri.

    `global_role`, bugunku `users.role` sutunudur. Gercek kayit akisi
    (registration_service) yeni kullaniciya `member` verir; seed/`POST /users`
    ile acilan hesaplar `admin` olur. Ikisi de test ediliyor.
    """
    owner = _make_user(db, email=email, display_name=display_name, role=global_role)
    project = _make_project(db, slug=slug, name=slug, created_by=str(owner.id))
    _assign_member(db, project_id=project.id, user_id=owner.id, role=RoleEnum.admin)

    token = _login(client, email)
    resp = client.post(
        f"/projects/{slug}/secrets",
        json={
            "name": key_name,
            "provider": "Postgres",
            "type": "key",
            "environment": "dev",
            "keyName": key_name,
            "encryptedValue": _encrypted_value(slug),
            "tags": [],
            "notes": "",
        },
        headers=_auth_header(token),
    )
    assert resp.status_code == 200, resp.text

    return {
        "owner": owner,
        "token": token,
        "project": project,
        "slug": slug,
        "secret_id": resp.json()["id"],
        "key_name": key_name,
    }


def _assert_beta_izi_yok(resp, uc: str) -> None:
    """Yanit 200 ise B kiracisina ait hicbir iz tasimamali.

    403/404 de kabul edilir: erisimin hic olmamasi da izolasyondur. Amac
    "kim yetkili" degil, "veri sizdi mi" sorusunu olcmek.
    """
    if resp.status_code != 200:
        return
    govde = resp.text
    for iz in BETA_SIZINTI_IZLERI:
        assert iz not in govde, f"{uc} B kiracisinin verisini sizdiriyor: {iz!r}"


# ---------------------------------------------------------------------------
# 1) Normal kayit olmus kullanicilar (global rol: member)
# ---------------------------------------------------------------------------


class TestCaprazKiraciVeriErisimi:
    """A'nin sahibi, B'nin projesine ve sirlarina hicbir sekilde dokunamaz."""

    def _kiracilar(self, db, client):
        a = _seed_tenant(
            db,
            client,
            email="ali@alfa-corp.com",
            display_name="Ali",
            slug="alfa-api",
            key_name="ALFA_DB_PASSWORD",
            global_role=RoleEnum.member,
        )
        b = _seed_tenant(
            db,
            client,
            email="beril@beta-corp.com",
            display_name="Beril",
            slug="beta-api",
            key_name="BETA_DB_PASSWORD",
            global_role=RoleEnum.member,
        )
        return a, b

    def test_baska_kiracinin_sirlarini_listeleyemez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get(
            f"/projects/{b['slug']}/secrets", headers=_auth_header(a["token"])
        )
        assert resp.status_code in (403, 404), resp.text
        _assert_beta_izi_yok(resp, "GET /projects/{id}/secrets")

    def test_baska_kiracinin_projesine_sir_ekleyemez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.post(
            f"/projects/{b['slug']}/secrets",
            json={
                "name": "SIZINTI",
                "provider": "AWS",
                "type": "key",
                "environment": "dev",
                "keyName": "SIZINTI",
                "encryptedValue": _encrypted_value("sizinti"),
                "tags": [],
                "notes": "",
            },
            headers=_auth_header(a["token"]),
        )
        assert resp.status_code in (403, 404), resp.text

    def test_baska_kiracinin_sirrini_okuyamaz(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get(
            f"/secrets/{b['secret_id']}/reveal", headers=_auth_header(a["token"])
        )
        assert resp.status_code in (403, 404), resp.text
        _assert_beta_izi_yok(resp, "GET /secrets/{id}/reveal")

    def test_baska_kiracinin_sirrini_guncelleyemez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.patch(
            f"/secrets/{b['secret_id']}",
            json={"notes": "ele gecirildi"},
            headers=_auth_header(a["token"]),
        )
        assert resp.status_code in (403, 404), resp.text

    def test_baska_kiracinin_sirrini_silemez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.delete(
            f"/secrets/{b['secret_id']}", headers=_auth_header(a["token"])
        )
        assert resp.status_code in (403, 404), resp.text

    def test_baska_kiracinin_surumlerini_goremez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get(
            f"/secrets/{b['secret_id']}/versions", headers=_auth_header(a["token"])
        )
        assert resp.status_code in (403, 404) or resp.json() == [], resp.text

    def test_baska_kiracinin_surumunu_geri_yukleyemez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.post(
            f"/secrets/{b['secret_id']}/versions/1/restore",
            headers=_auth_header(a["token"]),
        )
        assert resp.status_code in (403, 404), resp.text

    def test_arama_baska_kiracinin_sirlarini_dondurmez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get("/search?q=", headers=_auth_header(a["token"]))
        assert resp.status_code == 200, resp.text
        _assert_beta_izi_yok(resp, "GET /search")

    def test_proje_listesi_baska_kiraciyi_icermez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get("/projects", headers=_auth_header(a["token"]))
        assert resp.status_code == 200, resp.text
        _assert_beta_izi_yok(resp, "GET /projects")

    def test_baska_kiracinin_projesini_yonetemez(self, client, db):
        a, b = self._kiracilar(db, client)
        proje_id = str(b["project"].id)

        uclar = [
            ("PATCH", f"/projects/manage/{proje_id}", {"name": "ele gecirildi"}),
            ("DELETE", f"/projects/manage/{proje_id}", None),
            (
                "POST",
                f"/projects/manage/{proje_id}/members",
                {"userId": str(a["owner"].id), "role": "admin"},
            ),
        ]
        for method, yol, govde in uclar:
            resp = client.request(
                method, yol, json=govde, headers=_auth_header(a["token"])
            )
            assert resp.status_code in (403, 404), f"{method} {yol} -> {resp.text}"

    def test_baska_kiracinin_kasa_uyelerini_goremez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get(
            f"/projects/manage/{b['project'].id}/vault-members",
            headers=_auth_header(a["token"]),
        )
        assert resp.status_code in (403, 404), resp.text
        _assert_beta_izi_yok(resp, "GET /projects/manage/{id}/vault-members")

    def test_baska_kiracinin_servis_tokenlarini_goremez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get(
            f"/projects/manage/{b['project'].id}/service-tokens",
            headers=_auth_header(a["token"]),
        )
        assert resp.status_code in (403, 404), resp.text


# ---------------------------------------------------------------------------
# 2) Kullanici dizini — sizintinin asil kaynagi
# ---------------------------------------------------------------------------


class TestCaprazKiraciDizini:
    """Bir kiracinin kullanicisi, digerinin kullanicilarini goremez."""

    def _kiracilar(self, db, client):
        a = _seed_tenant(
            db,
            client,
            email="ali@alfa-corp.com",
            display_name="Ali",
            slug="alfa-api",
            key_name="ALFA_DB_PASSWORD",
            global_role=RoleEnum.member,
        )
        b = _seed_tenant(
            db,
            client,
            email="beril@beta-corp.com",
            display_name="Beril",
            slug="beta-api",
            key_name="BETA_DB_PASSWORD",
            global_role=RoleEnum.member,
        )
        return a, b

    def test_kullanici_listesi_baska_kiraciyi_icermez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get("/users", headers=_auth_header(a["token"]))
        assert resp.status_code in (200, 403), resp.text
        _assert_beta_izi_yok(resp, "GET /users")

    def test_baska_kiracinin_kullanicisini_degistiremez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.patch(
            f"/users/{b['owner'].id}",
            json={"isActive": False},
            headers=_auth_header(a["token"]),
        )
        assert resp.status_code in (403, 404), resp.text


# ---------------------------------------------------------------------------
# 3) Global admin de kiraci sinirina tabidir
# ---------------------------------------------------------------------------


class TestGlobalAdminKiraciSinirinaTabi:
    """Bugun `users.role == admin` her seyi aciyor; SaaS'ta acmamali.

    Faz 1'de global rol kalkacagi icin bu testler o zaman anlamini korur:
    A kiracisinin sahibi, ne unvanla olursa olsun B'yi goremez.
    """

    def _kiracilar(self, db, client):
        a = _seed_tenant(
            db,
            client,
            email="ali@alfa-corp.com",
            display_name="Ali",
            slug="alfa-api",
            key_name="ALFA_DB_PASSWORD",
            global_role=RoleEnum.admin,
        )
        b = _seed_tenant(
            db,
            client,
            email="beril@beta-corp.com",
            display_name="Beril",
            slug="beta-api",
            key_name="BETA_DB_PASSWORD",
            global_role=RoleEnum.admin,
        )
        return a, b

    def test_denetim_kaydi_baska_kiraciyi_icermez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get("/audit", headers=_auth_header(a["token"]))
        assert resp.status_code in (200, 403), resp.text
        _assert_beta_izi_yok(resp, "GET /audit")

    def test_yonetilen_proje_listesi_baska_kiraciyi_icermez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get("/projects/manage", headers=_auth_header(a["token"]))
        assert resp.status_code in (200, 403), resp.text
        _assert_beta_izi_yok(resp, "GET /projects/manage")

    def test_kullanici_listesi_baska_kiraciyi_icermez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get("/users", headers=_auth_header(a["token"]))
        assert resp.status_code in (200, 403), resp.text
        _assert_beta_izi_yok(resp, "GET /users")

    def test_baska_kiracinin_projesini_yonetemez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.patch(
            f"/projects/manage/{b['project'].id}",
            json={"name": "ele gecirildi"},
            headers=_auth_header(a["token"]),
        )
        assert resp.status_code in (403, 404), resp.text

    def test_baska_kiracinin_kasa_uyelerini_goremez(self, client, db):
        a, b = self._kiracilar(db, client)
        resp = client.get(
            f"/projects/manage/{b['project'].id}/vault-members",
            headers=_auth_header(a["token"]),
        )
        assert resp.status_code in (403, 404), resp.text
        _assert_beta_izi_yok(resp, "GET /projects/manage/{id}/vault-members")
