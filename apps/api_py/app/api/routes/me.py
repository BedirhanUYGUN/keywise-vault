import re
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session, user_profile_response
from app.core.config import get_settings
from app.core.security import get_password_hash, hash_token, verify_password
from app.db.repositories.audit_repo import (
    add_audit_event,
    list_user_scoped_activity,
)
from app.db.repositories.project_repo import list_project_ids_for_user
from app.db.repositories.vault_repo import get_user_vault_profile, upsert_user_vault_profile
from app.db.repositories.users_repo import (
    get_active_session_by_id,
    list_active_sessions_for_user,
    revoke_all_refresh_tokens_for_user,
    revoke_other_refresh_tokens,
    revoke_refresh_token,
)
from app.schemas.auth import (
    PasswordChangeRequest,
    PreferencesUpdateRequest,
    ProfileUpdateRequest,
    SessionOut,
)
from app.schemas.vault import VaultProfileOut, VaultProfileUpsertRequest


router = APIRouter(prefix="/me", tags=["me"])


@router.get("")
def me(user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    return user_profile_response(user, db)


@router.get("/vault-profile", response_model=VaultProfileOut)
def get_vault_profile(
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    profile = get_user_vault_profile(db, str(user.id))
    if not profile:
        return {"configured": False}
    return profile


@router.put("/vault-profile", response_model=VaultProfileOut)
def put_vault_profile(
    payload: VaultProfileUpsertRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    # Capture the previous publicKey before upsert so we can record whether
    # this call was a real key rotation (e.g. vault password change → new key
    # pair). The upsert layer also uses this signal to drop now-orphan
    # ProjectVaultKey wraps; the audit event simply reflects what happened.
    existing = get_user_vault_profile(db, str(user.id))
    previous_public_key = existing.get("publicKey") if existing else None
    new_public_key = payload.publicKey.model_dump()
    rotated = previous_public_key is not None and previous_public_key != new_public_key

    profile = upsert_user_vault_profile(
        db,
        user_id=str(user.id),
        public_key=new_public_key,
        encrypted_private_key=payload.encryptedPrivateKey.model_dump(),
        kdf=payload.kdf.model_dump(),
    )
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=None,
        action="vault_profile_updated",
        target_type="vault_profile",
        target_id=str(user.id),
        metadata={
            "publicKeyCurve": payload.publicKey.crv,
            "kdf": payload.kdf.name,
            "rotated": rotated,
        },
    )
    db.commit()
    return profile


@router.patch("/preferences")
def update_preferences(
    payload: PreferencesUpdateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    current = dict(user.preferences or {})
    if payload.maskValues is not None:
        current["maskValues"] = payload.maskValues
    if payload.clipboardSeconds is not None:
        bounded = max(5, min(300, payload.clipboardSeconds))
        current["clipboardSeconds"] = bounded
    user.preferences = current
    db.add(user)
    db.commit()
    db.refresh(user)
    return user_profile_response(user, db)


@router.patch("/profile")
def update_profile(
    payload: ProfileUpdateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    display_name = payload.displayName.strip()
    if not display_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="displayName is required",
        )

    user.display_name = display_name
    db.add(user)
    db.commit()
    db.refresh(user)
    return user_profile_response(user, db)


@router.patch("/password")
def change_password(
    payload: PasswordChangeRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    pw = payload.newPassword
    if len(pw) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be at least 8 characters",
        )
    if not re.search(r"[a-z]", pw):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must include at least one lowercase character",
        )
    if not re.search(r"[A-Z]", pw):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must include at least one uppercase character",
        )
    if not re.search(r"\d", pw):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must include at least one digit",
        )
    if not re.search(r"[^A-Za-z0-9]", pw):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must include at least one special character",
        )

    if not verify_password(payload.currentPassword, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect",
        )

    # Apply all three mutations atomically. If anything raises before the
    # final commit, SQLAlchemy will roll back the entire transaction — we
    # cannot leave a state where the password is changed but old sessions
    # were not revoked, or where neither side is audited.
    try:
        user.password_hash = get_password_hash(payload.newPassword)
        db.add(user)
        revoke_all_refresh_tokens_for_user(db, str(user.id))
        add_audit_event(
            db,
            actor_user_id=str(user.id),
            project_slug=None,
            action="password_changed",
            target_type="user",
            target_id=str(user.id),
            metadata={"method": "self_service"},
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {"ok": True}


def _parse_since(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    raw = value.strip()
    if not raw:
        return None
    try:
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        parsed = datetime.fromisoformat(raw)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid 'since' timestamp; expected ISO-8601",
        ) from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


@router.get("/activity")
def get_my_activity(
    limit: int = Query(default=10, ge=1, le=50),
    since: Optional[str] = Query(default=None),
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Recent audit events the current user can see.

    Scopes to projects the user is a member of plus the user's own
    events. Frontend polls this for the LiveDashboard feed.
    """
    project_ids = list_project_ids_for_user(db, str(user.id))
    since_dt = _parse_since(since)
    events = list_user_scoped_activity(
        db,
        user_id=str(user.id),
        project_ids=project_ids,
        limit=limit,
        since=since_dt,
    )
    return events


def _session_to_out(session_row) -> SessionOut:
    return SessionOut(
        id=str(session_row.id),
        sessionLabel=session_row.session_label or "Unknown device",
        userAgent=session_row.user_agent,
        ipAddress=session_row.ip_address,
        createdAt=session_row.created_at,
        lastUsedAt=session_row.last_used_at,
        expiresAt=session_row.expires_at,
    )


@router.get("/sessions", response_model=List[SessionOut])
def list_my_sessions(
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    rows = list_active_sessions_for_user(db, str(user.id))
    return [_session_to_out(item) for item in rows]


@router.delete("/sessions")
def revoke_my_sessions(
    request: Request,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    settings = get_settings()
    refresh_token = request.cookies.get(settings.REFRESH_TOKEN_COOKIE_NAME)
    if refresh_token:
        current_token_hash = hash_token(refresh_token)
        revoked_count = revoke_other_refresh_tokens(db, str(user.id), current_token_hash)
    else:
        # No refresh token in request context; fall back to revoking all sessions
        # since we cannot identify the current session to preserve it.
        revoked_count = revoke_all_refresh_tokens_for_user(db, str(user.id))
    db.commit()
    return {"revokedCount": revoked_count}


@router.delete("/sessions/{session_id}")
def revoke_my_session(
    session_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    token_row = get_active_session_by_id(db, str(user.id), session_id)
    if not token_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found",
        )

    revoke_refresh_token(db, token_row)
    db.commit()
    return {"ok": True}
