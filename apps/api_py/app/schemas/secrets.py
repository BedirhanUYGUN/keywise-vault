from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.normalize import (
    normalize_key_name,
    normalize_provider,
    normalize_secret_name,
    normalize_secret_type,
)
from app.db.models.enums import EnvironmentEnum
from app.schemas.vault import SecretEncryptedPayload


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
    encryptedValue: Optional[SecretEncryptedPayload] = None
    updatedAt: datetime
    tags: List[str]
    notes: str
    # "Nerede kullaniliyor" isaretcisi (runbook/dosya yolu); gizli deger degil.
    sourceRef: Optional[str] = None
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
    encryptedValue: Optional[SecretEncryptedPayload] = None
    tags: List[str] = Field(default_factory=list)
    notes: str = ""
    sourceRef: Optional[str] = Field(default=None, max_length=300)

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

    # Tip serbesttir (yeni tipler migration istemez) ama slug bicimine sokulur;
    # cok alanli semalar bu adlarla eslesir (bkz. STRUCTURED_SECRET_TYPES).
    @field_validator("type")
    @classmethod
    def normalize_type_field(cls, value: str) -> str:
        return normalize_secret_type(value)

    # Ad bos gelirse keyName'den turetilir; aksi halde adsiz kayitlar olusuyordu.
    @model_validator(mode="after")
    def derive_name_from_key_name(self):
        self.name = normalize_secret_name(self.name, self.keyName)
        return self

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
    encryptedValue: Optional[SecretEncryptedPayload] = None
    tags: Optional[List[str]] = None
    notes: Optional[str] = None
    sourceRef: Optional[str] = Field(default=None, max_length=300)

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

    @field_validator("type")
    @classmethod
    def normalize_type_field(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        return normalize_secret_type(value)

    @model_validator(mode="after")
    def derive_name_from_key_name(self):
        # Duzenlemede ad bos birakilirsa (ve yeni keyName verildiyse) ad turetilir;
        # ad hic gonderilmediyse (None) mevcut ad korunur.
        if self.name is not None and not self.name.strip() and self.keyName:
            self.name = normalize_secret_name(None, self.keyName)
        return self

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
    encryptedValue: Optional[SecretEncryptedPayload] = None
    encryptionMode: str = "backend"


class SecretRevealRequest(BaseModel):
    reason: Optional[str] = None


class SecretVersionOut(BaseModel):
    version: int
    maskedValue: str
    createdAt: datetime
    createdByName: Optional[str] = None
    isCurrent: bool = False
