"""JWT facade compatibility using synthetic, independently signed JWTs only.

No JWT or signing-key value is included in assertion diagnostics. The legacy
fixture implements the standard compact HS256 representation, not either
library's encoder, so changing the JWT engine cannot make both ends agree on
the same encoding mistake.
"""
import base64
import hashlib
import hmac
import json
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.core import security
from app.core.config import get_settings
from app.db.models import RefreshToken
from app.db.repositories.users_repo import create_refresh_token
from app.services.auth_service import refresh_access_token

USER_ID = "11111111-1111-4111-8111-111111111111"
EMAIL = "jwt-compatibility@keywise.test"
PUBLIC_TEST_KEY = "public-jwt-compatibility-fixture-key-not-used-outside-tests"


def _segment(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _legacy_token(payload: dict, *, key: str = PUBLIC_TEST_KEY, algorithm: str = "HS256") -> str:
    header = _segment(json.dumps({"alg": algorithm, "typ": "JWT"}, separators=(",", ":")).encode())
    claims = _segment(json.dumps(payload, separators=(",", ":")).encode())
    message = f"{header}.{claims}"
    if algorithm == "none":
        signature = ""
    else:
        digest = hashlib.sha384 if algorithm == "HS384" else hashlib.sha256
        signature = _segment(hmac.new(key.encode(), message.encode(), digest).digest())
    return f"{message}.{signature}"


def _claims(*, purpose: str = "access", lifetime_seconds: int = 300) -> dict:
    return {"sub": USER_ID, "email": EMAIL, "type": purpose, "exp": int(time.time()) + lifetime_seconds, "jti": "a" * 32}


@pytest.fixture()
def token_settings(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "JWT_SECRET_KEY", PUBLIC_TEST_KEY)
    monkeypatch.setattr(settings, "JWT_ALGORITHM", "HS256")
    return settings


def test_runtime_uses_pyjwt_engine_without_python_jose_dependency():
    # This is the vulnerable-dependency regression, not a cryptographic fixture.
    assert (security.jwt.__name__ == "jwt") is True
    project = (Path(__file__).resolve().parents[1] / "pyproject.toml").read_text()
    assert ('"PyJWT>=2.15.1,<3"' in project) is True
    assert ("python-jose" not in project) is True


@pytest.mark.parametrize("purpose", ["access", "refresh", "email_verification", "password_reset"])
def test_independent_legacy_hs256_tokens_keep_claims_and_original_hash(token_settings, purpose):
    expected = _claims(purpose=purpose)
    token = _legacy_token(expected)
    decoded = security.decode_token(token)
    assert (decoded == expected) is True
    assert (security.hash_token(token) == hashlib.sha256(token.encode()).hexdigest()) is True


@pytest.mark.parametrize("creator,purpose,lifetime_field,multiplier", [
    (security.create_access_token, "access", "ACCESS_TOKEN_EXPIRE_MINUTES", 60),
    (security.create_refresh_token, "refresh", "REFRESH_TOKEN_EXPIRE_DAYS", 86400),
    (security.create_email_verification_token, "email_verification", "EMAIL_VERIFICATION_TOKEN_EXPIRE_MINUTES", 60),
    (security.create_password_reset_token, "password_reset", "PASSWORD_RESET_TOKEN_EXPIRE_MINUTES", 60),
])
def test_all_token_purposes_round_trip_keep_expiry_and_unique_jti(token_settings, creator, purpose, lifetime_field, multiplier):
    before = int(time.time())
    first = security.decode_token(creator(USER_ID, EMAIL))
    second = security.decode_token(creator(USER_ID, EMAIL))
    after = int(time.time())
    assert (first is not None and second is not None) is True
    expected_claims = {"sub", "email", "type", "exp", "jti"}
    if purpose in {"access", "refresh"}:
        expected_claims.add("authEpoch")
        assert (type(first["authEpoch"]) is int and first["authEpoch"] == 0) is True
        assert (type(second["authEpoch"]) is int and second["authEpoch"] == 0) is True
    assert (set(first) == expected_claims and set(second) == expected_claims) is True
    assert (first["sub"] == USER_ID and first["email"] == EMAIL and first["type"] == purpose) is True
    assert (isinstance(first["jti"], str) and len(first["jti"]) == 32) is True
    assert (first["jti"] != second["jti"]) is True
    duration = getattr(token_settings, lifetime_field) * multiplier
    assert (before + duration <= first["exp"] <= after + duration) is True


@pytest.mark.parametrize("creator", [security.create_access_token, security.create_refresh_token])
def test_session_tokens_preserve_explicit_auth_epoch(token_settings, creator):
    claims = security.decode_token(creator(USER_ID, EMAIL, auth_epoch=7))
    assert (type(claims["authEpoch"]) is int and claims["authEpoch"] == 7) is True


@pytest.mark.parametrize("case", ["expired", "tampered", "wrong_key", "unsigned", "wrong_algorithm", "malformed", "bad_base64", "non_object"])
def test_invalid_token_classes_fail_closed_without_library_exceptions(token_settings, case):
    payload = _claims(lifetime_seconds=-60 if case == "expired" else 300)
    token = _legacy_token(payload)
    if case == "tampered":
        header, claims, signature = token.split(".")
        tampered = {**payload, "email": "changed@keywise.test"}
        token = f"{header}.{_segment(json.dumps(tampered).encode())}.{signature}"
    elif case == "wrong_key":
        token = _legacy_token(payload, key="different-public-test-signing-key-at-least-32-characters")
    elif case == "unsigned":
        token = _legacy_token(payload, algorithm="none")
    elif case == "wrong_algorithm":
        token = _legacy_token(payload, algorithm="HS384")
    elif case == "malformed":
        token = "not-a-compact-jwt"
    elif case == "bad_base64":
        token = "@@@.@@@.@@@"
    elif case == "non_object":
        token = _legacy_token(["public", "not", "claims"])
    assert (security.decode_token(token) is None) is True


def test_decoder_uses_the_server_configured_algorithm_allowlist(token_settings, monkeypatch):
    # Preserve configured nondefault algorithms without deriving trust from alg.
    monkeypatch.setattr(token_settings, "JWT_ALGORITHM", "HS384")
    assert (security.decode_token(_legacy_token(_claims(), algorithm="HS384")) is not None) is True
    assert (security.decode_token(_legacy_token(_claims(), algorithm="HS256")) is None) is True


def test_legacy_refresh_hash_record_rotates_and_replay_revokes_family(token_settings, db, admin_user, client):
    claims = _claims(purpose="refresh")
    claims.update({"sub": str(admin_user.id), "email": admin_user.email})
    legacy = _legacy_token(claims)
    original_hash = hashlib.sha256(legacy.encode()).hexdigest()
    create_refresh_token(db, str(admin_user.id), original_hash, datetime.now(UTC) + timedelta(minutes=5), family_id=claims["jti"])
    db.commit()
    response = client.post("/auth/refresh", json={"refreshToken": legacy})
    assert (response.status_code == 200) is True
    rotated = response.json()
    assert (security.decode_token(rotated["accessToken"])["type"] == "access") is True
    assert (security.decode_token(rotated["refreshToken"])["type"] == "refresh") is True
    old_row = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == original_hash))
    assert (old_row is not None and old_row.revoked_at is not None) is True
    replay = client.post("/auth/refresh", json={"refreshToken": legacy})
    assert (replay.status_code == 401) is True
    family = list(db.scalars(select(RefreshToken).where(RefreshToken.family_id == claims["jti"])))
    assert (len(family) == 2 and all(row.revoked_at is not None for row in family)) is True


