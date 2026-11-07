from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user

from app.db.models.enums import RoleEnum
from app.db.models import AuditEvent


def test_user_vault_profile_kaydedilir_ve_okunur(client, db):
    user = _make_user(db, email="admin@test.com")
    _make_project(db, slug="proj", name="Proje", created_by=str(user.id))
    token = _login(client, "admin@test.com")

    payload = {
        "publicKey": {"kty": "EC", "crv": "P-256", "x": "pub-x", "y": "pub-y"},
        "encryptedPrivateKey": {
            "scheme": "zkn-v1",
            "algorithm": "AES-256-GCM",
            "nonce": "nonce",
            "ciphertext": "encrypted-private-key",
        },
        "kdf": {
            "name": "PBKDF2-SHA-256",
            "iterations": 600000,
            "salt": "salt",
        },
    }

    save_resp = client.put("/me/vault-profile", json=payload, headers=_auth_header(token))
    assert save_resp.status_code == 200
    assert save_resp.json()["configured"] is True
    assert save_resp.json()["publicKey"] == payload["publicKey"]
    assert save_resp.json()["encryptedPrivateKey"] == payload["encryptedPrivateKey"]

    get_resp = client.get("/me/vault-profile", headers=_auth_header(token))
    assert get_resp.status_code == 200
    assert get_resp.json()["configured"] is True
    assert get_resp.json()["kdf"] == payload["kdf"]

    audit = db.query(AuditEvent).filter(AuditEvent.action == "vault_profile_updated").one()
    assert audit.actor_user_id == user.id
    assert "encryptedPrivateKey" not in (audit.meta or {})


def test_user_vault_profile_gecersiz_algoritmayi_reddeder(client, db):
    _make_user(db, email="admin@test.com")
    token = _login(client, "admin@test.com")

    resp = client.put(
        "/me/vault-profile",
        json={
            "publicKey": {"kty": "EC", "crv": "P-256", "x": "pub-x", "y": "pub-y"},
            "encryptedPrivateKey": {
                "scheme": "zkn-v1",
                "algorithm": "AES-128-CBC",
                "nonce": "nonce",
                "ciphertext": "ciphertext",
            },
            "kdf": {"name": "PBKDF2-SHA-256", "iterations": 600000, "salt": "salt"},
        },
        headers=_auth_header(token),
    )

    assert resp.status_code == 422


def test_user_vault_profile_zayif_pbkdf2_iterasyonunu_reddeder(client, db):
    _make_user(db, email="admin@test.com")
    token = _login(client, "admin@test.com")

    resp = client.put(
        "/me/vault-profile",
        json={
            "publicKey": {"kty": "EC", "crv": "P-256", "x": "pub-x", "y": "pub-y"},
            "encryptedPrivateKey": {
                "scheme": "zkn-v1",
                "algorithm": "AES-256-GCM",
                "nonce": "nonce",
                "ciphertext": "ciphertext",
            },
            "kdf": {"name": "PBKDF2-SHA-256", "iterations": 310000, "salt": "salt"},
        },
        headers=_auth_header(token),
    )

    assert resp.status_code == 422


def test_project_vault_key_kullaniciya_wrap_edilmis_olarak_saklanir_ve_okunur(client, db):
    admin = _make_user(db, email="admin@test.com")
    member = _make_user(db, email="member@test.com")
    project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
    _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)
    admin_token = _login(client, "admin@test.com")
    member_token = _login(client, "member@test.com")

    encrypted_project_key = {
        "scheme": "zkn-v1",
        "algorithm": "ECDH-ES+A256GCM",
        "ephemeralPublicKey": {"kty": "EC", "crv": "P-256", "x": "pub-x", "y": "pub-y"},
        "nonce": "nonce",
        "ciphertext": "wrapped-project-key-for-member",
    }
    save_resp = client.put(
        f"/projects/manage/{project.id}/vault-keys/{member.id}",
        json={"encryptedProjectKey": encrypted_project_key},
        headers=_auth_header(admin_token),
    )
    assert save_resp.status_code == 200
    assert save_resp.json()["userId"] == str(member.id)
    assert save_resp.json()["encryptedProjectKey"] == encrypted_project_key

    get_resp = client.get(
        f"/projects/manage/{project.id}/vault-key", headers=_auth_header(member_token)
    )
    assert get_resp.status_code == 200
    assert get_resp.json()["projectId"] == str(project.id)
    assert get_resp.json()["encryptedProjectKey"] == encrypted_project_key

    audit = db.query(AuditEvent).filter(AuditEvent.action == "project_vault_key_wrapped").one()
    assert audit.project_id == project.id
    assert audit.target_id == member.id
    assert "ciphertext" not in (audit.meta or {})


