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

export function saveProjectVaultKey(params: {
  projectId: string;
  userId: string;
  encryptedProjectKey: ProjectVaultKeyEnvelope;
}) {
  return request<ProjectVaultKeyResponse>(
    `/projects/manage/${params.projectId}/vault-keys/${params.userId}`,
    {
      method: "PUT",
      body: { encryptedProjectKey: params.encryptedProjectKey },
    },
  );
}
