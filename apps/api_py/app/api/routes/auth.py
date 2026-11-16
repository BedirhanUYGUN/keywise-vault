from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Body, Depends, HTTPException, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.deps import get_db_session, user_profile_response
from app.core.config import get_settings
from app.core.cookies import clear_auth_cookies, set_auth_cookies
from app.core.security import decode_token, is_current_session
from app.db.repositories.users_repo import get_user_by_id
from app.schemas.auth import (
    BootstrapOut,
    EmailVerificationConfirmSchema,
    EmailVerificationResendSchema,
    LoginRequest,
    PasswordResetConfirmSchema,
    PasswordResetPrepareSchema,
    PasswordResetRequestSchema,
    RefreshRequest,
    RegisterPurposeEnum,
    RegisterOut,
    RegisterRequest,
)
from app.core.rate_limit import check_rate_limit
from app.services.auth_service import (
    login_with_password,
    logout_refresh_token,
    prepare_password_reset,
    refresh_access_token,
    request_password_reset,
    request_resend_verification,
    reset_password_with_token,
    verify_email_with_token,
)
from app.services.registration_service import register_with_profile


router = APIRouter(prefix="/auth", tags=["auth"])


def _resolve_client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _resolve_session_context(request: Request) -> tuple[str, str]:
    return _resolve_client_ip(request), request.headers.get("user-agent", "").strip()


def _resolve_refresh_token(
    payload: Optional[RefreshRequest], request: Request
) -> str:
    if payload and payload.refreshToken:
        return payload.refreshToken

    settings = get_settings()
    cookie_token = request.cookies.get(settings.REFRESH_TOKEN_COOKIE_NAME)
    if cookie_token:
        return cookie_token

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="No refresh token provided",
    )


def _resolve_optional_access_token(request: Request) -> Optional[str]:
    auth_header = request.headers.get("authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:]

    settings = get_settings()
    return request.cookies.get(settings.ACCESS_TOKEN_COOKIE_NAME)


def _resolve_optional_refresh_token(
    payload: Optional[RefreshRequest], request: Request
) -> Optional[str]:
    if payload and payload.refreshToken:
        return payload.refreshToken

    settings = get_settings()
    return request.cookies.get(settings.REFRESH_TOKEN_COOKIE_NAME)


def _anonymous_bootstrap_response() -> JSONResponse:
    response = JSONResponse(
        content={"authenticated": False, "user": None, "tokens": None}
    )
    clear_auth_cookies(response)
    return response


@router.post("/login")
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db_session),
):
    client_ip = _resolve_client_ip(request)
    normalized_email = payload.email.strip().lower()

    per_ip_allowed = check_rate_limit(
        key=f"login:ip:{client_ip}",
        limit=30,
        window_seconds=60,
    )
    per_email_allowed = check_rate_limit(
        key=f"login:email:{client_ip}:{normalized_email}",
        limit=8,
        window_seconds=60,
    )
    if not (per_ip_allowed and per_email_allowed):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many login attempts. Please try again later.",
        )

    ip_address, user_agent = _resolve_session_context(request)
    token_data = login_with_password(
        db,
        email=payload.email,
        password=payload.password,
        user_agent=user_agent,
        ip_address=ip_address,
    )

    settings = get_settings()
    response = JSONResponse(content={
        "accessToken": token_data["accessToken"],
        "refreshToken": token_data["refreshToken"],
        "tokenType": token_data["tokenType"],
        "expiresAt": token_data["expiresAt"].isoformat(),
    })

    set_auth_cookies(
        response,
        access_token=token_data["accessToken"],
        refresh_token=token_data["refreshToken"],
        access_max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        refresh_max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
    )

    return response