def test_project_vault_key_olmayan_proje_uyesi_icin_404_doner(client, db):
    admin = _make_user(db, email="admin@test.com")
    member = _make_user(db, email="member@test.com")
    project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)
    member_token = _login(client, "member@test.com")

    get_resp = client.get(
        f"/projects/manage/{project.id}/vault-key", headers=_auth_header(member_token)
    )

    assert get_resp.status_code == 404


def test_global_admin_proje_uyesi_degilse_project_vault_key_wrap_edemez(client, db):
    global_admin = _make_user(db, email="global-admin@test.com")
    owner = _make_user(db, email="owner@test.com")
    member = _make_user(db, email="member@test.com")
    project = _make_project(db, slug="proj", name="Proje", created_by=str(owner.id))
    _assign_member(db, project_id=project.id, user_id=owner.id, role=RoleEnum.admin)
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)
    token = _login(client, "global-admin@test.com")

    resp = client.put(
        f"/projects/manage/{project.id}/vault-keys/{member.id}",
        json={
            "encryptedProjectKey": {
                "scheme": "zkn-v1",
                "algorithm": "ECDH-ES+A256GCM",
                "ephemeralPublicKey": {"kty": "EC", "crv": "P-256", "x": "x", "y": "y"},
                "nonce": "nonce",
                "ciphertext": "wrapped",
            }
        },
        headers=_auth_header(token),
    )

    assert resp.status_code == 403


def test_project_vault_key_proje_uyesi_olmayan_kullaniciya_donmez(client, db):
    admin = _make_user(db, email="admin@test.com")
    outsider = _make_user(db, email="outsider@test.com")
    project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
    _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
    outsider_token = _login(client, "outsider@test.com")

    get_resp = client.get(
        f"/projects/manage/{project.id}/vault-key", headers=_auth_header(outsider_token)
    )
    assert get_resp.status_code == 403


def test_project_vault_member_statusleri_sadece_proje_yoneticisine_doner(client, db):
    admin = _make_user(db, email="admin@test.com")
    member = _make_user(db, email="member@test.com")
    viewer = _make_user(db, email="viewer@test.com")
    project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
    _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)
    _assign_member(db, project_id=project.id, user_id=viewer.id, role=RoleEnum.viewer)
    admin_token = _login(client, "admin@test.com")
    viewer_token = _login(client, "viewer@test.com")

    profile_payload = {
        "publicKey": {"kty": "EC", "crv": "P-256", "x": "pub-x", "y": "pub-y"},
        "encryptedPrivateKey": {
            "scheme": "zkn-v1",
            "algorithm": "AES-256-GCM",
            "nonce": "nonce",
            "ciphertext": "encrypted-private-key",
        },
        "kdf": {
            "name": "PBKDF2-SHA-256",
            "iterations": 600000,
            "salt": "salt",
        },
    }
    assert (
        client.put(
            "/me/vault-profile", json=profile_payload, headers=_auth_header(admin_token)
        ).status_code
        == 200
    )

    resp = client.get(
        f"/projects/manage/{project.id}/vault-members", headers=_auth_header(admin_token)
    )
    assert resp.status_code == 200
    rows = resp.json()
    assert len(rows) == 3
    admin_row = next(row for row in rows if row["userId"] == str(admin.id))
    member_row = next(row for row in rows if row["userId"] == str(member.id))
    assert admin_row["vaultConfigured"] is True
    assert admin_row["publicKey"] == profile_payload["publicKey"]
    assert admin_row["hasProjectKey"] is False
    assert member_row["vaultConfigured"] is False
    assert member_row["publicKey"] is None

    forbidden = client.get(
        f"/projects/manage/{project.id}/vault-members", headers=_auth_header(viewer_token)
    )
    assert forbidden.status_code == 403


