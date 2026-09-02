from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.normalize import normalize_key_name, normalize_provider
from app.db.models.enums import EnvironmentEnum
from app.schemas.vault import AesGcmEncryptedPayload


class SecretOut(BaseModel):
    id: str
    projectId: str
    name: str
    provider: str
    type: str
    environment: EnvironmentEnum
    keyName: str
    version: int
    valueMasked: str
    encryptionMode: str = "backend"
    encryptedValue: Optional[AesGcmEncryptedPayload] = None
    updatedAt: datetime
    tags: List[str]
    notes: str
    updatedByName: Optional[str] = None
    lastCopiedAt: Optional[datetime] = None


class SecretPageOut(BaseModel):
    items: List[SecretOut]
    total: int
    limit: int
    offset: int
    hasMore: bool


class SecretCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    provider: str
    type: str
    environment: EnvironmentEnum
    keyName: str
    value: Optional[str] = None
    encryptedValue: Optional[AesGcmEncryptedPayload] = None
    tags: List[str] = Field(default_factory=list)
    notes: str = ""

    # API'den gelen duzensiz metadata da client ile ayni forma girer (Adim 2).
    @field_validator("keyName")
    @classmethod
    def normalize_key_name_field(cls, value: str) -> str:
        normalized = normalize_key_name(value)
        if not normalized:
            raise ValueError("keyName must contain at least one letter or digit")
        return normalized

    @field_validator("provider")
    @classmethod
    def normalize_provider_field(cls, value: str) -> str:
        return normalize_provider(value)

    @model_validator(mode="after")
    def require_value_or_encrypted_value(self):
        if self.value is not None:
            raise ValueError("Plaintext value is not accepted; use encryptedValue")
        if self.encryptedValue is None:
            raise ValueError("encryptedValue must be provided")
        return self


class SecretUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = None
    provider: Optional[str] = None
    type: Optional[str] = None
    keyName: Optional[str] = None
    value: Optional[str] = None
    encryptedValue: Optional[AesGcmEncryptedPayload] = None
    tags: Optional[List[str]] = None
    notes: Optional[str] = None

    @field_validator("keyName")
    @classmethod
    def normalize_key_name_field(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        normalized = normalize_key_name(value)
        if not normalized:
            raise ValueError("keyName must contain at least one letter or digit")
        return normalized

    @field_validator("provider")
    @classmethod
    def normalize_provider_field(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        return normalize_provider(value)

    @model_validator(mode="after")
    def reject_value_and_encrypted_value_together(self):
        if self.value is not None:
            raise ValueError("Plaintext value is not accepted; use encryptedValue")
        return self


class SecretRevealOut(BaseModel):
    secretId: str
    projectId: str
    keyName: str
    value: Optional[str] = None
    encryptedValue: Optional[AesGcmEncryptedPayload] = None
    encryptionMode: str = "backend"


class SecretRevealRequest(BaseModel):
    reason: Optional[str] = None


class SecretVersionOut(BaseModel):
    version: int
    maskedValue: str
    createdAt: datetime
    createdByName: Optional[str] = None
    isCurrent: bool = False
