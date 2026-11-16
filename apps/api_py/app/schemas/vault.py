from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class EcP256PublicKey(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kty: Literal["EC"]
    crv: Literal["P-256"]
    x: str = Field(min_length=1, max_length=512)
    y: str = Field(min_length=1, max_length=512)


class AesGcmEncryptedPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # zkn-v1: private key ayri vault sifresiyle sarilir (legacy).
    # zkn-v2: login sifresinden turetilen vaultKey ile sarilir (ADR-009).
    scheme: Literal["zkn-v1", "zkn-v2"]
    algorithm: Literal["AES-256-GCM"]
    nonce: str = Field(min_length=1, max_length=1024)
    ciphertext: str = Field(min_length=1, max_length=4_096)


# Dosya sirlari (Kapsam genisletme plani Adim 3). Sinir TEK NOKTADA sabittir;
# istege gore degismez. 512 KB duz metin + AES-GCM etiketi base64'e sarilinca
# ~699 bin karakter eder; ust sinir yuvarlanmis halidir.
MAX_SECRET_PLAINTEXT_BYTES = 512 * 1024
MAX_SECRET_CIPHERTEXT_CHARS = 700_000


class SecretEncryptedPayload(AesGcmEncryptedPayload):
    """Secret degerleri icin genis ciphertext siniri.

    Vault zarflari (private key, recovery) dar sinirda kalir; yalnizca secret
    degerleri dosya boyutuna kadar buyuyebilir.
    """

    ciphertext: str = Field(min_length=1, max_length=MAX_SECRET_CIPHERTEXT_CHARS)


class EcdhProjectKeyEnvelope(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scheme: Literal["zkn-v1"]
    algorithm: Literal["ECDH-ES+A256GCM"]
    ephemeralPublicKey: EcP256PublicKey
    nonce: str = Field(min_length=1, max_length=1024)
    ciphertext: str = Field(min_length=1, max_length=4_096)


class VaultKdfParams(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Literal["PBKDF2-SHA-256"]
    iterations: int = Field(ge=600_000, le=2_000_000)
    salt: str = Field(min_length=1, max_length=1024)


class VaultProfileUpsertRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    publicKey: EcP256PublicKey
    encryptedPrivateKey: AesGcmEncryptedPayload
    kdf: VaultKdfParams
    # zkn-v2: private key'in kurtarma anahtariyla sarili ikinci kopyasi.
    recoveryEnvelope: Optional[AesGcmEncryptedPayload] = None


class VaultProfileOut(BaseModel):
    configured: bool
    publicKey: Optional[EcP256PublicKey] = None
    encryptedPrivateKey: Optional[AesGcmEncryptedPayload] = None
    kdf: Optional[VaultKdfParams] = None
    recoveryEnvelope: Optional[AesGcmEncryptedPayload] = None
    updatedAt: Optional[datetime] = None


class ProjectVaultAdminRecipientOut(BaseModel):
    userId: UUID
    publicKey: EcP256PublicKey


class AdminKeyEnvelope(ProjectVaultAdminRecipientOut):
    model_config = ConfigDict(extra="forbid")

    encryptedProjectKey: EcdhProjectKeyEnvelope


class ProjectVaultKeyUpsertRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    encryptedProjectKey: EcdhProjectKeyEnvelope
    adminEnvelopes: list[AdminKeyEnvelope] = Field(default_factory=list)
    creatorPublicKey: EcP256PublicKey | None = None
    recipientPublicKey: EcP256PublicKey | None = None


class ProjectVaultKeyOut(BaseModel):
    projectId: str
    userId: str
    encryptedProjectKey: EcdhProjectKeyEnvelope
    updatedAt: datetime


class ProjectVaultMemberStatusOut(BaseModel):
    userId: str
    email: str
    displayName: str
    role: str
    vaultConfigured: bool
    publicKey: Optional[EcP256PublicKey] = None
    hasProjectKey: bool
    projectKeyUpdatedAt: Optional[datetime] = None


class ProjectKeyEnvelope(BaseModel):
    model_config = ConfigDict(extra="forbid")

    projectId: UUID
    encryptedProjectKey: EcdhProjectKeyEnvelope


class AdminVaultPromotion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    publicKey: EcP256PublicKey
    projects: list[ProjectKeyEnvelope]


class CompanyVaultTransferTask(ProjectKeyEnvelope):
    recipients: list[ProjectVaultAdminRecipientOut]


class CompanyVaultTransferProject(BaseModel):
    model_config = ConfigDict(extra="forbid")

    projectId: UUID
    adminEnvelopes: list[AdminKeyEnvelope] = Field(min_length=1)


class CompanyVaultTransferRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    projects: list[CompanyVaultTransferProject]
