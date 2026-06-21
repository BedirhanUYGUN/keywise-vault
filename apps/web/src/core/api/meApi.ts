import type { AccountType, Assignment, Role, SessionInfo, User, UserPreferences } from "../types";
import { request } from "./http";

export type MeResponse = {
  id: string;
  email: string;
  name: string;
  role: Role;
  accountType?: AccountType;
  assignments: Assignment[];
  preferences: UserPreferences;
};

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
    role: response.role,
    accountType: response.accountType,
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
