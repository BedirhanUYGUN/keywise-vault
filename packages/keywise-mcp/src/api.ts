import type { EncryptedSecretValue, Environment, ProjectVaultKeyEnvelope } from "@keywise/crypto";
import { readConfig } from "./config.js";
import { loadSession, updateTokens } from "./session.js";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type Project = { id: string; name: string; keyCount?: number };
export type SecretMeta = {
  id: string;
  projectId: string;
  name: string;
  provider: string;
  type: string;
  environment: Environment;
  keyName: string;
  encryptionMode: "backend" | "client";
  updatedAt: string;
  tags: string[];
  /** "Nerede kullaniliyor" isaretcisi (runbook/dosya yolu); gizli deger degil. */
  sourceRef?: string | null;
};
type Page<T> = { items: T[]; total: number; hasMore: boolean };
type Tokens = { accessToken: string; refreshToken: string };

async function raw<T>(path: string, init: RequestInit & { auth?: boolean } = {}): Promise<T> {
  const { apiUrl } = readConfig();
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(init.headers as Record<string, string>) };
  if (init.auth !== false) {
    const s = loadSession();
    if (!s) throw new ApiError("Oturum yok. Once `kw login` calistirin.", 401);
    headers.Authorization = `Bearer ${s.accessToken}`;
  }
  const res = await fetch(apiUrl + path, { ...init, headers });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const body = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const detail = (body as { detail?: unknown })?.detail;
    const msg = typeof detail === "string" ? detail : (detail as { message?: string })?.message ?? `HTTP ${res.status}`;
    throw new ApiError(msg, res.status);
  }
  return body as T;
}

/** Bearer istek; 401'de bir kez refresh dener. */
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await raw<T>(path, init);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) throw err;
    const s = loadSession();
    if (!s?.refreshToken) throw err;
    const t = await raw<Tokens>("/auth/refresh", { method: "POST", body: JSON.stringify({ refreshToken: s.refreshToken }), auth: false });
    updateTokens(t.accessToken, t.refreshToken);
    return raw<T>(path, init);
  }
}

export const api = {
  login: (email: string, authKey: string) =>
    raw<Tokens>("/auth/login", { method: "POST", body: JSON.stringify({ email, password: authKey }), auth: false }),
  me: () => request<{ id: string; email: string; name: string }>("/me"),
  vaultProfile: () =>
    request<{
      configured: boolean;
      publicKey?: JsonWebKey;
      encryptedPrivateKey?: { scheme: string; algorithm: string; nonce: string; ciphertext: string };
      kdf?: { name: "PBKDF2-SHA-256"; iterations: number; salt: string };
      recoveryEnvelope?: unknown;
    }>("/me/vault-profile"),
  projects: () => request<Project[]>("/projects"),
  projectVaultKey: (slug: string) =>
    request<{ encryptedProjectKey: ProjectVaultKeyEnvelope }>(`/projects/manage/${encodeURIComponent(slug)}/vault-key`),
  listSecrets: (slug: string, env: Environment | undefined, offset: number) =>
    request<Page<SecretMeta>>(
      `/projects/${encodeURIComponent(slug)}/secrets?limit=100&offset=${offset}${env ? `&env=${env}` : ""}`,
    ),
  search: (q: string, opts: { project?: string; env?: Environment } = {}) =>
    request<Page<SecretMeta>>(
      `/search?q=${encodeURIComponent(q)}&limit=20${opts.project ? `&project=${encodeURIComponent(opts.project)}` : ""}${opts.env ? `&environment=${opts.env}` : ""}`,
    ),
  reveal: (secretId: string) =>
    request<{ projectId: string; keyName: string; encryptionMode?: "backend" | "client"; encryptedValue?: EncryptedSecretValue }>(
      `/secrets/${encodeURIComponent(secretId)}/reveal`,
    ),
  createSecret: (slug: string, payload: Record<string, unknown>) =>
    request<SecretMeta>(`/projects/${encodeURIComponent(slug)}/secrets`, { method: "POST", body: JSON.stringify(payload) }),
  trackCopy: (projectId: string, secretId: string) =>
    request<{ ok: boolean }>("/audit/copy", { method: "POST", body: JSON.stringify({ projectId, secretId }) }).catch(() => undefined),
};
