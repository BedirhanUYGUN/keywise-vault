"""Synthetic regressions for suspension, invite admission and SMTP identity."""
import ipaddress
import socket
import ssl
import threading
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app.db.models import ProjectInvite, RefreshToken
from app.db.repositories.invite_repo import create_project_invite_for_admin, join_project_by_invite
from app.services.email.base import EmailSendError
from app.services.email.smtp_provider import SmtpEmailProvider
from tests.conftest import _auth_header, _login, _make_user, _org_of


def _suspended_pair(client, db):
    owner = _make_user(db, email="suspension-owner@test.com")
    member = _make_user(db, email="suspended-member@test.com", organization=_org_of(db, owner))
    member_login = client.post("/auth/login", json={"email": member.email, "password": "testpass123"}).json()
    owner_token = _login(client, owner.email)
    response = client.patch(f"/users/{member.id}", json={"isActive": False}, headers=_auth_header(owner_token))
    assert response.status_code == 200
    return owner_token, member, member_login


def test_suspended_identity_cannot_be_reactivated_by_public_registration(client, db):
    _, member, old_session = _suspended_pair(client, db)
    response = client.post("/auth/register", json={
        "firstName": "Synthetic", "lastName": "Member", "email": member.email,
        "password": "DifferentTest123!", "purpose": "personal", "organizationMode": "create",
    })
    assert response.status_code == 409
    assert client.get("/me", headers=_auth_header(old_session["accessToken"])).status_code == 401
    assert client.post("/auth/refresh", json={"refreshToken": old_session["refreshToken"]}).status_code == 401


def test_restoring_user_does_not_restore_pre_suspension_access_or_refresh(client, db):
    owner_token, member, old_session = _suspended_pair(client, db)
    assert client.patch(f"/users/{member.id}", json={"isActive": True}, headers=_auth_header(owner_token)).status_code == 200
    assert client.get("/me", headers=_auth_header(old_session["accessToken"])).status_code == 401
    assert client.post("/auth/refresh", json={"refreshToken": old_session["refreshToken"]}).status_code == 401
    fresh = _login(client, member.email)
    assert client.get("/me", headers=_auth_header(fresh)).status_code == 200


def test_suspension_revokes_all_refresh_rows(client, db):
    _, member, _ = _suspended_pair(client, db)
    rows = db.scalars(select(RefreshToken).where(RefreshToken.user_id == member.id)).all()
    assert rows and all(row.revoked_at is not None for row in rows)


def test_user_creation_waits_for_callers_transaction_commit(db, admin_user):
    from app.db.models import User
    from app.db.repositories.users_repo import create_user

    create_user(db, email="rollback@identity.synthetic.test", display_name="Rollback",
                password="SyntheticPassword123!", organization_id=admin_user.organization_id)
    db.rollback()
    assert db.scalar(select(User).where(User.email == "rollback@identity.synthetic.test")) is None


def test_single_use_invite_repeat_by_same_member_is_idempotent(db, admin_user, project_with_admin):
    created = create_project_invite_for_admin(db, user_id=str(admin_user.id), project_slug=project_with_admin.slug, max_uses=1)
    member = _make_user(db, email="invite-synthetic@test.com", organization=_org_of(db, admin_user))
    join_project_by_invite(db, user=member, code=created["code"])
    db.commit()
    assert join_project_by_invite(db, user=member, code=created["code"]).id == project_with_admin.id
    invite = db.get(ProjectInvite, created["id"])
    assert invite.used_count == 1


@pytest.fixture
def smtp_settings(monkeypatch):
    settings = SimpleNamespace(SMTP_HOST="smtp.synthetic.test", SMTP_PORT=587, SMTP_USE_TLS=True,
                               SMTP_USER="synthetic-user", SMTP_PASSWORD="synthetic-password", SMTP_FROM_EMAIL="sender@synthetic.test")
    monkeypatch.setattr("app.services.email.smtp_provider.get_settings", lambda: settings)
    return settings


def test_smtp_authenticates_server_before_login(monkeypatch, smtp_settings):
    observed = {}
    class Server:
        def __init__(self, *args, **kwargs):
            observed["timeout"] = kwargs.get("timeout")
        def starttls(self, *, context=None):
            observed["context"] = context
        def login(self, *args):
            context = observed["context"]
            assert context is not None and context.check_hostname
            assert context.verify_mode == ssl.CERT_REQUIRED
        def sendmail(self, *args): pass
        def quit(self): pass
    monkeypatch.setattr("app.services.email.smtp_provider.smtplib.SMTP", Server)
    SmtpEmailProvider().send(to="recipient@synthetic.test", subject="Synthetic", html="test")
    assert 0 < observed["timeout"] <= 30


def test_smtp_failure_does_not_echo_provider_credentials(monkeypatch, smtp_settings, caplog):
    marker = "synthetic-provider-error-credential-marker"
    def fail(*args, **kwargs):
        raise RuntimeError(marker)
    monkeypatch.setattr("app.services.email.smtp_provider.smtplib.SMTP", fail)
    with pytest.raises(EmailSendError) as error:
        SmtpEmailProvider().send(to="recipient@synthetic.test", subject="Synthetic", html="test")
    assert marker not in str(error.value)
    assert marker not in caplog.text


def test_real_smtp_rejects_untrusted_loopback_tls(smtp_settings, tmp_path):
    """A synthetic local SMTP peer must fail TLS before any credential send."""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "identity.synthetic.test")])
    now = datetime.now(UTC)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
            .public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(minutes=1)).not_valid_after(now + timedelta(minutes=10))
            .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), critical=False)
            .sign(key, hashes.SHA256()))
    cert_path, key_path = tmp_path / "synthetic-cert.pem", tmp_path / "synthetic-key.pem"
    cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    key_path.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    server_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    server_context.load_cert_chain(cert_path, key_path)
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen(1)
    listener.settimeout(5)
    smtp_settings.SMTP_HOST, smtp_settings.SMTP_PORT = listener.getsockname()
    observed = {"tlsAccepted": False}

    def peer():
        try:
            connection, _ = listener.accept()
            with connection:
                connection.settimeout(5)
                connection.sendall(b"220 synthetic SMTP\r\n")
                with connection.makefile("rb") as reader:
                    assert reader.readline().lower().startswith(b"ehlo")
                    connection.sendall(b"250-synthetic\r\n250 STARTTLS\r\n")
                    assert reader.readline().lower().startswith(b"starttls")
                    connection.sendall(b"220 TLS ready\r\n")
                    try:
                        with server_context.wrap_socket(connection, server_side=True):
                            observed["tlsAccepted"] = True
                    except ssl.SSLError:
                        pass
        finally:
            listener.close()

    thread = threading.Thread(target=peer, daemon=True)
    thread.start()
    with pytest.raises(EmailSendError, match="SMTP e-posta gönderimi tamamlanamadı"):
        SmtpEmailProvider().send(to="recipient@synthetic.test", subject="Synthetic", html="test")
    thread.join(timeout=6)
    assert not thread.is_alive()
    assert observed["tlsAccepted"] is False
