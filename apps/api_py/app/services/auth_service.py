from datetime import datetime, timedelta, timezone
import logging
from typing import Optional

from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import (
    create_access_token,
    create_email_verification_token,
    create_password_reset_token,
    create_refresh_token,
    decode_token,
    get_password_hash,
    hash_token,
    verify_password,
)
from app.db.repositories.users_repo import (
    create_refresh_token as create_refresh_token_record,
    delete_expired_or_revoked_refresh_tokens,
    get_refresh_token_by_hash,
    get_user_by_email,
    get_user_by_id,
    revoke_all_refresh_tokens_for_user,
    revoke_refresh_token_family,
    revoke_refresh_token,
)
from app.db.models import EmailVerificationToken, PasswordResetToken
from app.services.supabase_auth import (
    create_supabase_user,
    login_with_supabase_password,
    resolve_user_from_supabase_token,
)

logger = logging.getLogger(__name__)


_DUMMY_PASSWORD_HASH: Optional[str] = None


def _verify_dummy_password(password: str) -> None:
    global _DUMMY_PASSWORD_HASH
    if _DUMMY_PASSWORD_HASH is None:
        _DUMMY_PASSWORD_HASH = get_password_hash("constant-time-dummy-password")
    verify_password(password, _DUMMY_PASSWORD_HASH)


def _build_session_label(user_agent: Optional[str]) -> str:
    if not user_agent:
        return "Unknown device"

    agent = user_agent.lower()
    if "edg" in agent:
        browser = "Edge"
    elif "chrome" in agent:
        browser = "Chrome"
    elif "firefox" in agent:
        browser = "Firefox"
    elif "safari" in agent:
        browser = "Safari"
    else:
        browser = "Browser"

    if "windows" in agent:
        os_name = "Windows"
    elif "mac os" in agent or "macintosh" in agent:
        os_name = "macOS"
    elif "linux" in agent:
        os_name = "Linux"
    elif "android" in agent:
        os_name = "Android"
    elif "iphone" in agent or "ipad" in agent or "ios" in agent:
        os_name = "iOS"
    else:
        os_name = "Unknown OS"

    return f"{browser} on {os_name}"


def login_with_password(
    db: Session,
    *,
    email: str,
    password: str,
    user_agent: Optional[str] = None,
    ip_address: Optional[str] = None,
):
    settings = get_settings()
    normalized_email = email.strip().lower()

    if settings.SUPABASE_AUTH_ENABLED:
        try:
            supabase_session = login_with_supabase_password(
                email=normalized_email, password=password
            )
        except HTTPException as exc:
            user = get_user_by_email(db, normalized_email)
            # Bridge YALNIZCA gercek ilk migrasyon icindir: Supabase oncesi var
            # olan, hic Supabase'e baglanmamis (supabase_user_id IS NULL) legacy
            # bir kullanici. `not user.supabase_user_id` kosulu kritiktir: zaten
            # Supabase kimligi olan bir kullanici icin Supabase 401'i (ornegin
            # IdP'de devre disi birakilmis/banlanmis) SERT bir hatadir; local
            # password ile yeniden provision edip IdP kilidini delmemeliyiz.
            can_bridge_local_user = (
                exc.status_code == status.HTTP_401_UNAUTHORIZED
                and user is not None
                and user.is_active
                and not user.supabase_user_id
                and verify_password(password, user.password_hash)
            )
            if not can_bridge_local_user:
                raise

            if user is None:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid credentials",
                )

            try:
                supabase_user = create_supabase_user(
                    email=normalized_email,
                    password=password,
                    display_name=user.display_name,
                )
                user.supabase_user_id = str(supabase_user["id"])
                db.add(user)
                db.commit()
                db.refresh(user)
            except HTTPException as bridge_exc:
                if bridge_exc.status_code != status.HTTP_409_CONFLICT:
                    raise

            supabase_session = login_with_supabase_password(
                email=normalized_email, password=password
            )

        user = resolve_user_from_supabase_token(db, supabase_session["accessToken"])

        if not user.email_verified:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "email_not_verified",
                    "message": "E-posta adresinizi dogrulayin.",
                    "email": user.email,
                },
            )

        access_token = create_access_token(str(user.id), user.role.value, user.email)
        refresh_token = create_refresh_token(str(user.id), user.role.value, user.email)

        expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
        refresh_payload = decode_token(refresh_token) or {}
        delete_expired_or_revoked_refresh_tokens(db)
        create_refresh_token_record(
            db,
            str(user.id),
            hash_token(refresh_token),
            expires_at + timedelta(days=7),
            family_id=refresh_payload.get("jti"),
            session_label=_build_session_label(user_agent),
            user_agent=user_agent,
            ip_address=ip_address,
            last_used_at=datetime.now(timezone.utc),
        )
        db.commit()

        return {
            "accessToken": access_token,
            "refreshToken": refresh_token,
            "tokenType": "bearer",
            "expiresAt": expires_at,
        }

    user = get_user_by_email(db, normalized_email)
    if not user:
        _verify_dummy_password(password)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials"
        )
    if not user.is_active or not verify_password(password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials"
        )

    if not user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "email_not_verified",
                "message": "E-posta adresinizi dogrulayin.",
                "email": user.email,
            },
        )

    access_token = create_access_token(str(user.id), user.role.value, user.email)
    refresh_token = create_refresh_token(str(user.id), user.role.value, user.email)

    expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    refresh_payload = decode_token(refresh_token) or {}
    delete_expired_or_revoked_refresh_tokens(db)
    create_refresh_token_record(
        db,
        str(user.id),
        hash_token(refresh_token),
        expires_at + timedelta(days=7),
        family_id=refresh_payload.get("jti"),
        session_label=_build_session_label(user_agent),
        user_agent=user_agent,
        ip_address=ip_address,
        last_used_at=datetime.now(timezone.utc),
    )
    db.commit()

    return {
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "tokenType": "bearer",
        "expiresAt": expires_at,
    }


