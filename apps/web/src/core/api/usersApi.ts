import type { CompanyRole, ManagedUser } from "../types";
import { request } from "./http";
import type { AdminVaultPromotion } from "./vaultApi";

export function fetchUsers() {
  return request<ManagedUser[]>("/users");
}

export function createUser(params: { email: string; displayName: string; password: string }) {
  return request<ManagedUser>("/users", {
    method: "POST",
    body: params,
  });
}

export function updateUser(params: {
  userId: string;
  displayName?: string;
  isActive?: boolean;
  password?: string;
  companyRole?: CompanyRole;
  adminVault?: AdminVaultPromotion;
}) {
  const { userId, ...body } = params;
  return request<ManagedUser>(`/users/${userId}`, {
    method: "PATCH",
    body,
  });
}

export function fetchAdminVaultPromotion(userId: string) {
  return request<AdminVaultPromotion>(`/users/${userId}/admin-vault`);
}
