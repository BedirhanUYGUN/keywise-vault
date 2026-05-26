from datetime import datetime, timedelta, timezone
from hashlib import sha256
import secrets
from typing import Dict, List, Optional, Union
from uuid import UUID

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import (
    Environment,
    EnvironmentAccess,
    EnvironmentEnum,
    Project,
    ProjectInvite,
    ProjectMember,
    ProjectTag,
    RoleEnum,
    ServiceToken,
    User,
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

    return [{"projectId": slug, "prodAccess": bool(prod_access)} for slug, prod_access in rows]


def list_project_ids_for_user(db: Session, user_id: str) -> List:
    """Return UUIDs of every project the user is a member of."""
    user_uuid = _to_uuid(user_id)
    rows = db.execute(
        select(ProjectMember.project_id).where(ProjectMember.user_id == user_uuid)
    ).all()
    return [row[0] for row in rows]


def list_projects_for_user(db: Session, user_id: str) -> List[Dict]:
    user_uuid = _to_uuid(user_id)

    projects = (
        db.execute(
            select(Project)
            .join(ProjectMember, ProjectMember.project_id == Project.id)
            .where(ProjectMember.user_id == user_uuid)
            .order_by(Project.name.asc())
        )
        .scalars()
        .all()
    )

    if not projects:
        return []

    project_ids = [p.id for p in projects]

    all_tags = db.execute(
        select(ProjectTag.project_id, ProjectTag.tag).where(
            ProjectTag.project_id.in_(project_ids)
        )
    ).all()
    tags_map: Dict = {}
    for pid, t in all_tags:
        tags_map.setdefault(pid, []).append(t)

    accessible_prod_env_ids = set(
        db.execute(
            select(EnvironmentAccess.environment_id).where(
                EnvironmentAccess.user_id == user_uuid,
                EnvironmentAccess.can_read.is_(True),
            )
        ).scalars()
    )

    from app.db.models import Secret  # local import to keep secret schema concern out of header

    count_rows = db.execute(
        select(
            Secret.project_id,
            Environment.name.label("env_name"),
            Secret.environment_id,
            func.count(Secret.id).label("cnt"),
        )
        .join(Environment, Environment.id == Secret.environment_id)
        .where(Secret.project_id.in_(project_ids))
        .group_by(Secret.project_id, Environment.name, Secret.environment_id)
    ).all()

    key_count_map: Dict = {}
    for pid, env_name, env_id, cnt in count_rows:
        if env_name == EnvironmentEnum.prod and env_id not in accessible_prod_env_ids:
            continue
        key_count_map[pid] = key_count_map.get(pid, 0) + cnt

    prod_env_map = dict(
        db.execute(
            select(Environment.project_id, Environment.id).where(
                Environment.project_id.in_(project_ids),
                Environment.name == EnvironmentEnum.prod,
            )
        ).all()
    )

    output: List[Dict] = []
    for project in projects:
        prod_env_id = prod_env_map.get(project.id)
        prod_access = prod_env_id is not None and prod_env_id in accessible_prod_env_ids

        output.append(
            {
                "id": project.slug,
                "name": project.name,
                "tags": tags_map.get(project.id, []),
                "keyCount": key_count_map.get(project.id, 0),
                "prodAccess": prod_access,
            }
        )

    return output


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


def list_service_tokens_for_admin(
    db: Session, user_id: str, project_id: str
) -> Optional[List[Dict]]:
    if not can_manage_project(db, user_id, project_id):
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
    if not can_manage_project(db, user_id, project_id):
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
    db.commit()
    db.refresh(token)

    output = _service_token_to_out(token)
    output["token"] = raw_token
    return output


def revoke_service_token_for_admin(
    db: Session, *, user_id: str, project_id: str, token_id: str
) -> Optional[bool]:
    if not can_manage_project(db, user_id, project_id):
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
    db.commit()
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
# Project CRUD (admin only)
# ---------------------------------------------------------------------------


def _project_detail(db: Session, project: Project) -> Dict:
    tags = [
        item.tag
        for item in db.execute(
            select(ProjectTag).where(ProjectTag.project_id == project.id)
        ).scalars()
    ]
    members_rows = db.execute(
        select(ProjectMember, User)
        .join(User, User.id == ProjectMember.user_id)
        .where(ProjectMember.project_id == project.id)
    ).all()
    members = [
        {
            "userId": str(pm.user_id),
            "email": u.email,
            "displayName": u.display_name,
            "role": pm.role,
        }
        for pm, u in members_rows
    ]
    return {
        "id": str(project.id),
        "slug": project.slug,
        "name": project.name,
        "description": project.description or "",
        "tags": tags,
        "members": members,
    }


def _batch_project_details(db: Session, projects: List[Project]) -> List[Dict]:
    if not projects:
        return []

    project_ids = [p.id for p in projects]

    all_tags = db.execute(
        select(ProjectTag.project_id, ProjectTag.tag).where(
            ProjectTag.project_id.in_(project_ids)
        )
    ).all()
    tags_map: Dict = {}
    for pid, t in all_tags:
        tags_map.setdefault(pid, []).append(t)

    all_members = db.execute(
        select(ProjectMember, User)
        .join(User, User.id == ProjectMember.user_id)
        .where(ProjectMember.project_id.in_(project_ids))
    ).all()
    members_map: Dict = {}
    for pm, u in all_members:
        members_map.setdefault(pm.project_id, []).append(
            {
                "userId": str(pm.user_id),
                "email": u.email,
                "displayName": u.display_name,
                "role": pm.role,
            }
        )

    return [
        {
            "id": str(p.id),
            "slug": p.slug,
            "name": p.name,
            "description": p.description or "",
            "tags": tags_map.get(p.id, []),
            "members": members_map.get(p.id, []),
        }
        for p in projects
    ]


def list_all_projects(db: Session) -> List[Dict]:
    projects = db.execute(select(Project).order_by(Project.name.asc())).scalars().all()
    return _batch_project_details(db, projects)


def list_managed_projects_for_user(db: Session, user_id: str) -> List[Dict]:
    projects = (
        db.execute(
            select(Project)
            .join(ProjectMember, ProjectMember.project_id == Project.id)
            .where(
                ProjectMember.user_id == _to_uuid(user_id),
                ProjectMember.role == RoleEnum.admin,
            )
            .order_by(Project.name.asc())
        )
        .scalars()
        .all()
    )
    return _batch_project_details(db, projects)


def can_manage_project(db: Session, user_id: str, project_id: str) -> bool:
    try:
        project_uuid = _to_uuid(project_id)
    except ValueError:
        return False

    user_role = db.scalar(select(User.role).where(User.id == _to_uuid(user_id)))
    if user_role == RoleEnum.admin:
        return True

    role = db.scalar(
        select(ProjectMember.role).where(
            ProjectMember.project_id == project_uuid,
            ProjectMember.user_id == _to_uuid(user_id),
        )
    )
    return role == RoleEnum.admin


def create_project(
    db: Session,
    *,
    slug: str,
    name: str,
    description: str,
    tags: List[str],
    created_by: str,
) -> Dict:
    existing = db.scalar(select(Project).where(Project.slug == slug))
    if existing:
        raise ValueError("Bu slug zaten kullanilmaktadir")

    creator_uuid = _to_uuid(created_by)

    project = Project(
        slug=slug,
        name=name,
        description=description,
        created_by=creator_uuid,
    )
    db.add(project)
    db.flush()

    created_envs: List[Environment] = []
    for env_name in EnvironmentEnum:
        env = Environment(
            project_id=project.id,
            name=env_name,
            restricted=(env_name == EnvironmentEnum.prod),
        )
        db.add(env)
        created_envs.append(env)

    db.flush()

    db.add(
        ProjectMember(
            project_id=project.id,
            user_id=creator_uuid,
            role=RoleEnum.admin,
        )
    )

    for env in created_envs:
        db.add(
            EnvironmentAccess(
                environment_id=env.id,
                user_id=creator_uuid,
                can_read=True,
                can_export=True,
            )
        )

    for tag in tags:
        db.add(ProjectTag(project_id=project.id, tag=tag))

    db.commit()
    db.refresh(project)
    return _project_detail(db, project)


def update_project(
    db: Session,
    project_id: str,
    *,
    name: Optional[str] = None,
    description: Optional[str] = None,
    tags: Optional[List[str]] = None,
) -> Optional[Dict]:
    project = db.get(Project, _to_uuid(project_id))
    if not project:
        return None

    if name is not None:
        project.name = name
    if description is not None:
        project.description = description

    if tags is not None:
        db.query(ProjectTag).filter(ProjectTag.project_id == project.id).delete()
        for tag in tags:
            db.add(ProjectTag(project_id=project.id, tag=tag))

    db.add(project)
    db.commit()
    db.refresh(project)
    return _project_detail(db, project)


def delete_project(db: Session, project_id: str) -> bool:
    project = db.get(Project, _to_uuid(project_id))
    if not project:
        return False
    db.delete(project)
    db.commit()
    return True


# ---------------------------------------------------------------------------
# Project member management
# ---------------------------------------------------------------------------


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

    db.commit()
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
    db.commit()
    return True


# ---------------------------------------------------------------------------
# Environment access management
# ---------------------------------------------------------------------------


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
    db.commit()
    return True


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


def list_managed_organizations_for_user(db: Session, user_id: str) -> List[Dict]:
    member_count_subq = (
        select(
            ProjectMember.project_id,
            func.count(ProjectMember.id).label("member_count"),
        )
        .group_by(ProjectMember.project_id)
        .subquery()
    )

    rows = db.execute(
        select(
            Project.slug,
            Project.name,
            func.coalesce(member_count_subq.c.member_count, 0).label("member_count"),
        )
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .outerjoin(member_count_subq, member_count_subq.c.project_id == Project.id)
        .where(
            ProjectMember.user_id == _to_uuid(user_id),
            ProjectMember.role == RoleEnum.admin,
        )
        .order_by(Project.name.asc())
    ).all()

    return [
        {
            "projectId": slug,
            "projectName": name,
            "memberCount": int(member_count),
        }
        for slug, name, member_count in rows
    ]


def list_project_invites_for_admin(
    db: Session, user_id: str, project_slug: str
) -> Optional[List[Dict]]:
    if not is_project_admin(db, user_id, project_slug):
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
    if not is_project_admin(db, user_id, project_slug):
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
    db.commit()
    db.refresh(invite)

    out = _project_invite_to_out(invite)
    out["code"] = code
    return out


def revoke_project_invite_for_admin(
    db: Session, user_id: str, project_slug: str, invite_id: str
) -> Optional[bool]:
    if not is_project_admin(db, user_id, project_slug):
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
    db.commit()
    return True


def rotate_project_invite_for_admin(
    db: Session,
    *,
    user_id: str,
    project_slug: str,
    expires_in_hours: Optional[int] = 720,
    max_uses: Optional[int] = 0,
) -> Optional[Dict]:
    if not is_project_admin(db, user_id, project_slug):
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
    db.commit()

    return create_project_invite_for_admin(
        db,
        user_id=user_id,
        project_slug=project_slug,
        expires_in_hours=expires_in_hours,
        max_uses=max_uses,
    )
