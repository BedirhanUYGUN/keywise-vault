import type { Environment, Secret } from "@core/types";

export type ImportSecretPair = {
  key: string;
  value: string;
};

export type ImportParseResult = {
  heading: string | null;
  pairs: ImportSecretPair[];
  skipped: number;
};

export type SecretExportRow = Pick<Secret, "keyName" | "environment" | "tags"> & {
  value: string;
};

export function parseSecretImportContent(content: string): ImportParseResult {
  const pairs: ImportSecretPair[] = [];
  let heading: string | null = null;
  let skipped = 0;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      heading = line.slice(1, -1).trim() || null;
      continue;
    }

    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0) {
      skipped += 1;
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = stripOptionalQuotes(line.slice(separatorIndex + 1).trim());
    if (!key) {
      skipped += 1;
      continue;
    }
    pairs.push({ key, value });
  }

  return { heading, pairs, skipped };
}

export function formatSecretExport(
  rows: SecretExportRow[],
  format: "env" | "json",
  scope: "current" | "all",
): string {
  if (format === "json") {
    if (scope === "current") {
      return JSON.stringify(
        Object.fromEntries(rows.map((row) => [row.keyName, row.value])),
        null,
        2,
      );
    }
    const byEnv = rows.reduce<Record<string, Record<string, string>>>((acc, row) => {
      acc[row.environment] = acc[row.environment] ?? {};
      acc[row.environment][row.keyName] = row.value;
      return acc;
    }, {});
    return JSON.stringify(byEnv, null, 2);
  }

  if (scope === "current") {
    return rows.map((row) => `${row.keyName}=${row.value}`).join("\n");
  }

  const envOrder: Environment[] = ["local", "dev", "prod"];
  return envOrder
    .map((env) => {
      const envRows = rows.filter((row) => row.environment === env);
      if (envRows.length === 0) return "";
      return [`# --- ${env.toUpperCase()} ---`, ...envRows.map((row) => `${row.keyName}=${row.value}`)].join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
}

function stripOptionalQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}
