from datetime import datetime, timezone
from typing import Dict, List, Optional, Union, cast

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.security import get_password_hash
from app.db.models import Organization, RefreshToken, User
from app.db.models.enums import AccountTypeEnum


def get_user_by_email(db: Session, email: str) -> Optional[User]:
    return db.scalar(select(User).where(User.email == email))


def get_user_by_id(db: Session, user_id: str) -> Optional[User]:
    return db.get(User, user_id)


def create_refresh_token(
    db: Session,
    user_id: str,
    token_hash: str,
    expires_at: datetime,
    *,
    family_id: Optional[str] = None,
    session_label: Optional[str] = None,
    user_agent: Optional[str] = None,
    ip_address: Optional[str] = None,
    last_used_at: Optional[datetime] = None,
) -> RefreshToken:
    token = RefreshToken(
        user_id=user_id,
        token_hash=token_hash,
        family_id=family_id,
        session_label=session_label,
        user_agent=user_agent,
        ip_address=ip_address,
        expires_at=expires_at,
        last_used_at=last_used_at,
    )
    db.add(token)
    db.flush()
    return token


def get_refresh_token_by_hash(db: Session, token_hash: str) -> Optional[RefreshToken]:
    return db.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))


def get_valid_refresh_token(db: Session, token_hash: str) -> Optional[RefreshToken]:
    token = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))
    if not token:
        return None
    if token.revoked_at is not None:
        return None
    expires = token.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires <= datetime.now(timezone.utc):
        return None
    return token


def revoke_refresh_token(db: Session, token: RefreshToken) -> bool:
    """Atomically mark a refresh token as revoked.

    Returns True if this call performed the revocation, False if the row was
    already revoked (lost the race). The atomic guard `revoked_at IS NULL`
    closes the TOCTOU window between `get_valid_refresh_token` and the write,
    so two parallel refresh attempts that read the same row cannot both
    succeed — only one observes `True` and proceeds with token rotation; the
    other observes `False` and must reject the request.
    """
    now = datetime.now(timezone.utc)
    result = db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.id == token.id,
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    if result.rowcount == 1:
        token.revoked_at = now
        return True
    db.refresh(token)
    return False


def revoke_refresh_token_family(db: Session, user_id: str, family_id: str) -> int:
    result = db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.user_id == user_id,
            RefreshToken.family_id == family_id,
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=datetime.now(timezone.utc))
    )
    return result.rowcount


def list_active_sessions_for_user(db: Session, user_id: str) -> List[RefreshToken]:
    now = datetime.now(timezone.utc)
    rows = (
        db.execute(
            select(RefreshToken)
            .where(
                RefreshToken.user_id == user_id,
                RefreshToken.revoked_at.is_(None),
                RefreshToken.expires_at > now,
            )
            .order_by(RefreshToken.created_at.desc())
        )
        .scalars()
        .all()
    )
    return list(rows)


def get_active_session_by_id(
    db: Session, user_id: str, session_id: str
) -> Optional[RefreshToken]:
    return db.scalar(
        select(RefreshToken).where(
            RefreshToken.id == session_id,
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
        )
    )


def revoke_other_refresh_tokens(db: Session, user_id: str, keep_token_hash: str) -> int:
    result = db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.token_hash != keep_token_hash,
        )
        .values(revoked_at=datetime.now(timezone.utc))
    )
    return result.rowcount


def revoke_all_refresh_tokens_for_user(db: Session, user_id: str) -> int:
    result = db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=datetime.now(timezone.utc))
    )
    return result.rowcount


def delete_expired_or_revoked_refresh_tokens(db: Session) -> int:
    now = datetime.now(timezone.utc)
    result = db.execute(
        RefreshToken.__table__.delete().where(
            (RefreshToken.expires_at < now) | (RefreshToken.revoked_at.is_not(None))
        )
    )
    return result.rowcount


# ---------------------------------------------------------------------------
# User CRUD
# ---------------------------------------------------------------------------


def _user_to_dict(user: User, owner_id=None) -> Dict:
    return {
        "id": str(user.id),
        "email": user.email,
        "displayName": user.display_name,
        "isActive": user.is_active,
        "createdAt": user.created_at,
        "companyRole": (
            ("admin" if user.company_admin or user.id == owner_id else "member")
            if user.account_type == AccountTypeEnum.company else None
        ),
    }


def list_users(db: Session, *, organization_id) -> List[Dict]:
    """Yalnizca verilen organizasyonun kullanicilari.

    `organization_id` zorunludur: filtresiz cagri capraz kiraci sizintisiydi
    (bir kiracinin uyesi tum sistemin e-postalarini goruyordu). Org'u olmayan
    bir kullanici icin bos liste doner; asla "hepsi" anlamina gelmez.
    """
    if organization_id is None:
        return []
    rows = (
        db.execute(
            select(User, Organization.owner_user_id)
            .join(Organization, User.organization_id == Organization.id)
            .where(User.organization_id == organization_id)
            .order_by(User.display_name.asc())
        )
        .all()
    )
    return [_user_to_dict(u, owner_id) for u, owner_id in rows]


def create_user(
    db: Session,
    *,
    email: str,
    display_name: str,
    password: str,
    organization_id=None,
) -> Dict:
    existing = get_user_by_email(db, email)
    if existing:
        raise ValueError("Bu e-posta adresi zaten kullanilmaktadir")

    # Admin'in Kullanicilar sayfasindan actigi hesaplar ekip uyesidir;
    # bireysel degil company olarak isaretlenir.
    user = User(
        email=email,
        display_name=display_name,
        account_type=AccountTypeEnum.company,
        organization_id=organization_id,
        password_hash=get_password_hash(password),
        is_active=True,
    )
    db.add(user)
    db.flush()
    return _user_to_dict(user)


def update_user(
    db: Session,
    user_id: str,
    *,
    display_name: Optional[str] = None,
    is_active: Optional[bool] = None,
    password: Optional[str] = None,
    company_admin: bool | None = None,
    owner_id=None,
) -> Optional[Dict]:
    user = db.scalar(select(User).where(User.id == user_id).with_for_update().execution_options(populate_existing=True))
    if not user:
        return None

    if display_name is not None:
        user.display_name = display_name
    if company_admin is not None:
        user.company_admin = company_admin
    if is_active is not None:
        if not is_active:
            user.suspended_at = datetime.now(timezone.utc)
            user.auth_epoch += 1
            revoke_all_refresh_tokens_for_user(db, str(user.id))
        else:
            user.suspended_at = None
        user.is_active = is_active
    if password is not None:
        user.password_hash = get_password_hash(password)
        user.auth_epoch += 1
        revoke_all_refresh_tokens_for_user(db, str(user.id))

    db.add(user)
    db.flush()
    return _user_to_dict(user, owner_id)
