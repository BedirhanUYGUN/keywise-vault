"""Project-domain veri erisimi.

Sadece veri erisim katmanidir: `db.commit()` cagrisi yapilmaz; commit/rollback
hizmet veya route katmaninda (UnitOfWork siniri) yapilir. Repository
fonksiyonlari `db.flush()` ile veri tabanina yazimi tetikler ama transaction'i
kapatmaz.
"""

from typing import Dict, List, Optional

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.db.models import (
    AccountTypeEnum,
    Environment,
    EnvironmentAccess,
    EnvironmentEnum,
    Project,
    ProjectMember,
    ProjectTag,
    ProjectVaultKey,
    RoleEnum,
    Secret,
    User,
)
from app.db.repositories.domain_repo import _to_uuid
from app.db.repositories.membership_repo import (
    environment_permission, list_project_member_environment_access, project_operation_permission, project_organization_scope,
)
from app.db.repositories.organization_repo import company_admin_organization
from app.db.repositories.team_repo import team_permission, team_project_operation


def list_project_ids_for_user(db: Session, user_id: str) -> List:
    """Return active project UUIDs visible to the user."""
    user_uuid = _to_uuid(user_id)
    return list(db.scalars(_visible_projects(db, user_uuid, select(Project.id))))


def _visible_projects(db, user_uuid, statement, *, managed=False, include_project_operations=False):
    admin_org = company_admin_organization(db, user_uuid)
    assigned = ProjectMember.user_id.is_not(None)
    eligibility = select(User.id).where(User.id == user_uuid, project_organization_scope(Project.organization_id))
    if managed:
        assigned = ProjectMember.role == RoleEnum.admin
        eligibility = eligibility.where(User.account_type != AccountTypeEnum.company)
    else:
        assigned = or_(assigned, team_permission(user_uuid, Project.id, Project.organization_id))
        if include_project_operations:
            assigned = or_(assigned, team_project_operation(user_uuid, Project.id, Project.organization_id))
    return statement.outerjoin(
        ProjectMember, and_(ProjectMember.project_id == Project.id, ProjectMember.user_id == user_uuid)
    ).where(or_(
        and_(assigned, eligibility.exists()),
        and_(Project.organization_id.is_not(None), Project.organization_id == admin_org),
    ))


