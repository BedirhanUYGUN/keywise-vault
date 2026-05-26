import type { DashboardStats } from "../types";
import { request } from "./http";

export function fetchDashboardStats() {
  return request<DashboardStats>("/dashboard/stats");
}
