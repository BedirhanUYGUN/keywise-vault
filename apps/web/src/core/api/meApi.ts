import type { Assignment, Role, SessionInfo, User, UserPreferences } from "../types";
import { request } from "./http";

type MeResponse = {
  id: string;
  email: string;
  name: string;
  role: Role;
  assignments: Assignment[];
  preferences: UserPreferences;
};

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
  return request<RecentActivityEvent[]>("/me/activity", {
    query,
    skipAuthRefresh: true,
  });
}