@router.post("/bootstrap", response_model=BootstrapOut)
def bootstrap(
    request: Request,
    payload: Optional[RefreshRequest] = Body(default=None),
    db: Session = Depends(get_db_session),
):
    client_ip = _resolve_client_ip(request)
    if not check_rate_limit(
        key=f"bootstrap:{client_ip}",
        limit=60,
        window_seconds=60,
    ):
        return _anonymous_bootstrap_response()

    access_token = _resolve_optional_access_token(request)
    if access_token:
        access_payload = decode_token(access_token)
        if access_payload and access_payload.get("type") == "access":
            user_id = access_payload.get("sub")
            user = get_user_by_id(db, user_id) if user_id else None
            if is_current_session(access_payload, user):
                return {
                    "authenticated": True,
                    "user": user_profile_response(user, db),
                    "tokens": None,
                }

    refresh_token = _resolve_optional_refresh_token(payload, request)
    if not refresh_token:
        return _anonymous_bootstrap_response()

    try:
        ip_address, user_agent = _resolve_session_context(request)
        token_data = refresh_access_token(
            db,
            refresh_token=refresh_token,
            user_agent=user_agent,
            ip_address=ip_address,
        )
        next_payload = decode_token(token_data["accessToken"])
        user_id = next_payload.get("sub") if next_payload else None
        user = get_user_by_id(db, user_id) if user_id else None
        if not is_current_session(next_payload or {}, user):
            return _anonymous_bootstrap_response()
    except HTTPException:
        return _anonymous_bootstrap_response()

    settings = get_settings()
    content = {
        "authenticated": True,
        "user": user_profile_response(user, db),
        "tokens": token_data,
    }
    response = JSONResponse(content=jsonable_encoder(content))
    set_auth_cookies(
        response,
        access_token=token_data["accessToken"],
        refresh_token=token_data["refreshToken"],
        access_max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        refresh_max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
    )
    return response


@router.post("/refresh")
def refresh(
    request: Request,
    payload: Optional[RefreshRequest] = Body(default=None),
    db: Session = Depends(get_db_session),
):
    client_ip = _resolve_client_ip(request)
    allowed = check_rate_limit(
        key=f"refresh:{client_ip}",
        limit=20,
        window_seconds=60,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many refresh attempts. Please try again later.",
        )

    refresh_token = _resolve_refresh_token(payload, request)

    ip_address, user_agent = _resolve_session_context(request)
    token_data = refresh_access_token(
        db,
        refresh_token=refresh_token,
        user_agent=user_agent,
        ip_address=ip_address,
    )

    settings = get_settings()
    response = JSONResponse(content={
        "accessToken": token_data["accessToken"],
        "refreshToken": token_data["refreshToken"],
        "tokenType": token_data["tokenType"],
        "expiresAt": token_data["expiresAt"].isoformat(),
    })

    set_auth_cookies(
        response,
        access_token=token_data["accessToken"],
        refresh_token=token_data["refreshToken"],
        access_max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        refresh_max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
    )

    return response


@router.post("/logout")
def logout(
    request: Request,
    payload: Optional[RefreshRequest] = Body(default=None),
    db: Session = Depends(get_db_session),
):
    client_ip = _resolve_client_ip(request)
    if not check_rate_limit(
        key=f"logout:{client_ip}",
        limit=60,
        window_seconds=60,
    ):
        response = JSONResponse(content={"message": "logged_out"})
        clear_auth_cookies(response)
        return response

    try:
        refresh_token = _resolve_refresh_token(payload, request)
        logout_refresh_token(db, refresh_token=refresh_token)
    except HTTPException:
        pass

    response = JSONResponse(content={"message": "logged_out"})
    clear_auth_cookies(response)
    return response


@router.post("/register", response_model=RegisterOut, status_code=201)
def register(
    payload: RegisterRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db_session),
):
    client_ip = _resolve_client_ip(request)
    is_join_flow = (
        payload.purpose == RegisterPurposeEnum.organization
        and payload.organizationMode == "join"
    )

    allowed = check_rate_limit(
        key=f"register:{'join' if is_join_flow else 'create'}:{client_ip}",
        limit=8 if is_join_flow else 12,
        window_seconds=60,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Please try again later.",
        )

    return register_with_profile(db, payload, background_tasks=background_tasks)


