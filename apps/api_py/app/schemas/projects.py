from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, EmailStr, Field

from app.db.models.enums import EnvironmentEnum, RoleEnum


class ProjectSummaryOut(BaseModel):
    readEnvironments: list[EnvironmentEnum] | None = None
    editEnvironments: list[EnvironmentEnum] | None = None
    canEditProject: bool | None = None
    canTrashProject: bool | None = None
    id: str
    managementId: Optional[str] = None
    name: str
    tags: List[str]
    keyCount: int
    prodAccess: bool
    exportEnvironments: list[EnvironmentEnum] | None = None
    description: str = ""
    environmentCounts: dict[EnvironmentEnum, int] = Field(default_factory=dict)
    updatedAt: Optional[datetime] = None
    # Proje anahtari bu kullanici icin sarilmis mi. False ise kullanici
    # projedeki hicbir siri cozemez; arayuz bunu aciklamali.
    vaultKeyReady: bool = True
    # Anahtar bekleyen uye sayisi. Yalnizca projeyi yoneten kisi icin dolu.
    pendingVaultKeys: int = 0


# ---------------------------------------------------------------------------
# Project management schemas
# ---------------------------------------------------------------------------


class ProjectMemberOut(BaseModel):
    userId: str
    email: str
    displayName: str
    role: RoleEnum


class ProjectDetailOut(BaseModel):
    id: str
    slug: str
    name: str
    description: str
    tags: List[str]
    members: List[ProjectMemberOut]


class MemberEnvironmentAccessOut(BaseModel):
    environment: EnvironmentEnum
    canRead: bool
    canExport: bool


class ManagedProjectMemberOut(ProjectMemberOut):
    environmentAccess: List[MemberEnvironmentAccessOut]
    canEditProject: bool = False
    canTrashProject: bool = False


class ManagedProjectDetailOut(ProjectDetailOut):
    members: List[ManagedProjectMemberOut]


class ProjectCreateRequest(BaseModel):
    name: str
    slug: str
    description: str = ""
    tags: List[str] = []


class ProjectUpdateRequest(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    tags: Optional[List[str]] = None


class ProjectMemberAddRequest(BaseModel):
    userId: str
    role: RoleEnum = RoleEnum.member


class ProjectMemberRoleUpdateRequest(BaseModel):
    role: RoleEnum


class ProjectOperationPermissions(BaseModel):
    canEditProject: bool
    canTrashProject: bool


class EnvironmentAccessRequest(BaseModel):
    userId: str
    environment: EnvironmentEnum
    canRead: bool
    canExport: bool = False


class OrganizationSummaryOut(BaseModel):
    projectId: str
    projectName: str
    memberCount: int


class InviteCreateRequest(BaseModel):
    expiresInHours: Optional[int] = Field(default=720, ge=1, le=24 * 365)
    maxUses: Optional[int] = Field(default=0, ge=0, le=10000)


class InviteOut(BaseModel):
    id: str
    projectId: str
    isActive: bool
    maxUses: int
    usedCount: int
    expiresAt: Optional[datetime] = None
    lastUsedAt: Optional[datetime] = None
    createdAt: datetime
    codePreview: str


class InviteEmailRequest(BaseModel):
    email: EmailStr
    expiresInHours: int = 72


class InviteEmailOut(BaseModel):
    sent: bool
    email: EmailStr


class InviteAcceptRequest(BaseModel):
    code: str


class InviteAcceptOut(BaseModel):
    projectId: Optional[str] = None
    projectName: Optional[str] = None
    teamName: Optional[str] = None
    pendingVerification: bool = False
    role: RoleEnum


class InviteCreateOut(InviteOut):
    code: str


class ServiceTokenOut(BaseModel):
    id: str
    name: str
    createdAt: datetime
    lastUsedAt: Optional[datetime] = None
    revokedAt: Optional[datetime] = None
    tokenPreview: str


class ServiceTokenCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class ServiceTokenCreateOut(ServiceTokenOut):
    token: str