@pytest.mark.parametrize("purpose", ["access", "email_verification", "password_reset"])
def test_other_token_purposes_do_not_authorize_refresh(token_settings, db, purpose):
    with pytest.raises(HTTPException) as failure:
        refresh_access_token(db, refresh_token=_legacy_token(_claims(purpose=purpose)))
    assert (failure.value.status_code == 401) is True


def test_missing_optional_registered_claims_are_not_new_requirements(token_settings):
    payload = {"sub": USER_ID, "email": EMAIL, "type": "access"}
    assert (security.decode_token(_legacy_token(payload)) == payload) is True


def test_legacy_signature_padding_acceptance_preserves_exact_hash_input(token_settings):
    token = _legacy_token(_claims())
    padded = token + "="
    assert (security.decode_token(padded) == security.decode_token(token)) is True
    assert (security.hash_token(padded) == hashlib.sha256(padded.encode()).hexdigest()) is True
    assert (security.hash_token(padded) != security.hash_token(token)) is True


def test_configuration_key_errors_are_not_reclassified_as_invalid_tokens(token_settings, monkeypatch):
    token = _legacy_token(_claims())
    monkeypatch.setattr(token_settings, "JWT_SECRET_KEY", "-----BEGIN PUBLIC KEY-----\nPUBLIC INVALID TEST KEY\n-----END PUBLIC KEY-----")
    with pytest.raises(Exception) as failure:
        security.decode_token(token)
    assert (type(failure.value).__name__ in {"JWKError", "InvalidKeyError"}) is True


@pytest.mark.parametrize("purpose", ["access", "refresh", "email_verification", "password_reset"])
def test_legacy_token_access_endpoint_keeps_purpose_guard(token_settings, admin_user, client, purpose):
    payload = _claims(purpose=purpose)
    payload.update({"sub": str(admin_user.id), "email": admin_user.email})
    response = client.get("/me", headers={"Authorization": f"Bearer {_legacy_token(payload)}"})
    assert (response.status_code == (200 if purpose == "access" else 401)) is True
