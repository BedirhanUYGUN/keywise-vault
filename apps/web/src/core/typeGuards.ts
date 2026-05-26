/**
 * Type guards for domain string-union types.
 *
 * Magic-string'lerin compile-time'da yakalanmayan yanlis kullanimini runtime'da
 * yakalamak icin. Type narrowing destegi (`isRole(value)` true ise `value`
 * tipi `Role` daralir).
 */

import type { AuditAction, Environment, Role } from "./types";

export const ROLES: readonly Role[] = ["admin", "member", "viewer"];
export const ENVIRONMENTS: readonly Environment[] = ["local", "dev", "prod"];

export const AUDIT_ACTIONS: readonly AuditAction[] = [
  "secret_created",
  "secret_updated",
  "secret_deleted",
  "secret_copied",
  "secret_exported",
  "secret_revealed",
  "secret_restored",
  "invite_created",
  "invite_rotated",
  "invite_revoked",
  "member_joined",
  "member_added",
  "member_removed",
  "member_role_changed",
  "project_created",
  "project_updated",
  "project_deleted",
  "env_access_changed",
  "service_token_created",
  "service_token_revoked",
  "user_created",
  "user_updated",
  "user_disabled",
  "service_exported",
  "import_preview",
  "import_commit",
];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function isEnvironment(value: unknown): value is Environment {
  return (
    typeof value === "string" && (ENVIRONMENTS as readonly string[]).includes(value)
  );
}

export function isAuditAction(value: unknown): value is AuditAction {
  return (
    typeof value === "string" && (AUDIT_ACTIONS as readonly string[]).includes(value)
  );
}

/**
 * String'i Environment'a parse eder; gecersizse null doner.
 * `projectHelpers.toEnvironment` ile ayni davranis, daha geniş kullanim.
 */
export function parseEnvironment(value: unknown): Environment | null {
  return isEnvironment(value) ? value : null;
}

export function parseRole(value: unknown): Role | null {
  return isRole(value) ? value : null;
}