def refresh_access_token(
    db: Session,
    *,
    refresh_token: str,
    user_agent: Optional[str] = None,
    ip_address: Optional[str] = None,
):
    settings = get_settings()
    payload = decode_token(refresh_token)
    if not payload or payload.get("type") != "refresh":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token"
        )

    token_row = get_refresh_token_by_hash(db, hash_token(refresh_token))
    if not token_row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token expired or revoked",
        )
    if token_row.revoked_at is not None:
        if token_row.family_id:
            revoke_refresh_token_family(db, str(token_row.user_id), token_row.family_id)
            db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token expired or revoked",
        )
    expires = token_row.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token expired or revoked",
        )

    user = get_user_by_id(db, str(token_row.user_id))
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found"
        )

    if not revoke_refresh_token(db, token_row):
        # Lost the race to another concurrent refresh: a sibling request
        # already rotated this token. Treat as reuse to be safe — revoke the
        # entire family and reject.
        if token_row.family_id:
            revoke_refresh_token_family(db, str(token_row.user_id), token_row.family_id)
            db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token expired or revoked",
        )

    access_token = create_access_token(str(user.id), user.role.value, user.email)
    new_refresh_token = create_refresh_token(str(user.id), user.role.value, user.email)
    family_id = token_row.family_id or str(token_row.id)

    expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    create_refresh_token_record(
        db,
        str(user.id),
        hash_token(new_refresh_token),
        expires_at + timedelta(days=7),
        family_id=family_id,
        session_label=_build_session_label(user_agent or token_row.user_agent),
        user_agent=user_agent or token_row.user_agent,
        ip_address=ip_address or token_row.ip_address,
        last_used_at=datetime.now(timezone.utc),
    )
    db.commit()

    return {
        "accessToken": access_token,
        "refreshToken": new_refresh_token,
        "tokenType": "bearer",
        "expiresAt": expires_at,
    }


def logout_refresh_token(db: Session, *, refresh_token: str):
    token_row = get_refresh_token_by_hash(db, hash_token(refresh_token))
    if not token_row or token_row.revoked_at is not None:
        return
    expires = token_row.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires <= datetime.now(timezone.utc):
        return
    revoke_refresh_token(db, token_row)
    db.commit()


def request_password_reset(
    db: Session,
    *,
    email: str,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    """Request password reset.

    When ``background_tasks`` is supplied the actual SMTP/Resend call is
    deferred until after the response is flushed, so a slow mail gateway
    does not pin a request-thread for up to 10s. Tests call this without
    a BackgroundTasks instance and rely on the synchronous path to assert
    on send-side behavior; that path still raises EmailSendError so the
    caller can decide the HTTP status. When background-tasks is used the
    send failure is logged but never visible to the client (we already
    committed the token row, so the user can retry).
    """
    from app.services.email_service import (
        EmailSendError,
        send_password_reset_email,
    )

    normalized_email = email.strip().lower()
    user = get_user_by_email(db, normalized_email)
    if not user or not user.is_active:
        return

    settings = get_settings()
    token = create_password_reset_token(str(user.id), user.email)
    db.add(
        PasswordResetToken(
            token_hash=hash_token(token),
            user_id=user.id,
            expires_at=datetime.now(timezone.utc)
            + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES),
        )
    )
    db.commit()

    if background_tasks is None:
        send_password_reset_email(user.email, token)
        return

    target_email = user.email

    def _send() -> None:
        try:
            send_password_reset_email(target_email, token)
        except EmailSendError:
            # Alarm uretilebilir yapilandirilmis hata: bir mail-gateway kesintisi
            # aksi halde yalnizca dagilmis loglar uretir ve sessizce hesap
            # kurtarmayi bozar. Bu marker'i izleme/alerting'e baglayin.
            logger.error(
                "EMAIL_DELIVERY_FAILED channel=password_reset email=%s",
                target_email,
                exc_info=True,
            )

    background_tasks.add_task(_send)


