from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, EmailStr, model_validator

from app.core.passwords import password_strength_error
from app.db.models.enums import AccountTypeEnum, RoleEnum
from app.schemas.vault import VaultProfileUpsertRequest


class AssignmentOut(BaseModel):
    projectId: str
    prodAccess: bool
    # Bu projedeki yetki. Arayuz gating'i global rol yerine bunu kullanir.
    role: Optional[RoleEnum] = None


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenPairOut(BaseModel):
    accessToken: str
    refreshToken: str
    tokenType: str = "bearer"
    expiresAt: datetime


class AuthUserOut(BaseModel):
    id: str
    email: EmailStr
    name: str
    accountType: Optional[AccountTypeEnum] = None
    organizationId: Optional[str] = None
    isOwner: bool = False
    companyRole: str | None = None
    assignments: List[AssignmentOut]
    preferences: Dict[str, Any] = {}


class RefreshRequest(BaseModel):
    refreshToken: Optional[str] = None


class BootstrapOut(BaseModel):
    authenticated: bool
    user: Optional[AuthUserOut] = None
    tokens: Optional[TokenPairOut] = None


class PasswordChangeRequest(BaseModel):
    currentPassword: str
    newPassword: str


class PasswordResetRequestSchema(BaseModel):
    email: EmailStr


class PasswordResetPrepareSchema(BaseModel):
    token: str


class PasswordResetConfirmSchema(BaseModel):
    token: str
    newPassword: str
    # ADR-009: kurtarma anahtariyla yeniden sarilmis vault profili (ayni
    # publicKey). Verilmez ve discardVault=True ise vault kimligi silinir.
    vaultProfile: Optional[VaultProfileUpsertRequest] = None
    discardVault: bool = False

    @model_validator(mode="after")
    def validate_password(self):
        problem = password_strength_error(self.newPassword or "")
        if problem:
            raise ValueError(problem)
        if self.vaultProfile is not None and self.discardVault:
            raise ValueError("vaultProfile and discardVault are mutually exclusive")
        return self


class CredentialsChangeRequest(BaseModel):
    """Sifre hash'i + vault profili tek transaction'da degisir (ADR-009)."""

    currentPassword: str
    newPassword: str
    vaultProfile: VaultProfileUpsertRequest

    @model_validator(mode="after")
    def validate_password(self):
        problem = password_strength_error(self.newPassword or "")
        if problem:
            raise ValueError(problem)
        return self


class EmailVerificationConfirmSchema(BaseModel):
    token: str
    # Validate in the service so malformed credentials are never echoed by a 422 response.
    authKey: Any = None


class EmailVerificationResendSchema(BaseModel):
    email: EmailStr


class PreferencesUpdateRequest(BaseModel):
    maskValues: Optional[bool] = None
    clipboardSeconds: Optional[int] = None


class AccountDeleteRequest(BaseModel):
    """Hesap silme geri alinamaz; acik kalmis bir oturumla tek tikla yapilamaz."""

    password: str


class ProfileUpdateRequest(BaseModel):
    displayName: str


class SessionOut(BaseModel):
    id: str
    isCurrent: bool = False
    sessionLabel: str
    userAgent: Optional[str] = None
    ipAddress: Optional[str] = None
    createdAt: datetime
    lastUsedAt: Optional[datetime] = None
    expiresAt: datetime


class RegisterPurposeEnum(str, Enum):
    personal = "personal"
    organization = "organization"


class RegisterRequest(BaseModel):
    firstName: str
    lastName: str
    email: EmailStr
    password: str
    purpose: RegisterPurposeEnum = RegisterPurposeEnum.personal
    organizationMode: Literal["create", "join"] = "create"
    organizationName: Optional[str] = None
    inviteCode: Optional[str] = None

    @model_validator(mode="after")
    def validate_flow(self):
        problem = password_strength_error(self.password or "")
        if problem:
            raise ValueError(problem)
        if self.purpose == RegisterPurposeEnum.organization:
            if self.organizationMode == "create":
                if not (self.organizationName and self.organizationName.strip()):
                    raise ValueError("organizationName is required for create mode")
            if self.organizationMode == "join":
                if not (self.inviteCode and self.inviteCode.strip()):
                    raise ValueError("inviteCode is required for join mode")
        return self


class RegisterOut(BaseModel):
    userId: str
    name: str
    email: EmailStr
    projectId: Optional[str] = None
    projectName: Optional[str] = None
    teamName: Optional[str] = None
    membershipRole: RoleEnum
    inviteCode: Optional[str] = None
