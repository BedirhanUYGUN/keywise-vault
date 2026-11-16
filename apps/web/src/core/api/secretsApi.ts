import type {
  EncryptedSecretValue,
  Environment,
  PaginatedResponse,
  Secret,
  SecretContext,
  SecretType,
  SecretVersion,
} from "../types";
import { ApiError, request } from "./http";
import { fetchApiCapabilities } from "./meApi";

function upgradeRequired(): never {
  throw new ApiError("Keywise API güncellemesi gerekiyor. Kayıt bağlamı ve sunucu filtreleri için güncel API ile 0021 migration gereklidir.", {
    status: 426, code: "API_UPGRADE_REQUIRED",
  });
}

function onlyAutomaticContext(context: SecretContext): boolean {
  const emptyAllowed = new Set(["description", "permissions", "resource", "hostedProjects"]);
  return Object.entries(context).every(([key, value]) => key === "host" || key === "serverName"
    || (emptyAllowed.has(key) && (value === undefined || value === "" || (Array.isArray(value) && value.length === 0))));
}

async function mutateSecret(path: string, method: "POST" | "PATCH", body: unknown): Promise<Secret> {
  try {
    return await request<Secret>(path, { method, body });
  } catch (error) {
    throw new ApiError(error instanceof ApiError
      ? `Kayıt işlemi tamamlanamadı (HTTP ${error.status}).`
      : "Kayıt sonucu doğrulanamadı. Yeniden kaydetmeden önce kayıt listesini kontrol edin.", {
      status: error instanceof ApiError ? error.status : 503,
    });
  }
}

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
  context?: SecretContext;
};

export function fetchProjectSecrets(params: {
  forExport?: boolean;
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
      forExport: params.forExport ? "true" : undefined,
      provider: params.provider,
      tag: params.tag,
      type: params.type,
      limit: params.limit?.toString(),
      offset: params.offset?.toString(),
    },
    signal: params.signal,
  });
}

export async function createProjectSecret(params: { projectId: string; payload: SecretMutationPayload; contextIsAutomatic?: boolean }) {
  const { context, ...withoutContext } = params.payload;
  if (context !== undefined && (typeof context !== "object" || context === null || Array.isArray(context))) {
    throw new ApiError("Kayıt bağlamı geçerli bir JSON nesnesi olmalıdır.", { status: 422 });
  }
  let body: SecretMutationPayload = withoutContext;
  if (context && Object.keys(context).length > 0) {
    if ((await fetchApiCapabilities()).secretContext) body = { ...withoutContext, context };
    else if (!params.contextIsAutomatic || !onlyAutomaticContext(context)) upgradeRequired();
  }
  return mutateSecret(`/projects/${params.projectId}/secrets`, "POST", body);
}

export async function updateProjectSecret(params: {
  secretId: string;
  payload: Partial<Omit<SecretMutationPayload, "environment">>;
  contextIsAutomatic?: boolean;
}) {
  let body = params.payload;
  const context = body.context;
  if (context !== undefined && !(await fetchApiCapabilities()).secretContext) {
    if (params.contextIsAutomatic && Object.keys(context).length > 0 && onlyAutomaticContext(context)) {
      body = { ...body };
      delete body.context;
    } else upgradeRequired();
  }
  return mutateSecret(`/secrets/${params.secretId}`, "PATCH", body);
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

export async function searchSecrets(params: {
  query: string;
  project?: string;
  provider?: string;
  tag?: string;
  environment?: Environment;
  type?: string;
  host?: string;
  permission?: string;
  resource?: string;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}) {
  if ([params.host, params.permission, params.resource].some((value) => value?.trim())) {
    if (!(await fetchApiCapabilities(params.signal)).secretContextFilters) upgradeRequired();
  }
  return request<PaginatedResponse<Secret>>("/search", {
    query: {
      q: params.query,
      project: params.project,
      provider: params.provider,
      tag: params.tag,
      environment: params.environment,
      type: params.type,
      host: params.host,
      permission: params.permission,
      resource: params.resource,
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
