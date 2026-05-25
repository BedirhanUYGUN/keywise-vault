import type {
  Assignment,
  AuditEvent,
  DashboardStats,
  Environment,
  Invite,
  InviteCreateResult,
  ManagedUser,
  OrganizationSummary,
  PaginatedResponse,
  Project,
  ProjectDetail,
  ProjectMemberOut,
  Role,
  Secret,
  SecretType,
  SecretVersion,
  ServiceTokenCreateResult,
  ServiceTokenInfo,
  SessionInfo,
  User,
  UserPreferences,
} from "../types";
import { isTauriRuntime } from "../platform/runtime";
import {
  clearStoredTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
  setStoredTokens,
} from "../platform/tokenStorage";

const DEFAULT_API_BASE_URL = import.meta.env.DEV ? "http://localhost:4000" : "/api";
const RAW_API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? DEFAULT_API_BASE_URL;
const API_BASE_URL = RAW_API_BASE_URL.startsWith("/") || RAW_API_BASE_URL.startsWith("http://") || RAW_API_BASE_URL.startsWith("https://")
  ? RAW_API_BASE_URL
  : `https://${RAW_API_BASE_URL}`;

const SUPABASE_AUTH_ENABLED = String(import.meta.env.VITE_SUPABASE_AUTH_ENABLED ?? "false").toLowerCase() === "true";
const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const SUPABASE_ANON_KEY = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

const DESKTOP_ALLOWED_API_ORIGINS = new Set(
  String(import.meta.env.VITE_ALLOWED_API_ORIGINS ?? "http://localhost:4000,https://localhost:4000")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean),
);

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  query?: Record<string, string | undefined>;
  body?: unknown;
  responseType?: "json" | "text";
  skipAuthRefresh?: boolean;
  _isRetry?: boolean;
  signal?: AbortSignal;
};

export class ApiError extends Error {
  status: number;
  code?: string;
  requestId?: string;

  constructor(message: string, options: { status: number; code?: string; requestId?: string }) {
    super(formatErrorMessage(message, options.requestId));
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
  }
}

export type ClientErrorReport = {
  message: string;
  source: "api" | "render" | "runtime";
  path?: string;
  requestId?: string;
  componentStack?: string;
  metadata?: Record<string, unknown>;
};

export type ProjectSummary = Project & { keyCount: number; prodAccess: boolean };

export type ImportPreviewResponse = {
  heading: string | null;
  totalPairs: number;
  skipped: number;
  preview: Array<{ key: string; value: string }>;
};

export type ImportCommitResponse = {
  projectId: string;
  environment: Environment;
  inserted: number;
  updated: number;
  skipped: number;
  total: number;
};

export type SecretMutationPayload = {
  name: string;
  provider: string;
  type: SecretType;
  environment: Environment;
  keyName: string;
  value: string;
  tags: string[];
  notes: string;
};

export type RegisterPurpose = "personal" | "organization";
export type RegisterOrganizationMode = "create" | "join";

export type RegisterRequestPayload = {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  purpose: RegisterPurpose;
  organizationMode: RegisterOrganizationMode;
  organizationName?: string;
  inviteCode?: string;
};

export type RegisterResponse = {
  userId: string;
  name: string;
  email: string;
  role: Role;
  projectId: string;
  projectName: string;
  membershipRole: Role;
  inviteCode: string | null;
};

type MeResponse = {
  id: string;
  email: string;
  name: string;
  role: Role;
  assignments: Assignment[];
  preferences: UserPreferences;
};

type AuthTokensResponse = {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresAt: string;
};

type BootstrapSessionResponse = {
  authenticated: boolean;
  user: MeResponse | null;
  tokens: AuthTokensResponse | null;
};

let bootstrapSessionPromise: Promise<BootstrapSessionResponse> | null = null;