def reset_password_with_token(db: Session, *, token: str, new_password: str) -> None:
    from app.db.models.audit import AuditEvent
    from app.services.email_service import EmailSendError, send_password_changed_email

    payload = decode_token(token)
    if not payload or payload.get("type") != "password_reset":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Gecersiz veya suresi dolmus sifirlama baglantisi.",
        )

    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Gecersiz sifirlama token'i.",
        )

    user = get_user_by_id(db, user_id)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Gecersiz veya suresi dolmus sifirlama baglantisi.",
        )

    now = datetime.now(timezone.utc)
    reset_token = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == hash_token(token),
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.expires_at > now,
        )
    )
    if reset_token is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Gecersiz veya suresi dolmus sifirlama baglantisi.",
        )

    user.password_hash = get_password_hash(new_password)
    db.add(user)

    revoke_all_refresh_tokens_for_user(db, str(user.id))

    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.used_at.is_(None),
    ).update({"used_at": now}, synchronize_session=False)

    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="password_reset",
            target_type="user",
            target_id=user.id,
            meta={"method": "token"},
        )
    )

    db.commit()

    try:
        send_password_changed_email(user.email)
    except EmailSendError:
        logger.exception("Sifre degisikligi bildirimi gonderilemedi: %s", user.email)


def issue_email_verification(
    db: Session,
    user,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    """Create a new verification token and send the mail.

    See ``request_password_reset`` for the sync/background contract.
    """
    from app.services.email_service import (
        EmailSendError,
        is_email_configured,
        send_email_verification,
    )

    # E-posta dogrulamasi login'i bloke eden bir gate. Saglayici hic
    # yapilandirilmamissa, token uretip arka plana atip sessizce dusurmek
    # yerine SENKRON ve gurultulu hata ver: boylece /resend-verification 503
    # dalina ulasir ve kayit (register) kullaniciyi olusturmadan once durur.
    if not is_email_configured():
        raise EmailSendError(
            "E-posta gonderimi yapilandirilmamis. RESEND_API_KEY/SMTP_HOST ayarlayin."
        )

    settings = get_settings()
    now = datetime.now(timezone.utc)

    # Invalidate any still-pending verification token for this user before
    # issuing a new one. Without this a saldırgan/buggy UI can spam the
    # endpoint and leave a fan of valid tokens in the inbox; only the most
    # recently issued one should be usable.
    db.query(EmailVerificationToken).filter(
        EmailVerificationToken.user_id == user.id,
        EmailVerificationToken.used_at.is_(None),
    ).update({"used_at": now}, synchronize_session=False)

    token = create_email_verification_token(str(user.id), user.email)
    db.add(
        EmailVerificationToken(
            token_hash=hash_token(token),
            user_id=user.id,
            expires_at=now
            + timedelta(minutes=settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_MINUTES),
        )
    )
    db.commit()

    if background_tasks is None:
        send_email_verification(user.email, token)
        return

    target_email = user.email

    def _send() -> None:
        try:
            send_email_verification(target_email, token)
        except EmailSendError:
            # Saglayici yapilandirilmis ama gecici (transient) bir gonderim
            # hatasi: kullanici dogrulanana kadar login bloke oldugundan bu
            # alarm uretilebilir bir marker olarak loglanir.
            logger.error(
                "EMAIL_DELIVERY_FAILED channel=email_verification email=%s",
                target_email,
                exc_info=True,
            )

    background_tasks.add_task(_send)


def verify_email_with_token(db: Session, *, token: str) -> None:
    from app.db.models.audit import AuditEvent

    payload = decode_token(token)
    if not payload or payload.get("type") != "email_verification":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Gecersiz veya suresi dolmus dogrulama baglantisi.",
        )

    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Gecersiz dogrulama token'i.",
        )

    user = get_user_by_id(db, user_id)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Gecersiz veya suresi dolmus dogrulama baglantisi.",
        )

    now = datetime.now(timezone.utc)
    token_row = db.scalar(
        select(EmailVerificationToken).where(
            EmailVerificationToken.token_hash == hash_token(token),
            EmailVerificationToken.user_id == user.id,
            EmailVerificationToken.used_at.is_(None),
            EmailVerificationToken.expires_at > now,
        )
    )
    if token_row is None:
        if user.email_verified:
            return
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Gecersiz veya suresi dolmus dogrulama baglantisi.",
        )

    if not user.email_verified:
        user.email_verified = True
        user.email_verified_at = now
        db.add(user)

    db.query(EmailVerificationToken).filter(
        EmailVerificationToken.user_id == user.id,
        EmailVerificationToken.used_at.is_(None),
    ).update({"used_at": now}, synchronize_session=False)

    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="email_verified",
            target_type="user",
            target_id=user.id,
            meta={"method": "token"},
        )
    )

    db.commit()


def request_resend_verification(
    db: Session,
    *,
    email: str,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    """Resend verification mail to an unverified user. Silent for unknown / verified emails."""
    normalized_email = email.strip().lower()
    user = get_user_by_email(db, normalized_email)
    if not user or not user.is_active or user.email_verified:
        return
    issue_email_verification(db, user, background_tasks=background_tasks)
