import type { Environment } from "../types";
import { request } from "./http";

export type TrashEntry = {
  id: string;
  kind: "project" | "secret";
  name: string;
  projectName: string;
  environment: Environment | null;
  requestedBy: string;
  requestedAt: string;
  reviewedAt: string | null;
  status: "pending" | "restored" | "purged";
};

export function fetchTrash() {
  return request<TrashEntry[]>("/trash");
}

export function restoreTrashEntry(id: string) {
  return request<void>(`/trash/${id}/restore`, { method: "POST" });
}

export function purgeTrashEntry(id: string) {
  return request<void>(`/trash/${id}`, { method: "DELETE" });
}
