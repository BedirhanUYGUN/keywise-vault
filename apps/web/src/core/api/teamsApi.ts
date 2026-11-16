import type { CompanyRole, Environment, ProjectOperationPermissions } from "../types";
import { request } from "./http";

export type TeamEnvironmentGrant = {
  environment: Environment;
  level: "read" | "edit";
  canExport: boolean;
};
export type Team = {
  id: string;
  name: string;
  memberIds: string[];
  grants: (TeamEnvironmentGrant & { projectId: string })[];
  projectPermissions?: (ProjectOperationPermissions & { projectId: string })[];
};
export type TeamDirectory = {
  teams: Team[];
  people: { id: string; name: string; email: string; isActive: boolean; companyRole: CompanyRole }[];
  projects: { id: string; slug: string; name: string }[];
};

export type TeamVaultAccess = {
  userId: string;
  displayName: string;
  email: string;
  projectId: string;
  projectName: string;
  vaultConfigured: boolean;
};

export const fetchTeams = () => request<TeamDirectory>("/teams");
export const fetchTeamVaultAccess = (teamId: string) =>
  request<TeamVaultAccess[]>(`/teams/${teamId}/vault-access`);
export const createTeam = (name: string, memberIds: string[]) =>
  request<Team>("/teams", { method: "POST", body: { name, memberIds } });
export const renameTeam = (teamId: string, name: string) =>
  request<void>(`/teams/${teamId}`, { method: "PATCH", body: { name } });
export const removeTeam = (teamId: string) => request<void>(`/teams/${teamId}`, { method: "DELETE" });
export const updatePersonTeams = (userId: string, teamIds: string[]) =>
  request<void>(`/teams/people/${userId}/teams`, { method: "PUT", body: { teamIds } });
export const sendTeamInvite = (teamId: string, email: string) =>
  request<{ sent: boolean; email: string }>(`/teams/${teamId}/invites/email`, { method: "POST", body: { email } });
export const updateTeamMembers = (teamId: string, memberIds: string[]) =>
  request<void>(`/teams/${teamId}/members`, { method: "PUT", body: { memberIds } });
export const updateTeamGrant = (teamId: string, projectId: string, environments: TeamEnvironmentGrant[], projectPermissions?: ProjectOperationPermissions) =>
  request<void>(`/teams/${teamId}/projects/${projectId}`, { method: "PUT", body: { environments, projectPermissions } });