function assertDesktopApiUrlAllowed() {
  if (!isTauriRuntime()) {
    return;
  }

  if (API_BASE_URL.startsWith("/")) {
    return;
  }

  const origin = new URL(API_BASE_URL).origin;
  if (!DESKTOP_ALLOWED_API_ORIGINS.has(origin)) {
    throw new Error(`Desktop modunda izin verilmeyen API origin: ${origin}`);
  }
}

assertDesktopApiUrlAllowed();

function setTokens(payload: AuthTokensResponse) {
  return setStoredTokens({ accessToken: payload.accessToken, refreshToken: payload.refreshToken });
}

function ensureSupabaseAuthConfig() {
  if (!SUPABASE_AUTH_ENABLED || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error("Şifre sıfırlama için Supabase auth yapılandırması eksik.");
  }
}

async function supabaseAuthRequest<T>(
  path: string,
  options: { method: "POST" | "PUT"; body?: unknown; accessToken?: string },
) {
  ensureSupabaseAuthConfig();

  const response = await fetch(`${SUPABASE_URL.replace(/\/$/, "")}/auth/v1${path}`, {
    method: options.method,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
      ...(options.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText || `Supabase auth request failed with status ${response.status}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function clearTokens() {
  return clearStoredTokens();
}

function buildUrl(path: string, query?: Record<string, string | undefined>) {
  const isRelative = API_BASE_URL.startsWith("/");
  const url = isRelative
    ? new URL(`${API_BASE_URL}${path}`, window.location.origin)
    : new URL(path, API_BASE_URL);
  if (!query) {
    return isRelative ? url.pathname + url.search : url.toString();
  }
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== "") {
      url.searchParams.set(key, value);
    }
  });
  return isRelative ? url.pathname + url.search : url.toString();
}

function formatErrorMessage(message: string, requestId?: string) {
  if (!requestId) return message;
  return `${message} Hata kodu: ${requestId}`;
}

function getResponseRequestId(response: Response, payload?: { requestId?: unknown }) {
  const payloadRequestId = typeof payload?.requestId === "string" ? payload.requestId : "";
  return payloadRequestId || response.headers.get("X-Request-ID") || undefined;
}

function getPayloadMessage(payload: { detail?: unknown; message?: unknown } | null) {
  if (typeof payload?.detail === "string" && payload.detail.trim() !== "") {
    return payload.detail;
  }
  if (typeof payload?.message === "string" && payload.message.trim() !== "") {
    return payload.message;
  }
  return "";
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const isDesktop = isTauriRuntime();
  const headers: Record<string, string> = {};

  if (options.body) {
    headers["Content-Type"] = "application/json";
  }

  if (isDesktop) {
    const accessToken = await getStoredAccessToken();
    if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
  }

  const response = await fetch(buildUrl(path, options.query), {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
    ...(isDesktop ? {} : { credentials: "include" as RequestCredentials }),
  });

  if (response.status === 401 && !options._isRetry && !options.skipAuthRefresh) {
    try {
      await refreshSession();
      return request<T>(path, { ...options, _isRetry: true });
    } catch {
      // refresh failed - fall through to throw the original 401 error below
    }
  }

  if (!response.ok) {
    const contentType = response.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      const payload = (await response.json().catch(() => null)) as {
        detail?: unknown;
        message?: unknown;
        code?: unknown;
        requestId?: unknown;
      } | null;
      const requestId = getResponseRequestId(response, payload ?? undefined);
      const code = typeof payload?.code === "string" ? payload.code : undefined;
      const message = getPayloadMessage(payload);
      if (message) {
        throw new ApiError(message, { status: response.status, code, requestId });
      }

      const fallback = payload ? JSON.stringify(payload) : "";
      throw new ApiError(fallback || `İstek başarısız oldu (HTTP ${response.status})`, {
        status: response.status,
        code,
        requestId,
      });
    }

    const errorText = await response.text();
    throw new ApiError(errorText || `İstek başarısız oldu (HTTP ${response.status})`, {
      status: response.status,
      requestId: getResponseRequestId(response),
    });
  }

  if (options.responseType === "text") {
    return (await response.text()) as T;
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function reportClientError(payload: ClientErrorReport) {
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (isTauriRuntime()) {
      const accessToken = await getStoredAccessToken();
      if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
    }

    await fetch(buildUrl("/client-errors"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        message: payload.message.slice(0, 500),
        source: payload.source,
        path: payload.path ?? window.location.pathname,
        requestId: payload.requestId,
        componentStack: payload.componentStack,
        metadata: payload.metadata ?? {},
      }),
      ...(isTauriRuntime() ? {} : { credentials: "include" as RequestCredentials }),
    });
  } catch {
    // Client-side error reporting is best-effort and must never break the UI.
  }
}

export async function loginWithCredentials(email: string, password: string) {
  const response = await request<AuthTokensResponse>("/auth/login", {
    method: "POST",
    body: { email, password },
    skipAuthRefresh: true,
  });
  if (isTauriRuntime()) await setTokens(response);
  // Web: server sets httpOnly cookies - no client-side storage needed
}

export function registerWithProfile(payload: RegisterRequestPayload) {
  return request<RegisterResponse>("/auth/register", {
    method: "POST",
    body: payload,
    skipAuthRefresh: true,
  });
}

async function bootstrapSessionRequest() {
  const refreshToken = isTauriRuntime() ? await getStoredRefreshToken() : null;
  const response = await request<BootstrapSessionResponse>("/auth/bootstrap", {
    method: "POST",
    body: refreshToken ? { refreshToken } : undefined,
    skipAuthRefresh: true,
  });

  if (isTauriRuntime()) {
    if (response.authenticated && response.tokens) {
      await setTokens(response.tokens);
    }
    if (!response.authenticated) {
      await clearTokens();
    }
  }

  return response;
}

export function bootstrapSession() {
  if (!bootstrapSessionPromise) {
    bootstrapSessionPromise = bootstrapSessionRequest().finally(() => {
      bootstrapSessionPromise = null;
    });
  }
  return bootstrapSessionPromise;
}

export async function refreshSession() {
  if (isTauriRuntime()) {
    const refreshToken = await getStoredRefreshToken();
    if (!refreshToken) throw new Error("No refresh token");
    const response = await request<AuthTokensResponse>("/auth/refresh", {
      method: "POST",
      body: { refreshToken },
      skipAuthRefresh: true,
    });
    await setTokens(response);
  } else {
    // Web: refresh cookie sent automatically
    await request<AuthTokensResponse>("/auth/refresh", {
      method: "POST",
      body: {},
      skipAuthRefresh: true,
    });
  }
}

export async function logoutSession() {
  if (isTauriRuntime()) {
    const refreshToken = await getStoredRefreshToken();
    if (refreshToken) {
      await request<{ message: string }>("/auth/logout", {
        method: "POST",
        body: { refreshToken },
      });
    }
    await clearTokens();
  } else {
    // Web: server clears httpOnly cookies
    await request<{ message: string }>("/auth/logout", {
      method: "POST",
      body: {},
    });
  }
}

export async function fetchMe(): Promise<User> {
  const response = await request<MeResponse>("/me");
  return {
    id: response.id,
    email: response.email,
    name: response.name,
    role: response.role,
    assignments: response.assignments,
    preferences: response.preferences ?? {},
  };
}

export async function updatePreferences(params: UserPreferences): Promise<User> {
  const response = await request<MeResponse>("/me/preferences", {
    method: "PATCH",
    body: params,
  });
  return {
    id: response.id,
    email: response.email,
    name: response.name,
    role: response.role,
    assignments: response.assignments,
    preferences: response.preferences ?? {},
  };
}

export async function updateProfile(params: { displayName: string }): Promise<User> {
  const response = await request<MeResponse>("/me/profile", {
    method: "PATCH",
    body: params,
  });
  return {
    id: response.id,
    email: response.email,
    name: response.name,
    role: response.role,
    assignments: response.assignments,
    preferences: response.preferences ?? {},
  };
}

export function fetchSessions() {
  return request<SessionInfo[]>("/me/sessions");
}

export function revokeSession(sessionId: string) {
  return request<{ ok: boolean }>(`/me/sessions/${sessionId}`, { method: "DELETE" });
}

export function revokeAllSessions() {
  return request<{ revokedCount: number }>("/me/sessions", { method: "DELETE" });
}

export function fetchProjects() {
  return request<ProjectSummary[]>("/projects");
}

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

export function revealSecretValue(params: { secretId: string; reason: string }) {
  return request<{ secretId: string; projectId: string; keyName: string; value: string }>(`/secrets/${params.secretId}/reveal`, {
    query: { reason: params.reason },
  });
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

export function fetchAudit(params: {
  action?: string;
  projectId?: string;
  userEmail?: string;
  from?: string;
  to?: string;
}) {
  return request<AuditEvent[]>("/audit", {
    query: {
      action: params.action,
      projectId: params.projectId,
      userEmail: params.userEmail,
      from: params.from,
      to: params.to,
    },
  });
}

export function previewImport(content: string) {
  return request<ImportPreviewResponse>("/imports/preview", {
    method: "POST",
    body: { content },
  });
}

export function commitImport(params: {
  projectId: string;
  environment: Environment;
  content: string;
  provider: string;
  type: SecretType;
  conflictStrategy: "skip" | "overwrite";
  tags: string[];
}) {
  return request<ImportCommitResponse>("/imports/commit", {
    method: "POST",
    body: {
      projectId: params.projectId,
      environment: params.environment,
      content: params.content,
      provider: params.provider,
      type: params.type,
      conflictStrategy: params.conflictStrategy,
      tags: params.tags,
    },
  });
}

export function exportProject(params: { projectId: string; env: Environment; format: "env" | "json"; tag?: string; reason: string }) {
  return request<string>(`/exports/${params.projectId}`, {
    responseType: "text",
    query: {
      env: params.env,
      format: params.format,
      tag: params.tag,
      reason: params.reason,
    },
  });
}

export function exportProjectAllEnvs(params: { projectId: string; format: "env" | "json"; tag?: string; reason: string }) {
  return request<string>(`/exports/${params.projectId}/all`, {
    responseType: "text",
    query: {
      format: params.format,
      tag: params.tag,
      reason: params.reason,
    },
  });
}

// ---------------------------------------------------------------------------
// User Management (admin only)
// ---------------------------------------------------------------------------

export function fetchUsers() {
  return request<ManagedUser[]>("/users");
}

export function createUser(params: { email: string; displayName: string; role: Role; password: string }) {
  return request<ManagedUser>("/users", {
    method: "POST",
    body: params,
  });
}

export function updateUser(params: { userId: string; displayName?: string; role?: Role; isActive?: boolean; password?: string }) {
  const { userId, ...body } = params;
  return request<ManagedUser>(`/users/${userId}`, {
    method: "PATCH",
    body,
  });
}

// ---------------------------------------------------------------------------
// Project Management (admin only)
// ---------------------------------------------------------------------------

export function fetchProjectDetails() {
  return request<ProjectDetail[]>("/projects/manage");
}

export function createProject(params: { name: string; slug: string; description: string; tags: string[] }) {
  return request<ProjectDetail>("/projects/manage", {
    method: "POST",
    body: params,
  });
}

export function updateProject(params: { projectId: string; name?: string; description?: string; tags?: string[] }) {
  const { projectId, ...body } = params;
  return request<ProjectDetail>(`/projects/manage/${projectId}`, {
    method: "PATCH",
    body,
  });
}

export function deleteProject(projectId: string) {
  return request<void>(`/projects/manage/${projectId}`, { method: "DELETE" });
}

export function addProjectMember(params: { projectId: string; userId: string; role: Role }) {
  return request<ProjectMemberOut>(`/projects/manage/${params.projectId}/members`, {
    method: "POST",
    body: { userId: params.userId, role: params.role },
  });
}

export function removeProjectMember(params: { projectId: string; userId: string }) {
  return request<void>(`/projects/manage/${params.projectId}/members/${params.userId}`, {
    method: "DELETE",
  });
}

export function updateEnvironmentAccess(params: {
  projectId: string;
  userId: string;
  environment: Environment;
  canRead: boolean;
  canExport: boolean;
}) {
  return request<{ ok: boolean }>(`/projects/manage/${params.projectId}/access`, {
    method: "POST",
    body: {
      userId: params.userId,
      environment: params.environment,
      canRead: params.canRead,
      canExport: params.canExport,
    },
  });
}

export function fetchServiceTokens(projectId: string) {
  return request<ServiceTokenInfo[]>(`/projects/manage/${projectId}/service-tokens`);
}

export function createServiceToken(params: { projectId: string; name: string }) {
  return request<ServiceTokenCreateResult>(`/projects/manage/${params.projectId}/service-tokens`, {
    method: "POST",
    body: { name: params.name },
  });
}

export function revokeServiceToken(params: { projectId: string; tokenId: string }) {
  return request<void>(`/projects/manage/${params.projectId}/service-tokens/${params.tokenId}`, {
    method: "DELETE",
  });
}

export function updateProjectMemberRole(params: { projectId: string; userId: string; role: Role }) {
  return request<ProjectMemberOut>(`/projects/manage/${params.projectId}/members/${params.userId}`, {
    method: "PATCH",
    body: { role: params.role },
  });
}

// ---------------------------------------------------------------------------
// Organization (project-admin scoped)
// ---------------------------------------------------------------------------

export function fetchManagedOrganizations() {
  return request<OrganizationSummary[]>("/organizations/managed");
}

export function fetchOrganizationInvites(projectId: string) {
  return request<Invite[]>(`/organizations/${projectId}/invites`);
}

export function createOrganizationInvite(params: {
  projectId: string;
  expiresInHours?: number;
  maxUses?: number;
}) {
  return request<InviteCreateResult>(`/organizations/${params.projectId}/invites`, {
    method: "POST",
    body: {
      expiresInHours: params.expiresInHours,
      maxUses: params.maxUses,
    },
  });
}

export function rotateOrganizationInvite(params: {
  projectId: string;
  expiresInHours?: number;
  maxUses?: number;
}) {
  return request<InviteCreateResult>(`/organizations/${params.projectId}/invites/rotate`, {
    method: "POST",
    body: {
      expiresInHours: params.expiresInHours,
      maxUses: params.maxUses,
    },
  });
}

export function revokeOrganizationInvite(params: { projectId: string; inviteId: string }) {
  return request<void>(`/organizations/${params.projectId}/invites/${params.inviteId}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export function fetchDashboardStats() {
  return request<DashboardStats>("/dashboard/stats");
}

// ---------------------------------------------------------------------------
// Password Change (self-service)
// ---------------------------------------------------------------------------

export function changePassword(params: { currentPassword: string; newPassword: string }) {
  return request<{ ok: boolean }>("/me/password", {
    method: "PATCH",
    body: params,
  });
}

export function requestPasswordReset(params: { email: string; redirectTo: string }) {
  if (SUPABASE_AUTH_ENABLED) {
    return supabaseAuthRequest<{ message?: string }>("/recover", {
      method: "POST",
      body: {
        email: params.email,
        redirect_to: params.redirectTo,
      },
    });
  }
  return request<{ message: string }>("/auth/forgot-password", {
    method: "POST",
    body: { email: params.email },
  });
}

export function updatePasswordFromRecovery(params: { accessToken: string; password: string }) {
  if (SUPABASE_AUTH_ENABLED) {
    return supabaseAuthRequest<{ id: string }>("/user", {
      method: "PUT",
      accessToken: params.accessToken,
      body: { password: params.password },
    });
  }
  return request<{ message: string }>("/auth/reset-password", {
    method: "POST",
    body: { token: params.accessToken, newPassword: params.password },
  });
}
