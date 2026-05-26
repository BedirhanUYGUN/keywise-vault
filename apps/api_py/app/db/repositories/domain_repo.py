"""Ortak helpers + invite + service-token veri erisimi.

Geri kalan domain'ler (`secret_repo`, `project_repo`, `membership_repo`,
`vault_repo`, `audit_repo`, `users_repo`) ayri dosyalarda. Bu dosya, Faz 2.6'da
`invite_repo` + `service_token_repo` ayriliana kadar gecici evdir.
"""

from datetime import datetime, timedelta, timezone
from hashlib import sha256
import secrets
from typing import Dict, List, Optional, Union
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import (
    Environment,
    EnvironmentEnum,
    Project,
    ProjectInvite,
    ServiceToken,
)


def _to_uuid(value: str) -> UUID:
    return UUID(value)


INVITE_CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+"
INVITE_LENGTH = 12
GENERIC_SECRET_MASK = "********"


class LegacySecretMigrationRequired(Exception):
    """Raised when a legacy backend-encrypted secret reaches a plaintext path."""


def _generate_invite_code(length: int = INVITE_LENGTH) -> str:
    return "".join(secrets.choice(INVITE_CHARSET) for _ in range(length))


def _hash_invite_code(value: str) -> str:
    return sha256(value.encode("utf-8")).hexdigest()


def _hash_service_token(value: str) -> str:
    return sha256(value.encode("utf-8")).hexdigest()


def _normalize_env(env: Union[EnvironmentEnum, str]) -> EnvironmentEnum:
    if isinstance(env, EnvironmentEnum):
        return env
    return EnvironmentEnum(env)


def resolve_project_id(db: Session, project_slug: str) -> Optional[UUID]:
    try:
        project_uuid = _to_uuid(project_slug)
    except ValueError:
        project_uuid = None
    if project_uuid is not None:
        existing = db.scalar(select(Project.id).where(Project.id == project_uuid))
        if existing is not None:
            return existing
    return db.scalar(select(Project.id).where(Project.slug == project_slug))


def resolve_project_slug(db: Session, project_id: UUID) -> str:
    return db.scalar(select(Project.slug).where(Project.id == project_id)) or str(
        project_id
    )


def resolve_environment_id(
    db: Session, project_id: UUID, env: Union[EnvironmentEnum, str]
) -> Optional[UUID]:
    try:
        env_enum = _normalize_env(env)
    except ValueError:
        return None

    return db.scalar(
        select(Environment.id).where(
            Environment.project_id == project_id, Environment.name == env_enum
        )
    )


# ---------------------------------------------------------------------------
# Service token
# ---------------------------------------------------------------------------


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
    # Late import to avoid circular dependency with project_repo.
    from app.db.repositories.project_repo import can_manage_project

    return can_manage_project(db, user_id, project_id)


def _is_project_admin(db: Session, user_id: str, project_slug: str) -> bool:
    # Late import to avoid circular dependency with membership_repo.
    from app.db.repositories.membership_repo import is_project_admin

    return is_project_admin(db, user_id, project_slug)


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


# ---------------------------------------------------------------------------
# Organization invite management
# ---------------------------------------------------------------------------


def _project_invite_to_out(invite: ProjectInvite) -> Dict:
    return {
        "id": str(invite.id),
        "projectId": str(invite.project_id),
        "isActive": invite.is_active,
        "maxUses": invite.max_uses,
        "usedCount": invite.used_count,
        "expiresAt": invite.expires_at,
        "lastUsedAt": invite.last_used_at,
        "createdAt": invite.created_at,
        "codePreview": "hidden",
    }


def list_project_invites_for_admin(
    db: Session, user_id: str, project_slug: str
) -> Optional[List[Dict]]:
    if not _is_project_admin(db, user_id, project_slug):
        return None

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return []

    invites = (
        db.execute(
            select(ProjectInvite)
            .where(ProjectInvite.project_id == project_id)
            .order_by(ProjectInvite.created_at.desc())
            .limit(100)
        )
        .scalars()
        .all()
    )
    return [_project_invite_to_out(inv) for inv in invites]


def create_project_invite_for_admin(
    db: Session,
    *,
    user_id: str,
    project_slug: str,
    expires_in_hours: Optional[int] = 720,
    max_uses: Optional[int] = 0,
) -> Optional[Dict]:
    if not _is_project_admin(db, user_id, project_slug):
        return None

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return None

    expires_at = None
    if expires_in_hours and expires_in_hours > 0:
        expires_at = datetime.now(timezone.utc) + timedelta(hours=expires_in_hours)

    code = _generate_invite_code()
    code_hash = _hash_invite_code(code)
    while db.scalar(select(ProjectInvite.id).where(ProjectInvite.code_hash == code_hash)):
        code = _generate_invite_code()
        code_hash = _hash_invite_code(code)

    invite = ProjectInvite(
        project_id=project_id,
        code_hash=code_hash,
        created_by=_to_uuid(user_id),
        is_active=True,
        max_uses=max(max_uses or 0, 0),
        used_count=0,
        expires_at=expires_at,
    )
    db.add(invite)
    db.flush()
    db.refresh(invite)

    out = _project_invite_to_out(invite)
    out["code"] = code
    return out


def revoke_project_invite_for_admin(
    db: Session, user_id: str, project_slug: str, invite_id: str
) -> Optional[bool]:
    if not _is_project_admin(db, user_id, project_slug):
        return None

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return False

    invite = db.scalar(
        select(ProjectInvite).where(
            ProjectInvite.id == _to_uuid(invite_id),
            ProjectInvite.project_id == project_id,
        )
    )
    if not invite:
        return False

    invite.is_active = False
    db.add(invite)
    db.flush()
    return True


def rotate_project_invite_for_admin(
    db: Session,
    *,
    user_id: str,
    project_slug: str,
    expires_in_hours: Optional[int] = 720,
    max_uses: Optional[int] = 0,
) -> Optional[Dict]:
    if not _is_project_admin(db, user_id, project_slug):
        return None

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return None

    active_invites = (
        db.execute(
            select(ProjectInvite).where(
                ProjectInvite.project_id == project_id,
                ProjectInvite.is_active.is_(True),
            )
        )
        .scalars()
        .all()
    )
    for invite in active_invites:
        invite.is_active = False
        db.add(invite)
    db.flush()

    return create_project_invite_for_admin(
        db,
        user_id=user_id,
        project_slug=project_slug,
        expires_in_hours=expires_in_hours,
        max_uses=max_uses,
    )