@router.post("/forgot-password")
def forgot_password(
    payload: PasswordResetRequestSchema,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db_session),
):
    client_ip = _resolve_client_ip(request)
    normalized_email = payload.email.strip().lower()

    # Bind the per-email bucket to the requesting IP so a single attacker
    # cannot pre-emptively exhaust a victim's reset budget from one host and
    # lock them out for the entire window. A genuine user retrying from the
    # same IP still hits the same key — quota stays meaningful — but a
    # distributed enumeration attack now needs a per-IP burst too, which the
    # IP bucket below caps independently.
    allowed = check_rate_limit(
        key=f"forgot_password:email_ip:{normalized_email}:{client_ip}",
        limit=3,
        window_seconds=900,
    )
    if not allowed:
        return {"message": "ok"}

    ip_allowed = check_rate_limit(
        key=f"forgot_password:ip:{client_ip}",
        limit=10,
        window_seconds=900,
    )
    if not ip_allowed:
        return {"message": "ok"}

    # Mail gateway latency is moved off the request thread. We still always
    # return 200 with `{"message": "ok"}` — never leaking whether the address
    # is registered or whether the gateway is up.
    request_password_reset(db, email=normalized_email, background_tasks=background_tasks)
    return {"message": "ok"}


@router.post("/verify-email")
def verify_email(
    payload: EmailVerificationConfirmSchema,
    request: Request,
    db: Session = Depends(get_db_session),
):
    client_ip = _resolve_client_ip(request)

    allowed = check_rate_limit(
        key=f"verify_email:ip:{client_ip}",
        limit=20,
        window_seconds=900,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Please try again later.",
        )

    verify_email_with_token(db, token=payload.token, auth_key=payload.authKey)
    return {"message": "ok"}


@router.post("/resend-verification")
def resend_verification(
    payload: EmailVerificationResendSchema,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db_session),
):
    from app.services.email_service import EmailSendError

    client_ip = _resolve_client_ip(request)
    normalized_email = payload.email.strip().lower()

    allowed = check_rate_limit(
        key=f"resend_verification:email:{normalized_email}",
        limit=3,
        window_seconds=900,
    )
    if not allowed:
        return {"message": "ok"}

    ip_allowed = check_rate_limit(
        key=f"resend_verification:ip:{client_ip}",
        limit=10,
        window_seconds=900,
    )
    if not ip_allowed:
        return {"message": "ok"}

    try:
        request_resend_verification(
            db, email=normalized_email, background_tasks=background_tasks
        )
    except EmailSendError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="E-posta gonderimi yapilandirilmamis. Lutfen yonetici ile iletisime gecin.",
        )

    return {"message": "ok"}


@router.post("/reset-password")
def reset_password(
    payload: PasswordResetConfirmSchema,
    request: Request,
    db: Session = Depends(get_db_session),
):
    client_ip = _resolve_client_ip(request)

    allowed = check_rate_limit(
        key=f"reset_password:ip:{client_ip}",
        limit=10,
        window_seconds=900,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Please try again later.",
        )

    reset_password_with_token(
        db,
        token=payload.token,
        new_password=payload.newPassword,
        vault_profile=payload.vaultProfile.model_dump() if payload.vaultProfile else None,
        discard_vault=payload.discardVault,
    )
    return {"message": "ok"}


@router.post("/reset-password/prepare")
def reset_password_prepare(
    payload: PasswordResetPrepareSchema,
    request: Request,
    db: Session = Depends(get_db_session),
):
    """Sifirlama token'iyla vault profilini (sifreli) dondurur; token'i tuketmez."""
    client_ip = _resolve_client_ip(request)

    allowed = check_rate_limit(
        key=f"reset_password_prepare:ip:{client_ip}",
        limit=20,
        window_seconds=900,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Please try again later.",
        )

    return prepare_password_reset(db, token=payload.token)
