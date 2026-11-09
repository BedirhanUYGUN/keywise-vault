import uuid
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from typing import Any, Dict, Optional

import jwt
from jwt import InvalidTokenError
from passlib.context import CryptContext

from app.core.config import get_settings


pwd_context = CryptContext(schemes=["argon2"], deprecated="auto")


def verify_password(plain_password: str, password_hash: str) -> bool:
    return pwd_context.verify(plain_password, password_hash)


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def _create_token(payload: Dict[str, Any], expires_delta: timedelta) -> str:
    settings = get_settings()
    to_encode = payload.copy()
    expire = datetime.now(timezone.utc) + expires_delta
    to_encode.update({"exp": expire, "jti": uuid.uuid4().hex})
    return jwt.encode(
        to_encode, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM
    )


def create_access_token(user_id: str, email: str, *, auth_epoch: int = 0) -> str:
    settings = get_settings()
    return _create_token(
        payload={"sub": user_id, "email": email, "type": "access", "authEpoch": auth_epoch},
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    )


def create_refresh_token(user_id: str, email: str, *, auth_epoch: int = 0) -> str:
    settings = get_settings()
    return _create_token(
        payload={"sub": user_id, "email": email, "type": "refresh", "authEpoch": auth_epoch},
        expires_delta=timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    )


def create_email_verification_token(user_id: str, email: str) -> str:
    settings = get_settings()
    return _create_token(
        payload={"sub": user_id, "email": email, "type": "email_verification"},
        expires_delta=timedelta(minutes=settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_MINUTES),
    )


def create_password_reset_token(user_id: str, email: str) -> str:
    settings = get_settings()
    return _create_token(
        payload={"sub": user_id, "email": email, "type": "password_reset"},
        expires_delta=timedelta(minutes=settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES),
    )


def decode_token(token: str) -> Optional[Dict[str, Any]]:
    settings = get_settings()
    try:
        payload = jwt.decode(
            token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM]
        )
        return payload
    except InvalidTokenError:
        return None


def hash_token(token: str) -> str:
    return sha256(token.encode("utf-8")).hexdigest()


def is_current_session(payload: dict, user) -> bool:
    """An absent epoch is compatible only with an untouched pre-migration user."""
    epoch = payload.get("authEpoch", 0)
    return bool(
        user and user.is_active and user.suspended_at is None
        and type(epoch) is int and epoch == user.auth_epoch
    )
