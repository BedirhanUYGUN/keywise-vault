import type { AccountType, Assignment, Role, UserPreferences } from "../types";
import { request } from "./http";
import type { VaultProfileResponse, VaultProfileUpsertPayload } from "./vaultApi";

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
  accountType?: AccountType;
  organizationId?: string | null;
  isOwner?: boolean;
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

export function clearTokens() {
  return Promise.resolve();
}

export async function loginWithCredentials(email: string, password: string) {
  await request<AuthTokensResponse>("/auth/login", {
    method: "POST",
    body: { email, password },
    skipAuthRefresh: true,
  });
}

export function registerWithProfile(payload: RegisterRequestPayload) {
  return request<RegisterResponse>("/auth/register", {
    method: "POST",
    body: payload,
    skipAuthRefresh: true,
  });
}

async function bootstrapSessionRequest() {
  return request<BootstrapSessionResponse>("/auth/bootstrap", {
    method: "POST",
    skipAuthRefresh: true,
  });
}

export function bootstrapSession() {
  if (!bootstrapSessionPromise) {
    bootstrapSessionPromise = bootstrapSessionRequest().finally(() => {
      bootstrapSessionPromise = null;
    });
  }
  return bootstrapSessionPromise;
}

export async function logoutSession() {
  await request<{ message: string }>("/auth/logout", {
    method: "POST",
    body: {},
  });
}

export function requestPasswordReset(params: { email: string }) {
  return request<{ message: string }>("/auth/forgot-password", {
    method: "POST",
    body: { email: params.email },
  });
}

export function verifyEmail(params: { token: string }) {
  return request<{ message: string }>("/auth/verify-email", {
    method: "POST",
    body: { token: params.token },
    skipAuthRefresh: true,
  });
}

export function resendEmailVerification(params: { email: string }) {
  return request<{ message: string }>("/auth/resend-verification", {
    method: "POST",
    body: { email: params.email },
    skipAuthRefresh: true,
  });
}

export type PasswordResetPrepareResponse = {
  email: string;
  vaultProfile: VaultProfileResponse;
};

/**
 * Sifirlama token'iyla (auth oncesi) mevcut vault profilini getirir; client
 * kurtarma anahtariyla private key'i cozup yeni sifreyle yeniden sarar.
 * Yanit yalnizca sifreli envelope icerir; token sahibi plaintext gormez.
 */
export function prepareResetPassword(params: { token: string }) {
  return request<PasswordResetPrepareResponse>("/auth/reset-password/prepare", {
    method: "POST",
    body: { token: params.token },
    skipAuthRefresh: true,
  });
}

export function updatePasswordFromRecovery(params: {
  accessToken: string;
  password: string;
  vaultProfile?: VaultProfileUpsertPayload;
  discardVault?: boolean;
}) {
  return request<{ message: string }>("/auth/reset-password", {
    method: "POST",
    body: {
      token: params.accessToken,
      newPassword: params.password,
      vaultProfile: params.vaultProfile,
      discardVault: params.discardVault ?? false,
    },
    skipAuthRefresh: true,
  });
}
