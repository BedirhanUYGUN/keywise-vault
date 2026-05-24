import type { Environment, SecretType } from "@core/types";

export function toEnvironment(value: string | null): Environment | null {
  if (value === "local" || value === "dev" || value === "prod") {
    return value;
  }
  return null;
}

export function parseTags(raw: string) {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

export function envBadgeVariant(env: Environment): "default" | "warning" | "destructive" | "secondary" {
  if (env === "prod") return "destructive";
  if (env === "dev") return "warning";
  return "secondary";
}

export function typeBadgeVariant(type: SecretType): "default" | "secondary" | "outline" {
  if (type === "token") return "default";
  if (type === "endpoint") return "outline";
  return "secondary";
}
