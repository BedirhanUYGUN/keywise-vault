import type { Role } from "../types";
import type {
  EncryptedPrivateKey,
  ProjectVaultKeyEnvelope,
  VaultKdfParams,
} from "../crypto/vaultIdentity";
import { request } from "./http";

export type VaultProfileResponse = {
  configured: boolean;
  publicKey?: JsonWebKey;
  encryptedPrivateKey?: EncryptedPrivateKey;
  kdf?: VaultKdfParams;
  recoveryEnvelope?: EncryptedPrivateKey | null;
  updatedAt?: string;
};

export type VaultProfileUpsertPayload = {
  publicKey: JsonWebKey;
  encryptedPrivateKey: EncryptedPrivateKey;
  kdf: VaultKdfParams;
  recoveryEnvelope?: EncryptedPrivateKey | null;
};

export type ProjectVaultKeyResponse = {
  projectId: string;
  userId: string;
  encryptedProjectKey: ProjectVaultKeyEnvelope;
  updatedAt: string;
};

export type ProjectVaultMemberStatus = {
  userId: string;
  email: string;
  displayName: string;
  role: Role;
  vaultConfigured: boolean;
  publicKey?: JsonWebKey;
  hasProjectKey: boolean;
  projectKeyUpdatedAt?: string | null;
};

export type ProjectVaultAdminRecipient = { userId: string; publicKey: JsonWebKey };
type AdminKeyEnvelope = ProjectVaultAdminRecipient & { encryptedProjectKey: ProjectVaultKeyEnvelope };
type ProjectKeyEnvelope = { projectId: string; encryptedProjectKey: ProjectVaultKeyEnvelope };
export type AdminVaultPromotion = { publicKey: JsonWebKey; projects: ProjectKeyEnvelope[] };
type LegacyVaultTransferTask = ProjectKeyEnvelope & { recipients: ProjectVaultAdminRecipient[] };

export function fetchVaultProfile() {
  return request<VaultProfileResponse>("/me/vault-profile");
}

export function saveVaultProfile(payload: VaultProfileUpsertPayload) {
  return request<VaultProfileResponse>("/me/vault-profile", {
    method: "PUT",
    body: payload,
  });
}

export function fetchMyProjectVaultKey(projectId: string) {
  return request<ProjectVaultKeyResponse>(`/projects/manage/${projectId}/vault-key`);
}

export function fetchProjectVaultMembers(projectId: string) {
  return request<ProjectVaultMemberStatus[]>(`/projects/manage/${projectId}/vault-members`);
}

export function fetchProjectVaultInitialization(projectId: string) {
  return request<ProjectVaultAdminRecipient[]>(`/projects/manage/${projectId}/vault-initialization`);
}

export function saveProjectVaultKey(params: {
  projectId: string;
  userId: string;
  encryptedProjectKey: ProjectVaultKeyEnvelope;
  creatorPublicKey?: JsonWebKey;
  recipientPublicKey?: JsonWebKey;
  adminEnvelopes?: AdminKeyEnvelope[];
  onlyIfMissing?: boolean;
}) {
  return request<ProjectVaultKeyResponse>(
    `/projects/manage/${params.projectId}/vault-keys/${params.userId}${params.onlyIfMissing ? "?ifMissing=true" : ""}`,
    {
      method: "PUT",
      body: {
        encryptedProjectKey: params.encryptedProjectKey,
        creatorPublicKey: params.creatorPublicKey,
        recipientPublicKey: params.recipientPublicKey,
        adminEnvelopes: params.adminEnvelopes,
      },
    },
  );
}

export function fetchLegacyVaultTransferPlan() {
  return request<LegacyVaultTransferTask[]>("/me/vault-admin-access");
}

export function saveLegacyVaultTransfer(projects: { projectId: string; adminEnvelopes: AdminKeyEnvelope[] }[]) {
  return request<void>("/me/vault-admin-access", { method: "PUT", body: { projects } });
}
