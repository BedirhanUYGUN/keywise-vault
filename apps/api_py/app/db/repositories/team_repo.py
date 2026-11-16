from sqlalchemy import and_, delete, select

from app.db.models import (
    AccountTypeEnum, Project, ProjectVaultKey, Team, TeamGrant, TeamMember, TeamProjectPermission, User, UserVaultProfile,
)


def team_permission(user_id, project_id, organization_id, environment=None, *, operation="read"):
    query = (
        select(TeamGrant.team_id)
        .join(Team, Team.id == TeamGrant.team_id)
        .join(TeamMember, TeamMember.team_id == Team.id)
        .where(
            TeamMember.user_id == user_id,
            TeamGrant.project_id == project_id,
            Team.organization_id == organization_id,
        )
        .correlate_except(TeamGrant, Team, TeamMember)
    )
    if environment is not None:
        query = query.where(TeamGrant.environment == environment)
    if operation == "edit":
        query = query.where(TeamGrant.can_edit.is_(True))
    elif operation == "export":
        query = query.where(TeamGrant.can_export.is_(True))
    return query.exists()


def team_project_operation(user_id, project_id, organization_id, operation=None):
    query = (
        select(TeamProjectPermission.team_id)
        .join(Team, Team.id == TeamProjectPermission.team_id)
        .join(TeamMember, TeamMember.team_id == Team.id)
        .where(TeamMember.user_id == user_id, TeamProjectPermission.project_id == project_id,
               Team.organization_id == organization_id)
        .correlate_except(TeamProjectPermission, Team, TeamMember)
    )
    if operation == "edit":
        query = query.where(TeamProjectPermission.can_edit_project.is_(True))
    elif operation == "trash":
        query = query.where(TeamProjectPermission.can_trash_project.is_(True))
    return query.exists()


def team_people(db, organization_id):
    return list(db.scalars(
        select(User).where(
            User.organization_id == organization_id, User.account_type == AccountTypeEnum.company,
        ).order_by(User.display_name, User.id)
    ))


def get_team(db, organization_id, team_id):
    return db.scalar(select(Team).where(Team.id == team_id, Team.organization_id == organization_id))


def create_team(db, organization_id, name, name_key):
    team = Team(organization_id=organization_id, name=name, name_key=name_key)
    db.add(team)
    db.flush()
    return team


def list_teams(db, organization_id):
    teams = {
        team.id: {"id": team.id, "name": team.name, "memberIds": [], "grants": [], "projectPermissions": []}
        for team in db.scalars(select(Team).where(Team.organization_id == organization_id).order_by(Team.name_key))
    }
    for team_id, user_id in db.execute(select(TeamMember.team_id, TeamMember.user_id).where(TeamMember.team_id.in_(teams))):
        teams[team_id]["memberIds"].append(user_id)
    grants = db.scalars(
        select(TeamGrant).join(Project, Project.id == TeamGrant.project_id)
        .where(TeamGrant.team_id.in_(teams), Project.organization_id == organization_id)
        .order_by(TeamGrant.project_id, TeamGrant.environment)
    )
    for grant in grants:
        teams[grant.team_id]["grants"].append({
            "projectId": grant.project_id, "environment": grant.environment,
            "level": "edit" if grant.can_edit else "read", "canExport": grant.can_export,
        })
    permissions = db.scalars(
        select(TeamProjectPermission).join(Project, Project.id == TeamProjectPermission.project_id)
        .where(TeamProjectPermission.team_id.in_(teams), Project.organization_id == organization_id)
        .order_by(TeamProjectPermission.project_id)
    )
    for permission in permissions:
        teams[permission.team_id]["projectPermissions"].append({
            "projectId": permission.project_id,
            "canEditProject": permission.can_edit_project,
            "canTrashProject": permission.can_trash_project,
        })
    return list(teams.values())


def pending_vault_access(db, team, actor_id):
    projects = select(TeamGrant.project_id).where(TeamGrant.team_id == team.id)
    rows = db.execute(
        select(User.id, User.display_name, User.email, Project.id, Project.name, UserVaultProfile.user_id)
        .select_from(TeamMember)
        .join(User, User.id == TeamMember.user_id)
        .join(Project, Project.id.in_(projects))
        .outerjoin(UserVaultProfile, UserVaultProfile.user_id == User.id)
        .outerjoin(ProjectVaultKey, and_(ProjectVaultKey.user_id == User.id, ProjectVaultKey.project_id == Project.id))
        .where(
            TeamMember.team_id == team.id,
            User.organization_id == team.organization_id, Project.organization_id == team.organization_id,
            User.account_type == AccountTypeEnum.company, User.is_active.is_(True), User.id != actor_id,
            Project.trashed_at.is_(None), ProjectVaultKey.user_id.is_(None),
        )
        .order_by(User.display_name, User.id, Project.name, Project.id)
    )
    return [
        {"userId": user_id, "displayName": display_name, "email": email, "projectId": project_id,
         "projectName": project_name, "vaultConfigured": profile_id is not None}
        for user_id, display_name, email, project_id, project_name, profile_id in rows
    ]


def replace_members(db, team_id, members):
    db.execute(delete(TeamMember).where(TeamMember.team_id == team_id))
    db.add_all(TeamMember(team_id=team_id, user_id=member) for member in members)


def replace_person_teams(db, organization_id, user_id, selected):
    current = set(db.scalars(select(TeamMember.team_id).join(Team, Team.id == TeamMember.team_id).where(
        TeamMember.user_id == user_id, Team.organization_id == organization_id,
    )))
    removed = current - selected
    if removed:
        db.execute(delete(TeamMember).where(TeamMember.user_id == user_id, TeamMember.team_id.in_(removed)))
    db.add_all(TeamMember(team_id=team_id, user_id=user_id) for team_id in selected - current)
    return removed


def replace_grants(db, team_id, project_id, environments):
    db.execute(delete(TeamGrant).where(TeamGrant.team_id == team_id, TeamGrant.project_id == project_id))
    db.add_all(TeamGrant(
        team_id=team_id, project_id=project_id, environment=grant.environment.value,
        can_edit=grant.level == "edit", can_export=grant.canExport,
    ) for grant in environments)


def replace_project_operations(db, team_id, project_id, permissions):
    current = db.get(TeamProjectPermission, (team_id, project_id))
    if not (permissions.canEditProject or permissions.canTrashProject):
        if current is not None:
            db.delete(current)
        return
    if current is None:
        current = TeamProjectPermission(team_id=team_id, project_id=project_id)
        db.add(current)
    current.can_edit_project = permissions.canEditProject
    current.can_trash_project = permissions.canTrashProject
