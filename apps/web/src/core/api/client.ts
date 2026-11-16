/**
 * Aggregator: tum domain API modullerini ve HTTP altyapisini re-export eder.
 *
 * Tarihsel olarak tum API fonksiyonlari bu dosyada tek bir blokta yer aliyordu
 * (877 satir, 8 domain karisik). Faz 3.1 (http.ts) ve Faz 3.2 (domain dosyalari)
 * ile bolundu; bu dosya geriye uyumlu import yuzeyini koruyor.
 *
 * Yeni kod yazarken dogrudan ilgili domain modulunden import edin:
 *   - `@core/api/http`             — request, ApiError, refreshSession, ...
 *   - `@core/api/auth`             — login/register/verify/reset
 *   - `@core/api/meApi`            — /me/* endpoints + activity
 *   - `@core/api/vaultApi`         — vault profile + project vault keys
 *   - `@core/api/projectsApi`      — projects + members + service tokens
 *   - `@core/api/secretsApi`       — secrets CRUD + reveal + versions + search
 *   - `@core/api/auditApi`         — audit log
 *   - `@core/api/usersApi`         — admin user mgmt
 *   - `@core/api/organizationsApi` — invites + managed orgs
 *   - `@core/api/errorReporting`   — client-side error reporting
 */

export {
  ApiError,
  AUTH_UNAUTHORIZED_EVENT,
  refreshSession,
} from "./http";

export {
  clearTokens,
  loginWithCredentials,
  registerWithProfile,
  bootstrapSession,
  logoutSession,
  requestPasswordReset,
  verifyEmail,
  resendEmailVerification,
  prepareResetPassword,
  updatePasswordFromRecovery,
} from "./auth";
export type {
  RegisterPurpose,
  RegisterOrganizationMode,
  RegisterRequestPayload,
  RegisterResponse,
  PasswordResetPrepareResponse,
} from "./auth";

export {
  fetchMe,
  updatePreferences,
  updateProfile,
  upgradeAccountToCompany,
  fetchQuota,
  exportMyData,
  deleteMyAccount,
  fetchSessions,
  revokeSession,
  revokeAllSessions,
  changePassword,
  changeCredentials,
  fetchRecentActivity,
} from "./meApi";
export type { RecentActivityEvent } from "./meApi";

export {
  fetchVaultProfile,
  saveVaultProfile,
  fetchMyProjectVaultKey,
  fetchProjectVaultMembers,
  fetchProjectVaultInitialization,
  fetchLegacyVaultTransferPlan,
  saveLegacyVaultTransfer,
  saveProjectVaultKey,
} from "./vaultApi";
export type {
  VaultProfileResponse,
  VaultProfileUpsertPayload,
  ProjectVaultKeyResponse,
  ProjectVaultMemberStatus,
} from "./vaultApi";

export {
  fetchProjects,
  fetchProjectDetails,
  createProject,
  updateProject,
  deleteProject,
  addProjectMember,
  removeProjectMember,
  updateProjectMemberRole,
  updateProjectMemberPermissions,
  updateEnvironmentAccess,
  fetchServiceTokens,
  createServiceToken,
  revokeServiceToken,
} from "./projectsApi";
export type { ProjectSummary, ImportCommitResponse } from "./projectsApi";

export {
  fetchProjectSecrets,
  createProjectSecret,
  updateProjectSecret,
  deleteProjectSecret,
  revealSecretValue,
  fetchLegacyUpgradeValue,
  fetchSecretVersions,
  restoreSecretVersion,
  searchSecrets,
  trackCopyEvent,
} from "./secretsApi";
export type { SecretMutationPayload } from "./secretsApi";

export { fetchAudit } from "./auditApi";
export { fetchTrash, restoreTrashEntry, purgeTrashEntry } from "./trashApi";
export type { TrashEntry } from "./trashApi";

export { fetchUsers, createUser, updateUser, fetchAdminVaultPromotion } from "./usersApi";

export {
  fetchManagedOrganizations,
  fetchOrganizationInvites,
  createOrganizationInvite,
  rotateOrganizationInvite,
  revokeOrganizationInvite,
  acceptOrganizationInvite,
  sendOrganizationInviteEmail,
} from "./organizationsApi";
export type { InviteAcceptResult } from "./organizationsApi";


export { reportClientError } from "./errorReporting";
export type { QuotaSnapshot, QuotaUsage } from "./meApi";
export type { ClientErrorReport } from "./errorReporting";
export { createTeam, fetchTeams, updateTeamGrant, updateTeamMembers } from "./teamsApi";
