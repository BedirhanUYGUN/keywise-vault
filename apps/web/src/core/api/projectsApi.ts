import type {
  Environment,
  Project,
  ProjectDetail,
  ProjectMemberOut,
  ProjectOperationPermissions,
  Role,
  ServiceTokenCreateResult,
  ServiceTokenInfo,
} from "../types";
import { request } from "./http";

export type ProjectSummary = Project & {
  /** Liste id'si slug'dir; yonetim endpoint'leri UUID bekler. */
  managementId?: string;
  description?: string;
  environmentCounts?: Partial<Record<Environment, number>>;
  updatedAt?: string;
  keyCount: number;
  prodAccess: boolean;
  readEnvironments?: Environment[] | null;
  editEnvironments?: Environment[] | null;
  canEditProject?: boolean | null;
  canTrashProject?: boolean | null;
  exportEnvironments?: Environment[] | null;
  /**
   * Proje anahtari bu kullanici icin sarilmis mi. Zero-knowledge mimaride
   * sarilmadan hicbir sir cozulemez; eski yanitlarda alan yoksa true sayilir.
   */
  vaultKeyReady?: boolean;
  /** Anahtar bekleyen uye sayisi; yalnizca projeyi yoneten kisi icin dolu. */
  pendingVaultKeys?: number;
};

export type ImportCommitResponse = {
  projectId: string;
  environment: Environment;
  inserted: number;
  updated: number;
  /** Zaten var olan (409 cakisma) ve bilincli atlanan key sayisi. */
  skipped: number;
  /** Gercek hatayla (network/encryption/validation) eklenemeyen key sayisi. */
  failed: number;
  total: number;
};

export function fetchProjects() {
  return request<ProjectSummary[]>("/projects");
}

export function fetchProjectDetails() {
  return request<ProjectDetail[]>("/projects/manage");
}

export function createProject(params: { name: string; slug: string; description: string; tags: string[] }) {
  return request<ProjectDetail>("/projects/manage", {
    method: "POST",
    body: params,
  });
}

export function updateProject(params: { projectId: string; name?: string; description?: string; tags?: string[] }) {
  const { projectId, ...body } = params;
  return request<ProjectDetail>(`/projects/manage/${projectId}`, {
    method: "PATCH",
    body,
  });
}

export function deleteProject(projectId: string) {
  return request<void>(`/projects/manage/${projectId}`, { method: "DELETE" });
}

export function addProjectMember(params: { projectId: string; userId: string; role: Role }) {
  return request<ProjectMemberOut>(`/projects/manage/${params.projectId}/members`, {
    method: "POST",
    body: { userId: params.userId, role: params.role },
  });
}

export function removeProjectMember(params: { projectId: string; userId: string }) {
  return request<void>(`/projects/manage/${params.projectId}/members/${params.userId}`, {
    method: "DELETE",
  });
}

export function updateProjectMemberRole(params: { projectId: string; userId: string; role: Role }) {
  return request<ProjectMemberOut>(`/projects/manage/${params.projectId}/members/${params.userId}`, {
    method: "PATCH",
    body: { role: params.role },
  });
}

export function updateProjectMemberPermissions({ projectId, userId, permissions }: {
  projectId: string;
  userId: string;
  permissions: ProjectOperationPermissions;
}) {
  return request<void>(`/projects/manage/${projectId}/members/${userId}/project-permissions`, {
    method: "PUT",
    body: permissions,
  });
}

export function updateEnvironmentAccess(params: {
  projectId: string;
  userId: string;
  environment: Environment;
  canRead: boolean;
  canExport: boolean;
}) {
  return request<{ ok: boolean }>(`/projects/manage/${params.projectId}/access`, {
    method: "POST",
    body: {
      userId: params.userId,
      environment: params.environment,
      canRead: params.canRead,
      canExport: params.canExport,
    },
  });
}

export function fetchServiceTokens(projectId: string) {
  return request<ServiceTokenInfo[]>(`/projects/manage/${projectId}/service-tokens`);
}

export function createServiceToken(params: { projectId: string; name: string }) {
  return request<ServiceTokenCreateResult>(`/projects/manage/${params.projectId}/service-tokens`, {
    method: "POST",
    body: { name: params.name },
  });
}

export function revokeServiceToken(params: { projectId: string; tokenId: string }) {
  return request<void>(`/projects/manage/${params.projectId}/service-tokens/${params.tokenId}`, {
    method: "DELETE",
  });
}
