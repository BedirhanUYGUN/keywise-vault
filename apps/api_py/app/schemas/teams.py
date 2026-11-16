from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.db.models.enums import EnvironmentEnum
from app.schemas.projects import InviteEmailRequest, ProjectOperationPermissions


class TeamName(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class TeamCreate(TeamName):
    memberIds: list[UUID] = Field(default_factory=list)


class TeamMembersUpdate(BaseModel):
    memberIds: list[UUID]


class PersonTeamsUpdate(BaseModel):
    teamIds: list[UUID]


class TeamInviteEmailRequest(InviteEmailRequest):
    expiresInHours: int = Field(default=72, ge=1, le=720)


class EnvironmentGrant(BaseModel):
    environment: EnvironmentEnum
    level: Literal["read", "edit"]
    canExport: bool = False


class TeamProjectUpdate(BaseModel):
    environments: list[EnvironmentGrant] = Field(max_length=3)
    projectPermissions: ProjectOperationPermissions | None = None


class TeamProjectGrant(EnvironmentGrant):
    projectId: UUID


class TeamProjectOperations(ProjectOperationPermissions):
    projectId: UUID


class TeamOut(BaseModel):
    id: UUID
    name: str
    memberIds: list[UUID]
    grants: list[TeamProjectGrant]
    projectPermissions: list[TeamProjectOperations] = Field(default_factory=list)


class TeamPerson(BaseModel):
    id: UUID
    name: str
    email: str
    isActive: bool
    companyRole: Literal["member", "admin"]


class TeamProject(BaseModel):
    id: UUID
    slug: str
    name: str


class TeamDirectoryOut(BaseModel):
    teams: list[TeamOut]
    people: list[TeamPerson]
    projects: list[TeamProject]


class TeamVaultAccessOut(BaseModel):
    userId: UUID
    displayName: str
    email: str
    projectId: UUID
    projectName: str
    vaultConfigured: bool
