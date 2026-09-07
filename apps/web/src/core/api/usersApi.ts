import type { ManagedUser } from "../types";
import { request } from "./http";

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
}) {
  const { userId, ...body } = params;
  return request<ManagedUser>(`/users/${userId}`, {
    method: "PATCH",
    body,
  });
}
