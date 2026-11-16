"""Project member ve environment access veri erisimi.

Sadece veri erisim katmanidir: `db.commit()` cagrisi yapilmaz; commit/rollback
hizmet veya route katmaninda (UnitOfWork siniri) yapilir.
"""

from typing import Dict, List, Literal, Optional, Union
from uuid import UUID

from sqlalchemy import and_, func, literal, or_, select
from sqlalchemy.orm import Session, aliased

from app.db.models import (
    AccountTypeEnum,
    Environment,
    EnvironmentAccess,
    EnvironmentEnum,
    Organization,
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
from app.db.repositories.organization_repo import company_admin_organization
from app.db.repositories.team_repo import team_permission, team_project_operation


def has_project_access(db: Session, user_id: str, project_slug: str) -> bool:
    return get_project_member_role(db, user_id, project_slug) is not None


def project_operation_permission(user_id, operation: Literal["edit", "trash"]):
    column = ProjectMember.can_edit_project if operation == "edit" else ProjectMember.can_trash_project
    direct = select(ProjectMember.id).where(
        ProjectMember.project_id == Project.id, ProjectMember.user_id == user_id, column.is_(True),
    ).correlate_except(ProjectMember).exists()
    return or_(direct, team_project_operation(user_id, Project.id, Project.organization_id, operation))


def get_project_member_role(
    db: Session, user_id: str, project_slug: str,
) -> Optional[RoleEnum]:
    user_uuid = _to_uuid(user_id)
    row = db.execute(
        select(
            Project.organization_id, ProjectMember.role,
            team_permission(user_uuid, Project.id, Project.organization_id),
            team_permission(user_uuid, Project.id, Project.organization_id, operation="edit"),
        )
        .outerjoin(ProjectMember, and_(
            ProjectMember.project_id == Project.id, ProjectMember.user_id == _to_uuid(user_id)
        ))
        .where(Project.slug == project_slug)
    ).one_or_none()
    if row is None:
        return None
    organization_id, role, team_read, team_edit = row
    admin_org = company_admin_organization(db, user_id)
    if admin_org is not None and admin_org == organization_id:
        return RoleEnum.admin
    if not db.scalar(select(User.id).where(
        User.id == _to_uuid(user_id), project_organization_scope(organization_id),
    )):
        return None
    if role in (RoleEnum.admin, RoleEnum.member):
        return role
    return RoleEnum.member if team_edit else RoleEnum.viewer if team_read else role


def project_organization_scope(organization_id):
    owner = aliased(User)
    company_project = (
        select(Organization.id)
        .join(owner, owner.id == Organization.owner_user_id)
        .where(Organization.id == organization_id, owner.account_type == AccountTypeEnum.company)
        .correlate_except(Organization, owner)
        .exists()
    )
    return or_(
        and_(User.account_type == AccountTypeEnum.company, User.organization_id == organization_id),
        and_(User.account_type != AccountTypeEnum.company, ~company_project),
    )


def has_company_admin_access(db: Session, user_id: str, project_slug: str) -> bool:
    organization_id = company_admin_organization(db, user_id)
    return organization_id is not None and bool(db.scalar(
        select(Project.id).where(Project.slug == project_slug, Project.organization_id == organization_id)
    ))


def _requires_read_grant(env: EnvironmentEnum) -> bool:
    return env == EnvironmentEnum.prod


def has_environment_read_access(
    db: Session,
    user_id: str,
    project_slug: str,
    env: Union[EnvironmentEnum, str],
) -> bool:
    return _has_environment_permission(db, user_id, project_slug, env, "read")


def has_environment_export_access(
    db: Session,
    user_id: str,
    project_slug: str,
    env: Union[EnvironmentEnum, str],
) -> bool:
    return _has_environment_permission(db, user_id, project_slug, env, "export")


def has_environment_edit_access(db, user_id, project_slug, env):
    return _has_environment_permission(db, user_id, project_slug, env, "edit")


def environment_permission(user_uuid, admin_org, operation="read"):
    """Predicate for queries containing Project and Environment, shared by lists and guards."""
    member = aliased(ProjectMember)
    access = aliased(EnvironmentAccess)
    has_grant = select(access.id).where(
        access.environment_id == Environment.id, access.user_id == user_uuid, access.can_read.is_(True),
    ).correlate_except(access)
    direct_access = or_(Environment.name != EnvironmentEnum.prod, has_grant.exists())
    membership = select(member.id).where(
        member.project_id == Project.id, member.user_id == user_uuid,
    ).correlate_except(member)
    if operation == "edit":
        membership = membership.where(member.role.in_((RoleEnum.admin, RoleEnum.member)))
    if operation == "export":
        direct_access = and_(direct_access, select(access.id).where(
            access.environment_id == Environment.id, access.user_id == user_uuid, access.can_export.is_(True),
        ).correlate_except(access).exists())
    eligible = select(User.id).where(
        User.id == user_uuid, project_organization_scope(Project.organization_id),
    ).correlate_except(User).exists()
    return or_(
        and_(Project.organization_id.is_not(None), Project.organization_id == admin_org),
        and_(eligible, or_(
            and_(membership.exists(), direct_access),
            team_permission(user_uuid, Project.id, Project.organization_id, Environment.name, operation=operation),
        )),
    )


def _has_environment_permission(db, user_id, project_slug, env, operation):
    try:
        env_enum = _normalize_env(env)
    except ValueError:
        return False
    return bool(db.scalar(
        select(literal(True)).select_from(Environment).join(Project, Project.id == Environment.project_id)
        .where(
            Project.slug == project_slug, Environment.name == env_enum,
            environment_permission(_to_uuid(user_id), company_admin_organization(db, user_id), operation),
        )
    ))


def list_project_member_environment_access(
    db: Session, project_ids: list[UUID]
) -> dict[tuple[UUID, UUID], list[dict]]:
    """Return effective read access and saved export grants for current members."""
    rows = db.execute(
        select(
            Environment.project_id,
            ProjectMember.user_id,
            Environment.name,
            EnvironmentAccess.can_read,
            EnvironmentAccess.can_export,
        )
        .select_from(Environment)
        .join(ProjectMember, ProjectMember.project_id == Environment.project_id)
        .outerjoin(
            EnvironmentAccess,
            and_(
                EnvironmentAccess.environment_id == Environment.id,
                EnvironmentAccess.user_id == ProjectMember.user_id,
            ),
        )
        .where(Environment.project_id.in_(project_ids))
    )
    access_by_member: dict[tuple[UUID, UUID], list[dict]] = {}
    for project_id, user_id, environment, can_read, can_export in rows:
        access_by_member.setdefault((project_id, user_id), []).append({
            "environment": environment,
            "canRead": not _requires_read_grant(environment) or bool(can_read),
            "canExport": bool(can_export),
        })
    return access_by_member


def get_assignments(db: Session, user_id: str) -> List[Dict]:
    user_uuid = _to_uuid(user_id)
    admin_org = company_admin_organization(db, user_id)
    company_projects = and_(Project.organization_id.is_not(None), Project.organization_id == admin_org)
    team_read = team_permission(user_uuid, Project.id, Project.organization_id)
    team_edit = team_permission(user_uuid, Project.id, Project.organization_id, operation="edit")
    rows = db.execute(
        select(
            Project.slug,
            func.coalesce(EnvironmentAccess.can_read, False).label("prod_access"),
            ProjectMember.role,
            Project.organization_id,
            team_edit,
            team_permission(user_uuid, Project.id, Project.organization_id, EnvironmentEnum.prod.value),
        )
        .outerjoin(ProjectMember, and_(
            ProjectMember.project_id == Project.id, ProjectMember.user_id == user_uuid
        ))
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
        .where(or_(
            and_(
                or_(ProjectMember.user_id == user_uuid, team_read),
                select(User.id).where(User.id == user_uuid, project_organization_scope(Project.organization_id)).exists(),
            ),
            company_projects,
        ))
    ).all()

    # `role` bu projedeki yetkidir; arayuz gating'i global rol yerine bunu
    # kullanir (global rol Faz 1'de yetki kaynagi olmaktan cikti).
    return [
        {
            "projectId": slug,
            "prodAccess": bool(prod_access or team_prod) or (admin_org is not None and admin_org == org_id),
            "role": (
                RoleEnum.admin.value if admin_org is not None and admin_org == org_id
                else (RoleEnum.member if team_edit and role != RoleEnum.admin else (role or RoleEnum.viewer)).value
            ),
        }
        for slug, prod_access, role, org_id, team_edit, team_prod in rows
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


def set_member_project_operations(db, project_id, organization_id, user_id, *, can_edit, can_trash):
    member = db.scalar(select(ProjectMember).join(User, User.id == ProjectMember.user_id).where(
        ProjectMember.project_id == project_id, ProjectMember.user_id == user_id,
        User.organization_id == organization_id, User.account_type == AccountTypeEnum.company,
    ))
    if member is None:
        return False
    member.can_edit_project = can_edit
    member.can_trash_project = can_trash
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
