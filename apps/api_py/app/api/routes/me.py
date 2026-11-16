from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session, user_profile_response
from app.core.config import get_settings
from app.db.models.enums import AccountTypeEnum
from app.core.security import get_password_hash, hash_token, verify_password
from app.db.repositories.audit_repo import (
    add_audit_event,
    list_user_scoped_activity,
)
from app.db.repositories.project_repo import list_project_ids_for_user
from app.services.account_service import AccountService
from app.services.company_vault_service import CompanyVaultService
from app.services.policies import QuotaPolicy
from app.services.vault_service import VaultService
from app.db.repositories.users_repo import (
    get_active_session_by_id,
    list_active_sessions_for_user,
    revoke_all_refresh_tokens_for_user,
    revoke_other_refresh_tokens,
    revoke_refresh_token,
)
from app.core.passwords import password_strength_error
from app.services.auth_service import change_credentials
from app.db.repositories.vault_repo import get_user_vault_profile
from app.schemas.auth import (
    CredentialsChangeRequest,
    PasswordChangeRequest,
    PreferencesUpdateRequest,
    AccountDeleteRequest,
    ProfileUpdateRequest,
    SessionOut,
)
from app.schemas.vault import CompanyVaultTransferRequest, CompanyVaultTransferTask, VaultProfileOut, VaultProfileUpsertRequest
from app.schemas.common import ApiCapabilitiesOut


router = APIRouter(prefix="/me", tags=["me"])


@router.get("")
def me(user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    return user_profile_response(user, db)


@router.get("/capabilities", response_model=ApiCapabilitiesOut)
def capabilities(user=Depends(get_current_user)):
    """Explicit read-only compatibility contract; no account or secret data."""
    return ApiCapabilitiesOut()


@router.get("/vault-profile", response_model=VaultProfileOut)
def get_vault_profile(
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return VaultService(db).get_user_profile(user_id=str(user.id))


@router.put("/vault-profile", response_model=VaultProfileOut)
def put_vault_profile(
    payload: VaultProfileUpsertRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return VaultService(db).upsert_user_profile(
        user_id=str(user.id),
        public_key=payload.publicKey.model_dump(),
        encrypted_private_key=payload.encryptedPrivateKey.model_dump(),
        kdf=payload.kdf.model_dump(),
        kdf_name=payload.kdf.name,
        public_key_curve=payload.publicKey.crv,
        recovery_envelope=(
            payload.recoveryEnvelope.model_dump() if payload.recoveryEnvelope else None
        ),
    )


@router.get("/vault-admin-access", response_model=list[CompanyVaultTransferTask])
def get_company_vault_transfer(user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    return CompanyVaultService(db).legacy_plan(user)


@router.put("/vault-admin-access", status_code=status.HTTP_204_NO_CONTENT)
def transfer_company_vault_access(
    payload: CompanyVaultTransferRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    CompanyVaultService(db).transfer_legacy_keys(user, payload)


@router.post("/credentials")
def change_my_credentials(
    payload: CredentialsChangeRequest,
    request: Request,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Sifre hash'i + vault profili tek transaction'da (ADR-009).

    Legacy migrasyonda `currentPassword` ham sifre, `newPassword` turetilmis
    authKey'dir; normal sifre degisikliginde ikisi de authKey'dir.
    """
    settings = get_settings()
    refresh_token = request.cookies.get(settings.REFRESH_TOKEN_COOKIE_NAME)
    change_credentials(
        db,
        user=user,
        current_password=payload.currentPassword,
        new_password=payload.newPassword,
        vault_profile=payload.vaultProfile.model_dump(),
        current_refresh_token_hash=hash_token(refresh_token) if refresh_token else None,
    )
    return {"ok": True}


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


@router.get("/export")
def export_my_data(
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Hesaba ait tum veriyi JSON olarak dondurur (GDPR m.20 tasinabilirlik).

    Kayit degerleri sifreli cikar: sunucu onlari zaten cozemez.
    """
    return StreamingResponse(
        AccountService(db).iter_export_data(user=user),
        media_type="application/json",
        headers={"Content-Disposition": "attachment; filename=keywise-account.json", "Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@router.delete("/account")
def delete_my_account(
    payload: AccountDeleteRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Hesabi kalici olarak siler (KVKK m.7 / GDPR m.17).

    Sifre dogrulamasi zorunlu: geri donusu olmayan bir islem, acik kalmis bir
    oturumla tek tikla yapilamamali.
    """
    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Şifre doğrulanamadı.",
        )
    return AccountService(db).delete_account(user=user)


@router.get("/quota")
def get_quota(
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Organizasyonun plan kullanimi.

    Arayuz sinira yaklasildiginda uyarabilsin diye kullanim ve limit birlikte
    doner. `limit` alani null ise o kaynak sinirsizdir.
    """
    return QuotaPolicy(db).snapshot(user.organization_id)


@router.post("/account-type/company")
def upgrade_to_company_account(
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Bireysel hesabı ekip hesabına yükseltir.

    Bireysel hesapta ekip ekranları gizlidir; kullanıcı ekip arkadaşı davet
    etmek istediğinde bu tek yönlü geçişi yapar. Geri alma yok: ekip kurulduktan
    sonra "bireysele dön" demek başkalarının erişimini sessizce kaldırırdı.
    """
    if user.account_type == AccountTypeEnum.company:
        return user_profile_response(user, db)

    user.account_type = AccountTypeEnum.company
    db.add(user)
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=None,
        action="account_upgraded_to_company",
        target_type="user",
        target_id=str(user.id),
        metadata={},
    )
    db.commit()
    db.refresh(user)
    return user_profile_response(user, db)


@router.patch("/password")
def change_password(
    payload: PasswordChangeRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    problem = password_strength_error(payload.newPassword)
    if problem:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New " + problem,
        )

    # zkn-v2 vault'u olan bir hesapta sifre = vault anahtari. Bu endpoint vault
    # profilini yeniden sarmaz; kullanilirsa yeni sifre eski sargiyi acamaz ve
    # vault kilitlenir. Boyle hesaplar /me/credentials kullanmali.
    existing_profile = get_user_vault_profile(db, str(user.id))
    if existing_profile and existing_profile["encryptedPrivateKey"].get("scheme") == "zkn-v2":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Bu hesapta sifre vault anahtarina baglidir; /me/credentials kullanin.",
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


def _session_to_out(session_row, current_token_hash=None) -> SessionOut:
    return SessionOut(
        id=str(session_row.id),
        isCurrent=bool(current_token_hash and session_row.token_hash == current_token_hash),
        sessionLabel=session_row.session_label or "Unknown device",
        userAgent=session_row.user_agent,
        ipAddress=session_row.ip_address,
        createdAt=session_row.created_at,
        lastUsedAt=session_row.last_used_at,
        expiresAt=session_row.expires_at,
    )


@router.get("/sessions", response_model=List[SessionOut])
def list_my_sessions(
    request: Request,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    rows = list_active_sessions_for_user(db, str(user.id))
    refresh_token = request.cookies.get(get_settings().REFRESH_TOKEN_COOKIE_NAME)
    current_token_hash = hash_token(refresh_token) if refresh_token else None
    return [_session_to_out(item, current_token_hash) for item in rows]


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
