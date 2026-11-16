import type { EncryptedSecretValue, Environment, ProjectVaultKeyEnvelope, SecretContext } from "@keywise/crypto";
import { readConfig } from "./config.js";
import { loadSession, updateTokens } from "./session.js";

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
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
  encryptedValue?: EncryptedSecretValue | null;
  updatedAt: string;
  tags: string[];
  /** "Nerede kullaniliyor" isaretcisi (runbook/dosya yolu); gizli deger degil. */
  sourceRef?: string | null;
  context?: SecretContext;
};

export type SecretSearchOptions = {
  project?: string;
  env?: Environment;
  provider?: string;
  type?: string;
  host?: string;
  permission?: string;
  resource?: string;
  offset?: number;
};
type Page<T> = { items: T[]; total: number; hasMore: boolean };
type Tokens = { accessToken: string; refreshToken: string };

export type ApiCapabilities = {
  secretContext: boolean;
  secretContextFilters: boolean;
  secretIdSearch: boolean;
  projectVaultKeyInitialization?: boolean;
  companyVaultProvisioning?: boolean;
  environmentExportPermissions?: boolean;
};

type AdminRecipient = { userId: string; publicKey: JsonWebKey };
type FirstCompanyVault = {
  creatorPublicKey: JsonWebKey;
  adminEnvelopes: (AdminRecipient & { encryptedProjectKey: ProjectVaultKeyEnvelope })[];
};

const LEGACY_CAPABILITIES: ApiCapabilities = { secretContext: false, secretContextFilters: false, secretIdSearch: false };
const UPGRADE_MESSAGE = "Keywise API güncellemesi gerekiyor. Kayıt bağlamı ve sunucu filtreleri için güncel API ile 0021 migration gereklidir.";

function upgradeRequired(): never {
  throw new ApiError(UPGRADE_MESSAGE, 426);
}

async function assertBulkExportSupported(): Promise<void> {
  if ((await capabilities()).environmentExportPermissions === true) return;
  if ((await api.me()).accountType === "personal") return;
  throw new ApiError("Toplu dışa aktarma izinleri için Keywise API güncellemesi gerekli.", 426);
}

/** Probe afresh: a running API may be upgraded without restarting this client. */
async function capabilities(): Promise<ApiCapabilities> {
  try {
    const value = await request<ApiCapabilities>("/me/capabilities");
    if (!value || [value.secretContext, value.secretContextFilters, value.secretIdSearch].some((flag) => typeof flag !== "boolean")) {
      throw new Error("Invalid capability response");
    }
    return value;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { ...LEGACY_CAPABILITIES };
    throw new ApiError("API özellikleri doğrulanamadı. Bağlantıyı ve oturumu kontrol edip yeniden deneyin.", error instanceof ApiError ? error.status : 503);
  }
}

async function secretMutation(path: string, method: "POST" | "PATCH", payload: Record<string, unknown>): Promise<SecretMeta> {
  try {
    return await request<SecretMeta>(path, { method, body: JSON.stringify(payload) });
  } catch (error) {
    // Never retry an uncertain write or reflect raw transport/validation values.
    if (error instanceof ApiError) throw new ApiError(`Kayıt işlemi tamamlanamadı (HTTP ${error.status}).`, error.status);
    throw new ApiError("Kayıt sonucu doğrulanamadı. Yeniden kaydetmeden önce kayıt listesini kontrol edin.", 503);
  }
}

async function createSecret(slug: string, payload: Record<string, unknown>, options: { contextIsAutomatic?: boolean } = {}): Promise<SecretMeta> {
  const { context, ...withoutContext } = payload;
  let body = withoutContext;
  if (context !== undefined && (typeof context !== "object" || context === null || Array.isArray(context))) {
    throw new ApiError("Kayıt bağlamı geçerli bir JSON nesnesi olmalıdır.", 422);
  }
  if (context && Object.keys(context).length) {
    if ((await capabilities()).secretContext) body = { ...withoutContext, context };
    else if (!options.contextIsAutomatic || !onlyAutomaticContext(context)) upgradeRequired();
  }
  return secretMutation(`/projects/${encodeURIComponent(slug)}/secrets`, "POST", body);
}

function onlyAutomaticContext(context: object): boolean {
  const emptyAllowed = new Set(["description", "permissions", "resource", "hostedProjects"]);
  return Object.entries(context).every(([key, value]) => key === "host" || key === "serverName"
    || (emptyAllowed.has(key) && (value === undefined || value === "" || (Array.isArray(value) && value.length === 0))));
}

function retryDelay(header: string | null, attempt: number): number {
  if (header) {
    const seconds = /^\d+(?:\.\d+)?$/.test(header.trim()) ? Number(header) : NaN;
    const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
    if (Number.isFinite(milliseconds)) return Math.max(250, milliseconds);
  }
  return 250 * 2 ** attempt;
}