def list_projects_for_user(db: Session, user_id: str) -> List[Dict]:
    user_uuid = _to_uuid(user_id)
    admin_org = company_admin_organization(db, user_uuid)
    account_type = db.scalar(select(User.account_type).where(User.id == user_uuid))

    projects = (
        db.execute(
            _visible_projects(db, user_uuid, select(Project), include_project_operations=account_type == AccountTypeEnum.company)
            .order_by(Project.name.asc())
        )
        .scalars()
        .all()
    )

    if not projects:
        return []

    project_ids = [p.id for p in projects]
    company_projects = {p.id for p in projects if admin_org is not None and p.organization_id == admin_org}

    all_tags = db.execute(
        select(ProjectTag.project_id, ProjectTag.tag).where(ProjectTag.project_id.in_(project_ids))
    ).all()
    tags_map: Dict = {}
    for pid, t in all_tags:
        tags_map.setdefault(pid, []).append(t)

    access = {}
    flags = db.execute(
        select(
            Environment.project_id, Environment.name,
            environment_permission(user_uuid, admin_org),
            environment_permission(user_uuid, admin_org, "edit"),
            environment_permission(user_uuid, admin_org, "export"),
        ).join(Project, Project.id == Environment.project_id)
        .where(Environment.project_id.in_(project_ids))
    )
    for pid, env, can_read, can_edit, can_export in flags:
        access.setdefault(pid, {})[env] = (can_read, can_edit, can_export)

    count_rows = db.execute(
        select(
            Secret.project_id,
            Environment.name.label("env_name"),
            Secret.environment_id,
            func.count(Secret.id).label("cnt"),
            func.max(Secret.updated_at).label("last_updated"),
        )
        .join(Environment, Environment.id == Secret.environment_id)
        .where(Secret.project_id.in_(project_ids))
        .group_by(Secret.project_id, Environment.name, Secret.environment_id)
    ).all()

    key_count_map: Dict = {}
    environment_counts: Dict = {}
    latest_record_update: Dict = {}
    for pid, env_name, env_id, cnt, last_updated in count_rows:
        if not access.get(pid, {}).get(env_name, (False,))[0]:
            continue
        key_count_map[pid] = key_count_map.get(pid, 0) + cnt
        environment_counts.setdefault(pid, {})[env_name.value] = cnt
        if last_updated is not None:
            previous = latest_record_update.get(pid)
            if previous is None or last_updated > previous:
                latest_record_update[pid] = last_updated

    operations = {}
    if account_type == AccountTypeEnum.company:
        operations = {pid: (can_edit, can_trash) for pid, can_edit, can_trash in db.execute(
            select(Project.id, project_operation_permission(user_uuid, "edit"), project_operation_permission(user_uuid, "trash"))
            .where(Project.id.in_(project_ids))
        )}

    # Zero-knowledge mimaride bir uye, proje anahtari kendisi icin sarilana
    # kadar hicbir siri COZEMEZ. Arayuz bunu sessizce bos liste olarak
    # gostermesin diye durumu ozetle birlikte donuyoruz.
    own_vault_project_ids = set(
        db.execute(
            select(ProjectVaultKey.project_id).where(
                ProjectVaultKey.project_id.in_(project_ids),
                ProjectVaultKey.user_id == user_uuid,
            )
        ).scalars()
    )

    admin_project_ids = company_projects if account_type == AccountTypeEnum.company else {
        pid
        for pid in db.execute(
            select(ProjectMember.project_id).where(
                ProjectMember.project_id.in_(project_ids),
                ProjectMember.user_id == user_uuid,
                ProjectMember.role == RoleEnum.admin,
            )
        ).scalars()
    }

    # Anahtar bekleyen uye sayisi yalnizca projeyi yoneten kisiyi ilgilendirir;
    # digerlerine 0 doner (baska uyelerin durumunu sizdirmayalim).
    pending_map: Dict = {}
    if admin_project_ids:
        member_rows = db.execute(
            select(ProjectMember.project_id, ProjectMember.user_id).where(
                ProjectMember.project_id.in_(admin_project_ids)
            )
        ).all()
        key_rows = set(
            db.execute(
                select(ProjectVaultKey.project_id, ProjectVaultKey.user_id).where(
                    ProjectVaultKey.project_id.in_(admin_project_ids)
                )
            ).all()
        )
        for pid, uid in member_rows:
            if (pid, uid) not in key_rows:
                pending_map[pid] = pending_map.get(pid, 0) + 1

    output: List[Dict] = []
    for project in projects:
        grants = access.get(project.id, {})
        project_edit, project_trash = operations.get(project.id, (False, False))
        prod_access = bool(grants.get(EnvironmentEnum.prod, (False,))[0])

        output.append(
            {
                "id": project.slug,
                "managementId": str(project.id),
                "name": project.name,
                "description": project.description or "",
                "environmentCounts": {
                    env.value: environment_counts.get(project.id, {}).get(env.value, 0)
                    for env in EnvironmentEnum
                },
                "updatedAt": max(
                    project.updated_at,
                    latest_record_update.get(project.id, project.updated_at),
                    key=lambda date: date.timestamp(),
                ),
                "tags": tags_map.get(project.id, []),
                "keyCount": key_count_map.get(project.id, 0),
                "prodAccess": prod_access,
                "readEnvironments": [env for env in EnvironmentEnum if grants.get(env, (False,) * 3)[0]],
                "editEnvironments": [env for env in EnvironmentEnum if grants.get(env, (False,) * 3)[1]],
                "exportEnvironments": [
                    env for env in EnvironmentEnum if grants.get(env, (False,) * 3)[2]
                ] if account_type == AccountTypeEnum.company else None,
                "canEditProject": (project.id in company_projects or project_edit)
                if account_type == AccountTypeEnum.company else None,
                "canTrashProject": (project.id in company_projects or project_trash)
                if account_type == AccountTypeEnum.company else None,
                "vaultKeyReady": project.id in own_vault_project_ids,
                "pendingVaultKeys": pending_map.get(project.id, 0),
            }
        )

    return output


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
        select(ProjectTag.project_id, ProjectTag.tag).where(ProjectTag.project_id.in_(project_ids))
    ).all()
    tags_map: Dict = {}
    for pid, t in all_tags:
        tags_map.setdefault(pid, []).append(t)

    all_members = db.execute(
        select(ProjectMember, User)
        .join(User, User.id == ProjectMember.user_id)
        .where(ProjectMember.project_id.in_(project_ids))
    ).all()
    access_by_member = list_project_member_environment_access(db, project_ids)
    members_map: Dict = {}
    for pm, u in all_members:
        members_map.setdefault(pm.project_id, []).append(
            {
                "userId": str(pm.user_id),
                "email": u.email,
                "displayName": u.display_name,
                "role": pm.role,
                "canEditProject": pm.can_edit_project,
                "canTrashProject": pm.can_trash_project,
                "environmentAccess": access_by_member.get((pm.project_id, pm.user_id), []),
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
            _visible_projects(db, _to_uuid(user_id), select(Project), managed=True).order_by(Project.name)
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

    return bool(db.scalar(
        _visible_projects(db, _to_uuid(user_id), select(Project.id), managed=True).where(Project.id == project_uuid)
    ))


def create_project(
    db: Session,
    *,
    slug: str,
    name: str,
    description: str,
    tags: List[str],
    created_by: str,
) -> Dict:
    existing = db.scalar(select(Project.id).where(Project.slug == slug).execution_options(include_trashed=True))
    if existing:
        raise ValueError("Bu slug zaten kullanilmaktadir")

    creator_uuid = _to_uuid(created_by)

    # Proje, olusturanin organizasyonuna aittir; kiraci siniri burada baslar.
    organization_id = db.scalar(select(User.organization_id).where(User.id == creator_uuid))

    project = Project(
        slug=slug,
        name=name,
        description=description,
        created_by=creator_uuid,
        organization_id=organization_id,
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
            can_edit_project=True,
            can_trash_project=True,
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

    db.flush()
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
    db.flush()
    db.refresh(project)
    return _project_detail(db, project)


def delete_project(db: Session, project_id: str) -> bool:
    project = db.get(Project, _to_uuid(project_id))
    if not project:
        return False
    db.delete(project)
    db.flush()
    return True


def list_managed_organizations_for_user(db: Session, user_id: str) -> List[Dict]:
    member_count_subq = (
        select(
            ProjectMember.project_id,
            func.count(ProjectMember.id).label("member_count"),
        )
        .group_by(ProjectMember.project_id)
        .subquery()
    )

    rows = db.execute(_visible_projects(
        db,
        _to_uuid(user_id),
        select(
            Project.slug,
            Project.name,
            func.coalesce(member_count_subq.c.member_count, 0).label("member_count"),
        )
        .outerjoin(member_count_subq, member_count_subq.c.project_id == Project.id),
        managed=True,
    ).order_by(Project.name)).all()

    return [
        {
            "projectId": slug,
            "projectName": name,
            "memberCount": int(member_count),
        }
        for slug, name, member_count in rows
    ]
