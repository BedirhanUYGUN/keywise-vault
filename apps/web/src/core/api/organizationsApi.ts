import type { Invite, InviteCreateResult, OrganizationSummary } from "../types";
import { request } from "./http";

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

export type InviteAcceptResult = {
  projectId?: string | null;
  projectName?: string | null;
  teamName?: string | null;
  pendingVerification?: boolean;
  role: string;
};

/** Mevcut hesapla davet kabul et (kayit olmadan, oturum acikken). */
export function acceptOrganizationInvite(code: string) {
  return request<InviteAcceptResult>("/organizations/invites/accept", {
    method: "POST",
    body: { code },
  });
}

/** Davet baglantisini e-posta ile gonder; kod elle paylasilmaz. */
export function sendOrganizationInviteEmail(params: {
  projectId: string;
  email: string;
  expiresInHours?: number;
}) {
  return request<{ sent: boolean; email: string }>(
    `/organizations/${params.projectId}/invites/email`,
    {
      method: "POST",
      body: { email: params.email, expiresInHours: params.expiresInHours },
    },
  );
}
