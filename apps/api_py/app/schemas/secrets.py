from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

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
