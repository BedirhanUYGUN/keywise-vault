import re
from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, EmailStr, field_validator

from app.schemas.vault import AdminVaultPromotion


def _validate_password_strength(password: str) -> str:
    if len(password) < 8:
        raise ValueError("password must be at least 8 characters")
    if not re.search(r"[a-z]", password):
        raise ValueError("password must include at least one lowercase character")
    if not re.search(r"[A-Z]", password):
        raise ValueError("password must include at least one uppercase character")
    if not re.search(r"\d", password):
        raise ValueError("password must include at least one digit")
    if not re.search(r"[^A-Za-z0-9]", password):
        raise ValueError("password must include at least one special character")
    return password


class UserOut(BaseModel):
    id: str
    email: str
    displayName: str
    isActive: bool
    createdAt: datetime
    companyRole: Literal["admin", "member"] | None = None


class UserCreateRequest(BaseModel):
    email: EmailStr
    displayName: str
    password: str

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        return _validate_password_strength(v)


class UserUpdateRequest(BaseModel):
    displayName: Optional[str] = None
    isActive: Optional[bool] = None
    password: Optional[str] = None
    companyRole: Literal["admin", "member"] | None = None
    adminVault: AdminVaultPromotion | None = None

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        return _validate_password_strength(v)
