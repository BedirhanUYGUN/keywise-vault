"""Service token veri erisimi.

Bu modulde `validate_service_token_for_project` last-used metadata icin
tek bir `db.commit()` cagrisi yapar; bu, calistirildigi route'lar her
zaman HTTPException ile dondugu icin gerekli bir intentional exception'dir
ve UoW kuralinin tek istisnasidir.
"""

from datetime import datetime, timedelta, timezone
from hashlib import sha256
import secrets
from typing import Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import (
    EnvironmentEnum,
    Project,
    ServiceToken,
)
from app.db.repositories.domain_repo import (
    LegacySecretMigrationRequired,
    _to_uuid,
    resolve_environment_id,
    resolve_project_id,
)


def _hash_service_token(value: str) -> str:
    return sha256(value.encode("utf-8")).hexdigest()


def _service_token_to_out(token: ServiceToken) -> Dict:
    return {
        "id": str(token.id),
        "name": token.name,
        "createdAt": token.created_at,
        "lastUsedAt": token.last_used_at,
        "revokedAt": token.revoked_at,
        "tokenPreview": f"srv_{str(token.id)[:8]}...",
    }


def _can_manage_project(db: Session, user_id: str, project_id: str) -> bool:
    # Late import: project_repo depends on domain_repo which (used to)
    # define helpers used here; the late import keeps both modules importable.
    from app.db.repositories.project_repo import can_manage_project

    return can_manage_project(db, user_id, project_id)


def list_service_tokens_for_admin(
    db: Session, user_id: str, project_id: str
) -> Optional[List[Dict]]:
    if not _can_manage_project(db, user_id, project_id):
        return None

    rows = (
        db.execute(
            select(ServiceToken)
            .where(ServiceToken.project_id == _to_uuid(project_id))
            .order_by(ServiceToken.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [_service_token_to_out(item) for item in rows]


def create_service_token_for_admin(
    db: Session, *, user_id: str, project_id: str, name: str
) -> Optional[Dict]:
    if not _can_manage_project(db, user_id, project_id):
        return None

    raw_token = f"srv_{secrets.token_urlsafe(32)}"
    token = ServiceToken(
        project_id=_to_uuid(project_id),
        name=name.strip(),
        token_hash=_hash_service_token(raw_token),
        created_by=_to_uuid(user_id),
        expires_at=datetime.now(timezone.utc)
        + timedelta(days=get_settings().SERVICE_TOKEN_EXPIRE_DAYS),
    )
    db.add(token)
    db.flush()
    db.refresh(token)

    output = _service_token_to_out(token)
    output["token"] = raw_token
    return output


def revoke_service_token_for_admin(
    db: Session, *, user_id: str, project_id: str, token_id: str
) -> Optional[bool]:
    if not _can_manage_project(db, user_id, project_id):
        return None

    token = db.scalar(
        select(ServiceToken).where(
            ServiceToken.id == _to_uuid(token_id),
            ServiceToken.project_id == _to_uuid(project_id),
        )
    )
    if not token:
        return False

    token.revoked_at = datetime.now(timezone.utc)
    db.add(token)
    db.flush()
    return True


def validate_service_token_for_project(
    db: Session, *, service_token: str, project_slug: str
) -> bool:
    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return False

    token = db.scalar(
        select(ServiceToken).where(
            ServiceToken.project_id == project_id,
            ServiceToken.token_hash == _hash_service_token(service_token),
            ServiceToken.revoked_at.is_(None),
        )
    )
    if not token:
        return False

    if token.expires_at is not None:
        expires = token.expires_at
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        if expires <= datetime.now(timezone.utc):
            return False

    now = datetime.now(timezone.utc)
    last_used = token.last_used_at
    if last_used is not None and last_used.tzinfo is None:
        last_used = last_used.replace(tzinfo=timezone.utc)
    if last_used is None or (now - last_used) >= timedelta(seconds=60):
        token.last_used_at = now
        db.add(token)
        # Intentional commit: the caller route always raises an HTTPException
        # after validation, so the session would otherwise roll back this
        # best-effort tracking update. See module docstring.
        db.commit()
    return True


def export_secrets_with_service_token(
    db: Session,
    *,
    service_token: str,
    project_slug: str,
    environment: EnvironmentEnum,
    tag: Optional[str] = None,
) -> Optional[List[Dict]]:
    token_row = db.scalar(
        select(ServiceToken)
        .join(Project, Project.id == ServiceToken.project_id)
        .where(
            ServiceToken.token_hash == _hash_service_token(service_token),
            Project.slug == project_slug,
            ServiceToken.revoked_at.is_(None),
        )
    )
    if not token_row:
        return None

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return None
    env_id = resolve_environment_id(db, project_id, environment)
    if not env_id:
        return None

    _ = tag
    raise LegacySecretMigrationRequired(
        "Plaintext service export must be replaced with a client-side encrypted flow"
    )
