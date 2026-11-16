from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.core.rate_limit import check_rate_limit
from app.schemas.projects import InviteEmailOut
from app.schemas.teams import (
    PersonTeamsUpdate, TeamCreate, TeamDirectoryOut, TeamInviteEmailRequest,
    TeamMembersUpdate, TeamName, TeamOut, TeamProjectUpdate, TeamVaultAccessOut,
)
from app.services.team_service import TeamService


router = APIRouter(prefix="/teams", tags=["teams"])


@router.get("", response_model=TeamDirectoryOut)
def list_teams(user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    return TeamService(db).directory(user)


@router.post("", response_model=TeamOut, status_code=201)
def create_team(payload: TeamCreate, user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    return TeamService(db).create(user, payload)


@router.patch("/{team_id}", status_code=204)
def rename_team(team_id: UUID, payload: TeamName, user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    TeamService(db).rename(user, team_id, payload.name)


@router.delete("/{team_id}", status_code=204)
def delete_team(team_id: UUID, user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    TeamService(db).remove(user, team_id)


@router.put("/people/{user_id}/teams", status_code=204)
def update_person_teams(
    user_id: UUID, payload: PersonTeamsUpdate, user=Depends(get_current_user), db: Session = Depends(get_db_session),
):
    TeamService(db).update_person_teams(user, user_id, payload.teamIds)


@router.get("/{team_id}/vault-access", response_model=list[TeamVaultAccessOut])
def get_pending_vault_access(team_id: UUID, user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    return TeamService(db).pending_vault_access(user, team_id)


@router.put("/{team_id}/members", status_code=204)
def update_team_members(
    team_id: UUID, payload: TeamMembersUpdate, user=Depends(get_current_user), db: Session = Depends(get_db_session)
):
    TeamService(db).update_members(user, team_id, payload.memberIds)


@router.post("/{team_id}/invites/email", response_model=InviteEmailOut)
def invite_team_member(
    team_id: UUID, payload: TeamInviteEmailRequest, background_tasks: BackgroundTasks,
    user=Depends(get_current_user), db: Session = Depends(get_db_session),
):
    if not check_rate_limit(f"team-invite-email:{user.id}", limit=10, window_seconds=300):
        raise HTTPException(status_code=429, detail="Çok fazla davet gönderildi. Biraz sonra tekrar deneyin.")
    return TeamService(db).invite_by_email(user, team_id, payload, background_tasks)


@router.put("/{team_id}/projects/{project_id}", status_code=204)
def update_team_project(
    team_id: UUID, project_id: UUID, payload: TeamProjectUpdate,
    user=Depends(get_current_user), db: Session = Depends(get_db_session),
):
    TeamService(db).update_project(user, team_id, project_id, payload.environments, payload.projectPermissions)
