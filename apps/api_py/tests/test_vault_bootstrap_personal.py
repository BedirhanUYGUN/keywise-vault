"""Bireysel (global member, proje admin uyesi) kullanicinin legacy projede
ilk project vault key'i bootstrap edebilmesinin backend zinciri.

Production'daki durumu birebir kopyalar: vault profili var, hicbir uyede
wrapped key yok, kullanici global member ama projesinin admin uyesi.
"""

from tests.conftest import (
    _assign_member,
    _auth_header,
    _login,
    _make_project,
    _make_user,
)

from app.db.models.enums import RoleEnum


VAULT_PROFILE = {
    "publicKey": {"kty": "EC", "crv": "P-256", "x": "pub-x", "y": "pub-y"},
    "encryptedPrivateKey": {
        "scheme": "zkn-v1",
        "algorithm": "AES-256-GCM",
        "nonce": "nonce",
        "ciphertext": "encrypted-private-key",
    },
    "kdf": {"name": "PBKDF2-SHA-256", "iterations": 600000, "salt": "salt"},
}

WRAPPED_KEY = {
    "scheme": "zkn-v1",
    "algorithm": "ECDH-ES+A256GCM",
    "ephemeralPublicKey": {"kty": "EC", "crv": "P-256", "x": "eph-x", "y": "eph-y"},
    "nonce": "nonce",
    "ciphertext": "wrapped-project-key-self",
}


def test_global_member_proje_admini_kendi_keyini_bootstrap_edebilir(client, db):
    """Frontend proje kimligi olarak SLUG gonderir; vault akisi slug ile calismali.

    Regresyon: slug `_to_uuid`'de patladigi icin vault-key 404 yerine 403
    donuyordu ve zero-knowledge akisi production'da hic calismamisti.
    """
    user = _make_user(db, email="bireysel@test.com", role=RoleEnum.member)
    project = _make_project(db, slug="legacy", name="Legacy", created_by=str(user.id))
    _assign_member(db, project_id=project.id, user_id=user.id, role=RoleEnum.admin)
    token = _login(client, "bireysel@test.com")

    assert (
        client.put("/me/vault-profile", json=VAULT_PROFILE, headers=_auth_header(token)).status_code
        == 200
    )

    # 1) Kendi key'i yok -> 404 (frontend isNotFound bunu bekler; 403 DEGIL)
    missing = client.get(
        f"/projects/manage/{project.slug}/vault-key", headers=_auth_header(token)
    )
    assert missing.status_code == 404

    # 2) vault-members proje admin'ine acik olmali; kimsede key yok
    members = client.get(
        f"/projects/manage/{project.slug}/vault-members", headers=_auth_header(token)
    )
    assert members.status_code == 200
    rows = members.json()
    assert len(rows) == 1
    assert rows[0]["hasProjectKey"] is False

    # 3) Kendi key'ini kaydedebilmeli (bootstrap)
    save = client.put(
        f"/projects/manage/{project.slug}/vault-keys/{user.id}",
        json={"encryptedProjectKey": WRAPPED_KEY},
        headers=_auth_header(token),
    )
    assert save.status_code == 200

    # 4) Hem slug hem UUID ile okunabilmeli
    for identifier in (project.slug, project.id):
        fetched = client.get(
            f"/projects/manage/{identifier}/vault-key", headers=_auth_header(token)
        )
        assert fetched.status_code == 200
        assert fetched.json()["encryptedProjectKey"] == WRAPPED_KEY


def test_vault_key_olmayan_proje_404_doner(client, db):
    user = _make_user(db, email="bireysel2@test.com", role=RoleEnum.member)
    _make_project(db, slug="baska", name="Baska", created_by=str(user.id))
    token = _login(client, "bireysel2@test.com")

    resp = client.get(
        "/projects/manage/boyle-bir-proje-yok/vault-key", headers=_auth_header(token)
    )
    assert resp.status_code == 404
