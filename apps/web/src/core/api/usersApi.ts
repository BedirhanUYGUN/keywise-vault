import type { ManagedUser, Role } from "../types";
import { request } from "./http";

export function fetchUsers() {
  return request<ManagedUser[]>("/users");
}

export function createUser(params: { email: string; displayName: string; role: Role; password: string }) {
  return request<ManagedUser>("/users", {
    method: "POST",
    body: params,
  });
}

export function updateUser(params: {
  userId: string;
  displayName?: string;
  role?: Role;
  isActive?: boolean;
  password?: string;
}) {
  const { userId, ...body } = params;
  return request<ManagedUser>(`/users/${userId}`, {
    method: "PATCH",
    body,
  });
}
