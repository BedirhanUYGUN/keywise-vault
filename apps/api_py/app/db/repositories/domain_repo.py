"""Repository ortak helper'lari.

Cogu domain kendi modulune cikartildi (`secret_repo`, `project_repo`,
`membership_repo`, `invite_repo`, `service_token_repo`, `vault_repo`,
`audit_repo`, `users_repo`). Bu dosya yalnizca cross-domain helper'lar
icin saklanir.
"""

from typing import Optional, Union
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Environment, EnvironmentEnum, Project


def _to_uuid(value: str) -> UUID:
    return UUID(value)


GENERIC_SECRET_MASK = "********"


class LegacySecretMigrationRequired(Exception):
    """Raised when a legacy backend-encrypted secret reaches a plaintext path."""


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
