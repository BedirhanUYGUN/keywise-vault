import secrets
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import httpx
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import get_password_hash
from app.db.models import User
from app.db.models.enums import RoleEnum
from app.db.repositories.users_repo import get_user_by_email, get_user_by_supabase_user_id


def _extract_error_message(response: httpx.Response) -> str:
    try:
        payload = response.json()
    except ValueError:
        return response.text.strip()

    for key in ("error_description", "msg", "message", "error"):
        value = payload.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return response.text.strip()


def _email_confirmed_in_profile(profile: Dict[str, Any]) -> bool:
    """Supabase profilinde e-postanin onaylanmis olup olmadigini bildirir.

    Supabase, kullanicilari `email_confirm=True` ile olusturdugumuz icin
    `email_confirmed_at` (ya da `confirmed_at`) dolu doner. Bu durum, yerel
    `email_verified` gate'i ile Supabase'in gercekligi arasindaki ayrismayi
    kapatmak icin yerel bayraga yansitilir; aksi halde Supabase ile saglanan
    bir kullanici bizim mailimizi hic almadigi icin kalici 403 alir.
    """
    return bool(profile.get("email_confirmed_at") or profile.get("confirmed_at"))


def _supabase_auth_headers(api_key: str, *, access_token: Optional[str] = None):
    headers = {
        "apikey": api_key,
        "Content-Type": "application/json",
    }
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"
    return headers


def _fetch_supabase_user_profile(access_token: str) -> Optional[Dict[str, Any]]:
    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_ANON_KEY:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase auth is enabled but credentials are missing",
        )

    url = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/user"
    headers = _supabase_auth_headers(
        settings.SUPABASE_ANON_KEY, access_token=access_token
    )

    try:
        response = httpx.get(url, headers=headers, timeout=8.0)
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase auth service is unreachable",
        ) from exc

    if response.status_code != status.HTTP_200_OK:
        return None

    payload = response.json()
    if not payload.get("email"):
        return None
    return payload


def create_supabase_user(*, email: str, password: str, display_name: str) -> Dict[str, Any]:
    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase service role credentials are missing",
        )

    url = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/admin/users"
    headers = {
        "apikey": settings.SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "email": email,
        "password": password,
        "email_confirm": True,
        "user_metadata": {
            "name": display_name,
            "full_name": display_name,
        },
    }

    try:
        response = httpx.post(url, headers=headers, json=payload, timeout=10.0)
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase auth service is unreachable",
        ) from exc

    if response.status_code >= 400:
        detail = response.text
        if response.status_code == status.HTTP_422_UNPROCESSABLE_ENTITY:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email already registered",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=detail or "Supabase user could not be created",
        )

    body = response.json()
    if not body.get("id"):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Supabase response did not include user id",
        )
    return body


def login_with_supabase_password(*, email: str, password: str) -> Dict[str, Any]:
    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_ANON_KEY:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase auth is enabled but credentials are missing",
        )

    url = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/token?grant_type=password"
    payload = {"email": email, "password": password}

    try:
        response = httpx.post(
            url,
            headers=_supabase_auth_headers(settings.SUPABASE_ANON_KEY),
            json=payload,
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase auth service is unreachable",
        ) from exc

    if response.status_code >= 400:
        detail = _extract_error_message(response)
        if response.status_code in {
            status.HTTP_400_BAD_REQUEST,
            status.HTTP_401_UNAUTHORIZED,
        } and "invalid login credentials" in detail.lower():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid credentials",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=detail or "Supabase login failed",
        )

    body = response.json()
    access_token = str(body.get("access_token") or "").strip()
    refresh_token = str(body.get("refresh_token") or "").strip()
    if not access_token or not refresh_token:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Supabase response did not include session tokens",
        )

    expires_at_raw = body.get("expires_at")
    expires_at = datetime.now(timezone.utc)
    if isinstance(expires_at_raw, (int, float)):
        expires_at = datetime.fromtimestamp(expires_at_raw, tz=timezone.utc)

    return {
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "tokenType": str(body.get("token_type") or "bearer"),
        "expiresAt": expires_at,
    }