function waitForRetry(milliseconds: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("İstek iptal edildi.", "AbortError"));
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException("İstek iptal edildi.", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

async function raw<T>(path: string, init: RequestInit & { auth?: boolean } = {}, rateAttempt = 0): Promise<T> {
  const { apiUrl } = readConfig();
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(init.headers as Record<string, string>) };
  if (init.auth !== false) {
    const s = loadSession();
    if (!s) throw new ApiError("Oturum yok. Once `kw login` calistirin.", 401);
    headers.Authorization = `Bearer ${s.accessToken}`;
  }
  const res = await fetch(apiUrl + path, { ...init, headers });
  if (res.status === 429) {
    const delay = retryDelay(res.headers.get("Retry-After"), rateAttempt);
    await res.body?.cancel();
    const method = (init.method ?? "GET").toUpperCase();
    if ((method === "GET" || method === "HEAD") && rateAttempt < 2 && delay <= 5000) {
      await waitForRetry(delay, init.signal);
      return raw<T>(path, init, rateAttempt + 1);
    }
    // A proxy or application error body can contain reflected input. Never
    // return it, and never automatically replay uncertain secret mutations.
    throw new ApiError("Sunucu yoğun. Bir süre bekleyip yeniden deneyin; yazma işlemini tekrar göndermeden önce kayıt listesini kontrol edin.", 429);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      // A legacy proxy may return HTML/plain 404. Keep its HTTP status without
      // exposing the body; malformed successful responses remain failures.
      if (res.ok) throw new ApiError("API yanıtının biçimi geçersiz.", 502);
    }
  }
  if (!res.ok) {
    const detail = (body as { detail?: unknown })?.detail;
    const msg = typeof detail === "string" ? detail : (detail as { message?: string })?.message ?? `HTTP ${res.status}`;
    const code = (body as { code?: unknown })?.code;
    throw new ApiError(msg, res.status, typeof code === "string" ? code : undefined);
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
  capabilities,
  login: (email: string, authKey: string) =>
    raw<Tokens>("/auth/login", { method: "POST", body: JSON.stringify({ email, password: authKey }), auth: false }),
  me: () => request<{ id: string; email: string; name: string; accountType?: "personal" | "company" }>("/me"),
  vaultProfile: () =>
    request<{
      configured: boolean;
      publicKey?: JsonWebKey;
      encryptedPrivateKey?: { scheme: string; algorithm: string; nonce: string; ciphertext: string };
      kdf?: { name: "PBKDF2-SHA-256"; iterations: number; salt: string };
      recoveryEnvelope?: unknown;
    }>("/me/vault-profile"),
  projects: () => request<Project[]>("/projects"),
  projectVaultInitialization: (slug: string) =>
    request<AdminRecipient[]>(`/projects/manage/${encodeURIComponent(slug)}/vault-initialization`),
  saveProjectVaultKey: (slug: string, userId: string, encryptedProjectKey: unknown, company?: FirstCompanyVault) =>
    request<{ encryptedProjectKey: ProjectVaultKeyEnvelope }>(
      `/projects/manage/${encodeURIComponent(slug)}/vault-keys/${encodeURIComponent(userId)}`,
      { method: "PUT", body: JSON.stringify({ encryptedProjectKey, ...company }) },
    ),
  createProject: (payload: { slug: string; name: string; description?: string; tags?: string[] }) =>
    request<{ id: string; slug: string; name: string }>("/projects/manage", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  renameProject: (slug: string, name: string) =>
    request<{ slug: string; name: string }>(`/projects/manage/${encodeURIComponent(slug)}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),
  projectVaultKey: (slug: string) =>
    request<{ encryptedProjectKey: ProjectVaultKeyEnvelope }>(`/projects/manage/${encodeURIComponent(slug)}/vault-key`),
  assertBulkExportSupported,
  listSecrets: (slug: string, env: Environment | undefined, offset: number, forExport = false) =>
    request<Page<SecretMeta>>(
      `/projects/${encodeURIComponent(slug)}/secrets?limit=100&offset=${offset}${env ? `&env=${env}` : ""}${forExport ? "&forExport=true" : ""}`,
    ),
  search: async (q: string, opts: SecretSearchOptions = {}) => {
    if ([opts.host, opts.permission, opts.resource].some((filter) => filter?.trim())) {
      if (!(await capabilities()).secretContextFilters) upgradeRequired();
    }
    return request<Page<SecretMeta>>(
      `/search?${new URLSearchParams(Object.entries({
        q, limit: "100", offset: String(opts.offset ?? 0), project: opts.project,
        environment: opts.env, provider: opts.provider, type: opts.type,
        host: opts.host, permission: opts.permission, resource: opts.resource,
      }).filter((entry): entry is [string, string] => entry[1] !== undefined)).toString()}`,
    );
  },
  reveal: (secretId: string) =>
    request<{ projectId: string; keyName: string; encryptionMode?: "backend" | "client"; encryptedValue?: EncryptedSecretValue }>(
      `/secrets/${encodeURIComponent(secretId)}/reveal`,
    ),
  createSecret,
  updateSecretContext: async (secretId: string, context: SecretContext) => {
    if (!(await capabilities()).secretContext) upgradeRequired();
    return secretMutation(`/secrets/${encodeURIComponent(secretId)}`, "PATCH", { context });
  },
  trackCopy: (projectId: string, secretId: string) =>
    request<{ ok: boolean }>("/audit/copy", { method: "POST", body: JSON.stringify({ projectId, secretId }) }).catch(() => undefined),
};
