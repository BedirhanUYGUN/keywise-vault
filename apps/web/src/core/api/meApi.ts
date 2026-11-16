import type { AccountType, Assignment, CompanyRole, SessionInfo, User, UserPreferences } from "../types";
import { ApiError, request } from "./http";
import type { VaultProfileUpsertPayload } from "./vaultApi";

export type MeResponse = {
  id: string;
  email: string;
  name: string;
  accountType?: AccountType;
  companyRole?: CompanyRole | null;
  organizationId?: string | null;
  isOwner?: boolean;
  assignments: Assignment[];
  preferences: UserPreferences;
};

export type ApiCapabilities = {
  secretContext: boolean;
  secretContextFilters: boolean;
  secretIdSearch: boolean;
  projectVaultKeyInitialization?: boolean;
  companyVaultProvisioning?: boolean;
};

/** No permanent cache: the same API may be upgraded while the tab stays open. */
export async function fetchApiCapabilities(signal?: AbortSignal): Promise<ApiCapabilities> {
  try {
    const result = await request<ApiCapabilities>("/me/capabilities", { signal });
    if (!result || [result.secretContext, result.secretContextFilters, result.secretIdSearch].some((value) => typeof value !== "boolean")) {
      throw new Error("Invalid capability response");
    }
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return { secretContext: false, secretContextFilters: false, secretIdSearch: false };
    }
    throw new ApiError("API özellikleri doğrulanamadı. Bağlantıyı ve oturumu kontrol edip yeniden deneyin.", {
      status: error instanceof ApiError ? error.status : 503,
      code: "API_CAPABILITY_CHECK_FAILED",
    });
  }
}

/**
 * Sunucu `/me` yanitini `User`'a cevirir. Alanlari tek noktada esler ki
 * yeni bir alan eklendiginde (ornegin `accountType`) hand-listing yuzunden
 * sessizce dusurulmesin. accountType eksikse `User.accountType` undefined
 * kalir ve tuketiciler bunu "personal" sayar.
 */
export function mapMeResponse(response: MeResponse): User {
  return {
    id: response.id,
    email: response.email,
    name: response.name,
    accountType: response.accountType,
    companyRole: response.companyRole,
    organizationId: response.organizationId ?? null,
    isOwner: response.isOwner ?? false,
    assignments: response.assignments,
    preferences: response.preferences ?? {},
  };
}

export async function fetchMe(): Promise<User> {
  return mapMeResponse(await request<MeResponse>("/me"));
}

export async function updatePreferences(params: UserPreferences): Promise<User> {
  return mapMeResponse(
    await request<MeResponse>("/me/preferences", {
      method: "PATCH",
      body: params,
    }),
  );
}

export async function updateProfile(params: { displayName: string }): Promise<User> {
  return mapMeResponse(
    await request<MeResponse>("/me/profile", {
      method: "PATCH",
      body: params,
    }),
  );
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

export function changePassword(params: { currentPassword: string; newPassword: string }) {
  return request<{ ok: boolean }>("/me/password", {
    method: "PATCH",
    body: params,
  });
}

/**
 * ADR-009: sifre hash'i ve vault profili TEK istekte degisir. Ikisi ayri
 * giderse yarim guncelleme (yeni sifre + eski sargi) vault'u kilitler.
 * `currentPassword`/`newPassword` turetilmis authKey'lerdir (legacy hesapta
 * currentPassword ham sifre olabilir).
 */
export function changeCredentials(params: {
  currentPassword: string;
  newPassword: string;
  vaultProfile: VaultProfileUpsertPayload;
}) {
  return request<{ ok: boolean }>("/me/credentials", {
    method: "POST",
    body: params,
  });
}

export type RecentActivityEvent = {
  id: string;
  action: string;
  actor: string;
  projectId: string;
  secretName: string;
  occurredAt: string;
};

export function fetchRecentActivity(params: { limit?: number; since?: string } = {}) {
  const query: Record<string, string | undefined> = {};
  if (params.limit) query.limit = String(params.limit);
  if (params.since) query.since = params.since;
  // Bu normal bir authenticated okuma; auth endpoint'i degil. skipAuthRefresh
  // verilirse token suresi dolunca polling sessizce 401'e takilir, refresh
  // tetiklenmez ve AUTH_UNAUTHORIZED_EVENT atilmaz -> feed sonsuza dek olur.
  // http.ts'teki tekil (single-flight) refresh sayesinde refresh firtinasi olmaz.
  return request<RecentActivityEvent[]>("/me/activity", { query });
}

/**
 * Bireysel hesabi ekip hesabina yukseltir (tek yonlu).
 *
 * Bireysel gorunumde ekip ekranlari gizlidir; kullanici birilerini davet etmek
 * istediginde bu gecisi yapar.
 */
export async function upgradeAccountToCompany(): Promise<User> {
  return mapMeResponse(
    await request<MeResponse>("/me/account-type/company", { method: "POST" }),
  );
}

export type QuotaUsage = { used: number; limit: number | null };

export type QuotaSnapshot = {
  plan: string;
  planLabel: string;
  members: QuotaUsage;
  secrets: QuotaUsage;
};

/** Organizasyonun plan kullanimi; `limit` null ise o kaynak sinirsizdir. */
export function fetchQuota() {
  return request<QuotaSnapshot>("/me/quota");
}

/** Sunucunun hesap hakkinda tuttugu her sey (kayit degerleri sifreli). */
export function exportMyData() {
  return request<Record<string, unknown>>("/me/export");
}

/** Hesabi kalici olarak siler; sifre dogrulamasi zorunlu. */
export function deleteMyAccount(password: string) {
  return request<{ deleted: boolean; projects: number; secrets: number }>(
    "/me/account",
    { method: "DELETE", body: { password } },
  );
}
