import type { SecretContext } from "@keywise/crypto";
export type { SecretContext } from "@keywise/crypto";

export type Role = "admin" | "member" | "viewer";

export type AccountType = "personal" | "company";
export type CompanyRole = "admin" | "member";

export type Environment = "local" | "dev" | "prod";

export type SecretType = string;

export type EncryptedSecretValue = {
  scheme: "zkn-v1";
  algorithm: "AES-256-GCM";
  nonce: string;
  ciphertext: string;
};

export type Project = {
  id: string;
  name: string;
  tags: string[];
};

export type Assignment = {
  projectId: string;
  prodAccess: boolean;
  /** Bu projedeki rol. Eski oturum payload'larinda bulunmayabilir. */
  role?: Role;
};

export type UserPreferences = {
  maskValues?: boolean;
  clipboardSeconds?: number;
};

export type User = {
  id: string;
  email: string;
  name: string;
  /** Eski oturum payload'larinda bulunmayabilir; yoklugu "personal" sayilir. */
  accountType?: AccountType;
  companyRole?: CompanyRole | null;
  /** Kiraci kimligi. Eski payload'larda yok. */
  organizationId?: string | null;
  /** Organizasyon sahibi mi: org ayarlari, kullanici yonetimi, denetim kaydi. */
  isOwner?: boolean;
  assignments: Assignment[];
  preferences: UserPreferences;
};

/** Kullanicinin belirli bir projedeki rolu (yoksa uye degildir). */
export function projectRoleOf(user: User, projectId: string): Role | undefined {
  return user.assignments.find((a) => a.projectId === projectId)?.role;
}

export type Secret = {
  id: string;
  projectId: string;
  name: string;
  provider: string;
  type: SecretType;
  environment: Environment;
  keyName: string;
  version: number;
  valueMasked: string;
  encryptionMode: "backend" | "client";
  encryptedValue?: EncryptedSecretValue | null;
  updatedAt: string;
  tags: string[];
  notes: string;
  /** "Nerede kullaniliyor" isaretcisi (runbook/dosya yolu); gizli deger degil. */
  sourceRef?: string | null;
  /** Agentlarin arama/ayirt etme icin gorebildigi, gizli deger icermeyen bilgiler. */
  context?: SecretContext;
  updatedByName: string | null;
  lastCopiedAt: string | null;
};

export type PaginatedResponse<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
};

export type SecretVersion = {
  version: number;
  maskedValue: string;
  createdAt: string;
  createdByName: string | null;
  isCurrent: boolean;
};

export type SessionInfo = {
  id: string;
  isCurrent?: boolean;
  sessionLabel: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
};

export type ServiceTokenInfo = {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  tokenPreview: string;
};

export type ServiceTokenCreateResult = ServiceTokenInfo & {
  token: string;
};

export type ManagedUser = {
  companyRole?: CompanyRole | null;
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  createdAt: string;
};

export type ProjectDetail = {
  id: string;
  slug: string;
  name: string;
  description: string;
  tags: string[];
  members: ProjectMemberOut[];
};

export type ProjectOperationPermissions = {
  canEditProject: boolean;
  canTrashProject: boolean;
};

export type ProjectMemberOut = Partial<ProjectOperationPermissions> & {
  userId: string;
  email: string;
  displayName: string;
  role: Role;
  /** Returned by the project management list. Older servers may omit it. */
  environmentAccess?: MemberEnvironmentAccess[];
};

export type MemberEnvironmentAccess = {
  environment: Environment;
  canRead: boolean;
  canExport: boolean;
};

export type OrganizationSummary = {
  projectId: string;
  projectName: string;
  memberCount: number;
};

export type Invite = {
  id: string;
  projectId: string;
  isActive: boolean;
  maxUses: number;
  usedCount: number;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  codePreview: string;
};

export type InviteCreateResult = Invite & { code: string };

export type AuditAction =
  | "secret_created"
  | "secret_updated"
  | "secret_deleted"
  | "secret_copied"
  | "secret_exported"
  | "secret_revealed"
  | "secret_restored"
  | "secret_trashed"
  | "secret_restored_from_trash"
  | "secret_purged"
  | "invite_created"
  | "invite_rotated"
  | "invite_revoked"
  | "member_joined"
  | "member_added"
  | "member_removed"
  | "member_role_changed"
  | "project_created"
  | "project_updated"
  | "project_deleted"
  | "project_trashed"
  | "project_restored_from_trash"
  | "project_purged"
  | "env_access_changed"
  | "service_token_created"
  | "service_token_revoked"
  | "user_created"
  | "user_updated"
  | "user_disabled"
  | "service_exported"
  | "import_preview"
  | "import_commit";

export type AuditEvent = {
  id: string;
  action: AuditAction;
  actor: string;
  projectId: string;
  secretName: string | null;
  occurredAt: string;
};