def refresh_supabase_session(*, refresh_token: str) -> Dict[str, Any]:
    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_ANON_KEY:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase auth is enabled but credentials are missing",
        )

    url = (
        f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/token"
        "?grant_type=refresh_token"
    )

    try:
        response = httpx.post(
            url,
            headers=_supabase_auth_headers(settings.SUPABASE_ANON_KEY),
            json={"refresh_token": refresh_token},
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase auth service is unreachable",
        ) from exc

    if response.status_code >= 400:
        detail = _extract_error_message(response)
        if response.status_code in {
            status.HTTP_400_BAD_REQUEST,
            status.HTTP_401_UNAUTHORIZED,
        }:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=detail or "Refresh token expired or revoked",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=detail or "Supabase refresh failed",
        )

    body = response.json()
    access_token = str(body.get("access_token") or "").strip()
    next_refresh_token = str(body.get("refresh_token") or "").strip()
    if not access_token or not next_refresh_token:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Supabase response did not include session tokens",
        )

    expires_at_raw = body.get("expires_at")
    expires_at = datetime.now(timezone.utc)
    if isinstance(expires_at_raw, (int, float)):
        expires_at = datetime.fromtimestamp(expires_at_raw, tz=timezone.utc)

    return {
        "accessToken": access_token,
        "refreshToken": next_refresh_token,
        "tokenType": str(body.get("token_type") or "bearer"),
        "expiresAt": expires_at,
    }


def logout_supabase_session(*, access_token: str) -> None:
    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_ANON_KEY:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase auth is enabled but credentials are missing",
        )

    url = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/logout"

    try:
        response = httpx.post(
            url,
            headers=_supabase_auth_headers(
                settings.SUPABASE_ANON_KEY, access_token=access_token
            ),
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase auth service is unreachable",
        ) from exc

    if response.status_code >= 400:
        detail = _extract_error_message(response)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=detail or "Supabase logout failed",
        )


def resolve_user_from_supabase_token(db: Session, access_token: str):
    settings = get_settings()
    profile = _fetch_supabase_user_profile(access_token)
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token",
        )

    email = profile["email"].strip().lower()
    supabase_user_id = str(profile.get("id") or "").strip()
    email_confirmed = _email_confirmed_in_profile(profile)
    now = datetime.now(timezone.utc)

    user = None
    if supabase_user_id:
        user = get_user_by_supabase_user_id(db, supabase_user_id)
    if not user:
        user = get_user_by_email(db, email)
        if user and supabase_user_id and not user.supabase_user_id:
            user.supabase_user_id = supabase_user_id
            db.add(user)
            db.commit()
            db.refresh(user)

    if not user and settings.SUPABASE_AUTO_PROVISION_USERS:
        metadata = profile.get("user_metadata") or {}
        display_name = (
            metadata.get("full_name")
            or metadata.get("name")
            or email.split("@")[0]
        )

        user = User(
            supabase_user_id=supabase_user_id or None,
            email=email,
            display_name=display_name,
            role=RoleEnum(settings.SUPABASE_DEFAULT_ROLE),
            password_hash=get_password_hash(secrets.token_urlsafe(48)),
            is_active=True,
            # Supabase = auth kaynagi: e-posta onayini yerel gate'e yansit.
            # Aksi halde auto-provision edilen kullanici hic mail almadigi icin
            # kalici 403 alir (login email dogrulamasiyla bloke).
            email_verified=email_confirmed,
            email_verified_at=now if email_confirmed else None,
        )
        db.add(user)
        db.commit()
        db.refresh(user)

    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )

    # Mevcut/yeni baglanmis kullanicilar icin de Supabase onayini geriye doldur:
    # Supabase auth aciksa dogrulama kaynagi Supabase'dir, yerel bayrak onunla
    # tutarli olmalidir (aksi halde gecmiste mailsiz olusmus bir kayit takilir).
    if email_confirmed and not user.email_verified:
        user.email_verified = True
        user.email_verified_at = now
        db.add(user)
        db.commit()
        db.refresh(user)

    return user
