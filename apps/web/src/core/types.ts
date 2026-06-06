export type Role = "admin" | "member" | "viewer";

export type AccountType = "personal" | "company";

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
};

export type UserPreferences = {
  maskValues?: boolean;
  clipboardSeconds?: number;
};

export type User = {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** Eski oturum payload'larinda bulunmayabilir; yoklugu "personal" sayilir. */
  accountType?: AccountType;
  assignments: Assignment[];
  preferences: UserPreferences;
};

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
  id: string;
  email: string;
  displayName: string;
  role: Role;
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

export type ProjectMemberOut = {
  userId: string;
  email: string;
  displayName: string;
  role: Role;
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

export type DashboardStats = {
  totalSecrets: number;
  totalProjects: number;
  totalMembers: number;
  recentActivity: AuditEvent[];
  secretsByEnvironment: Record<string, number>;
  secretsByProvider: Record<string, number>;
};