# ---------------------------------------------------------------------------
# Proje ozetinde kasa anahtari durumu (Faz 2)
# ---------------------------------------------------------------------------


def _wrap_key_for(client, admin_token, project, target_user_id):
    resp = client.put(
        f"/projects/manage/{project.id}/vault-keys/{target_user_id}",
        json={
            "encryptedProjectKey": {
                "scheme": "zkn-v1",
                "algorithm": "ECDH-ES+A256GCM",
                "ephemeralPublicKey": {"kty": "EC", "crv": "P-256", "x": "x", "y": "y"},
                "nonce": "nonce",
                "ciphertext": "wrapped",
            }
        },
        headers=_auth_header(admin_token),
    )
    assert resp.status_code == 200, resp.text


def _summary_for(client, token, slug):
    resp = client.get("/projects", headers=_auth_header(token))
    assert resp.status_code == 200, resp.text
    return next(p for p in resp.json() if p["id"] == slug)


def test_anahtari_olmayan_uye_vault_key_ready_false_gorur(client, db):
    """Uye, proje anahtari kendisi icin sarilana kadar hicbir siri cozemez.

    Arayuz bunu bos liste olarak gostermesin diye durumu ozette donuyoruz.
    """
    admin = _make_user(db, email="admin@test.com")
    member = _make_user(db, email="member@test.com")
    project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
    _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)

    ozet = _summary_for(client, _login(client, "member@test.com"), "proj")
    assert ozet["vaultKeyReady"] is False


def test_anahtari_paylasilan_uye_vault_key_ready_true_gorur(client, db):
    admin = _make_user(db, email="admin@test.com")
    member = _make_user(db, email="member@test.com")
    project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
    _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)

    _wrap_key_for(client, _login(client, "admin@test.com"), project, member.id)

    ozet = _summary_for(client, _login(client, "member@test.com"), "proj")
    assert ozet["vaultKeyReady"] is True


def test_proje_admini_bekleyen_uye_sayisini_gorur(client, db):
    admin = _make_user(db, email="admin@test.com")
    bekleyen1 = _make_user(db, email="bir@test.com")
    bekleyen2 = _make_user(db, email="iki@test.com")
    project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
    _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
    _assign_member(db, project_id=project.id, user_id=bekleyen1.id, role=RoleEnum.member)
    _assign_member(db, project_id=project.id, user_id=bekleyen2.id, role=RoleEnum.viewer)

    admin_token = _login(client, "admin@test.com")
    # Admin'in kendi anahtari da sarilmamis: uc kisi de bekliyor.
    assert _summary_for(client, admin_token, "proj")["pendingVaultKeys"] == 3

    _wrap_key_for(client, admin_token, project, admin.id)
    _wrap_key_for(client, admin_token, project, bekleyen1.id)
    assert _summary_for(client, admin_token, "proj")["pendingVaultKeys"] == 1


def test_admin_olmayan_uye_bekleyen_sayisini_gormez(client, db):
    """Baska uyelerin kasa durumu yalnizca projeyi yoneteni ilgilendirir."""
    admin = _make_user(db, email="admin@test.com")
    member = _make_user(db, email="member@test.com")
    project = _make_project(db, slug="proj", name="Proje", created_by=str(admin.id))
    _assign_member(db, project_id=project.id, user_id=admin.id, role=RoleEnum.admin)
    _assign_member(db, project_id=project.id, user_id=member.id, role=RoleEnum.member)

    ozet = _summary_for(client, _login(client, "member@test.com"), "proj")
    assert ozet["pendingVaultKeys"] == 0
