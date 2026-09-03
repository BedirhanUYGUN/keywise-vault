import type {
  EncryptedSecretValue,
  Environment,
  PaginatedResponse,
  Secret,
  SecretType,
  SecretVersion,
} from "../types";
import { request } from "./http";

export type SecretMutationPayload = {
  name: string;
  provider: string;
  type: SecretType;
  environment: Environment;
  keyName: string;
  value?: string;
  encryptedValue?: EncryptedSecretValue;
  tags: string[];
  notes: string;
  /** "Nerede kullaniliyor" isaretcisi (runbook/dosya yolu). */
  sourceRef?: string;
};

export function fetchProjectSecrets(params: {
  projectId: string;
  env?: Environment;
  provider?: string;
  tag?: string;
  type?: string;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}) {
  return request<PaginatedResponse<Secret>>(`/projects/${params.projectId}/secrets`, {
    query: {
      env: params.env,
      provider: params.provider,
      tag: params.tag,
      type: params.type,
      limit: params.limit?.toString(),
      offset: params.offset?.toString(),
    },
    signal: params.signal,
  });
}

export function createProjectSecret(params: { projectId: string; payload: SecretMutationPayload }) {
  return request<Secret>(`/projects/${params.projectId}/secrets`, {
    method: "POST",
    body: params.payload,
  });
}

export function updateProjectSecret(params: {
  secretId: string;
  payload: Partial<Omit<SecretMutationPayload, "environment">>;
}) {
  return request<Secret>(`/secrets/${params.secretId}`, {
    method: "PATCH",
    body: params.payload,
  });
}

export function deleteProjectSecret(params: { secretId: string }) {
  return request<void>(`/secrets/${params.secretId}`, {
    method: "DELETE",
  });
}

export function revealSecretValue(params: { secretId: string }) {
  return request<{
    secretId: string;
    projectId: string;
    keyName: string;
    value?: string;
    encryptedValue?: EncryptedSecretValue;
    encryptionMode?: "backend" | "client";
  }>(`/secrets/${params.secretId}/reveal`);
}

/**
 * Eski (backend) formattaki kaydin degerini yukseltme icin bir kez alir; caller
 * proje anahtariyla sifreleyip `updateProjectSecret({ encryptedValue })` yapar.
 */
export function fetchLegacyUpgradeValue(secretId: string) {
  return request<{ secretId: string; projectId: string; keyName: string; value: string }>(
    `/secrets/${secretId}/legacy-upgrade-value`,
    { method: "POST" },
  );
}

export function fetchSecretVersions(secretId: string) {
  return request<SecretVersion[]>(`/secrets/${secretId}/versions`);
}

export function restoreSecretVersion(params: { secretId: string; version: number }) {
  return request<Secret>(`/secrets/${params.secretId}/versions/${params.version}/restore`, {
    method: "POST",
  });
}

export function searchSecrets(params: {
  query: string;
  project?: string;
  provider?: string;
  tag?: string;
  environment?: Environment;
  type?: string;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}) {
  return request<PaginatedResponse<Secret>>("/search", {
    query: {
      q: params.query,
      project: params.project,
      provider: params.provider,
      tag: params.tag,
      environment: params.environment,
      type: params.type,
      limit: params.limit?.toString(),
      offset: params.offset?.toString(),
    },
    signal: params.signal,
  });
}

export function trackCopyEvent(params: { projectId: string; secretId: string }) {
  return request<{ ok: boolean }>("/audit/copy", {
    method: "POST",
    body: {
      projectId: params.projectId,
      secretId: params.secretId,
    },
  });
}
