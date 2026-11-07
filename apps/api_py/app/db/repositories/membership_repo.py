"""Project member ve environment access veri erisimi.

Sadece veri erisim katmanidir: `db.commit()` cagrisi yapilmaz; commit/rollback
hizmet veya route katmaninda (UnitOfWork siniri) yapilir.
"""

from typing import Dict, List, Optional, Union

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.db.models import (
    Environment,
    EnvironmentAccess,
    EnvironmentEnum,
    Project,
    ProjectMember,
    RoleEnum,
    User,
)
from app.db.repositories.domain_repo import (
    _normalize_env,
    _to_uuid,
    resolve_environment_id,
)


def has_project_access(db: Session, user_id: str, project_slug: str) -> bool:
    result = db.scalar(
        select(func.count(ProjectMember.id))
        .join(Project, Project.id == ProjectMember.project_id)
        .where(ProjectMember.user_id == _to_uuid(user_id), Project.slug == project_slug)
    )
    return int(result or 0) > 0


def get_project_member_role(
    db: Session, user_id: str, project_slug: str
) -> Optional[RoleEnum]:
    return db.scalar(
        select(ProjectMember.role)
        .join(Project, Project.id == ProjectMember.project_id)
        .where(ProjectMember.user_id == _to_uuid(user_id), Project.slug == project_slug)
    )


def is_project_admin(db: Session, user_id: str, project_slug: str) -> bool:
    # Global admin kestirmesi kaldirildi (can_manage_project ile ayni gerekce):
    # bir kiracinin admin'ini digerinin projesine yonetici yapiyordu.
    role = get_project_member_role(db, user_id, project_slug)
    return role == RoleEnum.admin


def has_environment_read_access(
    db: Session,
    user_id: str,
    project_slug: str,
    env: Union[EnvironmentEnum, str],
) -> bool:
    try:
        env_enum = _normalize_env(env)
    except ValueError:
        return False

    if env_enum != EnvironmentEnum.prod:
        return has_project_access(db, user_id, project_slug)

    result = db.scalar(
        select(EnvironmentAccess.can_read)
        .join(Environment, Environment.id == EnvironmentAccess.environment_id)
        .join(Project, Project.id == Environment.project_id)
        .where(
            Project.slug == project_slug,
            Environment.name == env_enum,
            EnvironmentAccess.user_id == _to_uuid(user_id),
        )
    )
    return bool(result)


def has_environment_export_access(
    db: Session,
    user_id: str,
    project_slug: str,
    env: Union[EnvironmentEnum, str],
) -> bool:
    try:
        env_enum = _normalize_env(env)
    except ValueError:
        return False

    result = db.scalar(
        select(EnvironmentAccess.can_export)
        .join(Environment, Environment.id == EnvironmentAccess.environment_id)
        .join(Project, Project.id == Environment.project_id)
        .where(
            Project.slug == project_slug,
            Environment.name == env_enum,
            EnvironmentAccess.user_id == _to_uuid(user_id),
        )
    )
    return bool(result)


def get_assignments(db: Session, user_id: str) -> List[Dict]:
    user_uuid = _to_uuid(user_id)
    rows = db.execute(
        select(
            Project.slug,
            func.coalesce(EnvironmentAccess.can_read, False).label("prod_access"),
            ProjectMember.role,
        )
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .outerjoin(
            Environment,
            and_(
                Environment.project_id == Project.id,
                Environment.name == EnvironmentEnum.prod,
            ),
        )
        .outerjoin(
            EnvironmentAccess,
            and_(
                EnvironmentAccess.environment_id == Environment.id,
                EnvironmentAccess.user_id == user_uuid,
            ),
        )
        .where(ProjectMember.user_id == user_uuid)
    ).all()

    # `role` bu projedeki yetkidir; arayuz gating'i global rol yerine bunu
    # kullanir (global rol Faz 1'de yetki kaynagi olmaktan cikti).
    return [
        {"projectId": slug, "prodAccess": bool(prod_access), "role": role.value}
        for slug, prod_access, role in rows
    ]


def add_member_to_project(
    db: Session, project_id: str, user_id: str, role: Union[str, RoleEnum]
) -> Optional[Dict]:
    project = db.get(Project, _to_uuid(project_id))
    if not project:
        return None

    user = db.get(User, _to_uuid(user_id))
    if not user:
        return None

    role_enum: RoleEnum = RoleEnum(role)

    existing = db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project.id,
            ProjectMember.user_id == _to_uuid(user_id),
        )
    )
    if existing:
        existing.role = role_enum
        db.add(existing)
    else:
        db.add(
            ProjectMember(
                project_id=project.id,
                user_id=_to_uuid(user_id),
                role=role_enum,
            )
        )

    user_uuid = _to_uuid(user_id)
    non_restricted_env_ids = (
        db.execute(
            select(Environment.id).where(
                Environment.project_id == project.id,
                Environment.restricted.is_(False),
            )
        )
        .scalars()
        .all()
    )
    existing_access_env_ids = set(
        db.execute(
            select(EnvironmentAccess.environment_id).where(
                EnvironmentAccess.user_id == user_uuid,
                EnvironmentAccess.environment_id.in_(non_restricted_env_ids),
            )
        ).scalars()
    ) if non_restricted_env_ids else set()

    for env_id in non_restricted_env_ids:
        if env_id not in existing_access_env_ids:
            db.add(
                EnvironmentAccess(
                    environment_id=env_id,
                    user_id=user_uuid,
                    can_read=True,
                    can_export=False,
                )
            )

    db.flush()
    return {
        "userId": str(user.id),
        "email": user.email,
        "displayName": user.display_name,
        "role": role_enum,
    }


def remove_member_from_project(db: Session, project_id: str, user_id: str) -> bool:
    project_uuid = _to_uuid(project_id)
    user_uuid = _to_uuid(user_id)

    member = db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project_uuid,
            ProjectMember.user_id == user_uuid,
        )
    )
    if not member:
        return False

    env_ids_subq = select(Environment.id).where(
        Environment.project_id == project_uuid
    )
    db.execute(
        EnvironmentAccess.__table__.delete().where(
            EnvironmentAccess.environment_id.in_(env_ids_subq),
            EnvironmentAccess.user_id == user_uuid,
        )
    )

    db.delete(member)
    db.flush()
    return True


def set_environment_access(
    db: Session,
    project_id: str,
    user_id: str,
    env: EnvironmentEnum,
    can_read: bool,
    can_export: bool,
) -> bool:
    project_uuid = _to_uuid(project_id)
    env_id = resolve_environment_id(db, project_uuid, env)
    if not env_id:
        return False

    existing = db.scalar(
        select(EnvironmentAccess).where(
            EnvironmentAccess.environment_id == env_id,
            EnvironmentAccess.user_id == _to_uuid(user_id),
        )
    )
    if existing:
        existing.can_read = can_read
        existing.can_export = can_export
        db.add(existing)
    else:
        db.add(
            EnvironmentAccess(
                environment_id=env_id,
                user_id=_to_uuid(user_id),
                can_read=can_read,
                can_export=can_export,
            )
        )
    db.flush()
    return True
