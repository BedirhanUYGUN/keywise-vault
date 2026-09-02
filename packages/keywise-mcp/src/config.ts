import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type KwConfig = {
  apiUrl: string;
  defaultProject?: string;
  defaultEnv?: "local" | "dev" | "prod";
};

export const DEFAULT_API_URL = "https://app.keywise.bedirhanuygun.com/api";

/** Kullanici config dizini: %APPDATA%\keywise (Windows) / ~/.config/keywise. */
export function configDir(): string {
  const base =
    process.env.KEYWISE_CONFIG_DIR ??
    (process.platform === "win32"
      ? path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "keywise")
      : path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"), "keywise"));
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  return base;
}

const CONFIG_FILE = () => path.join(configDir(), "config.json");

export function readConfig(): KwConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE(), "utf8")) as Partial<KwConfig>;
    return { apiUrl: raw.apiUrl || DEFAULT_API_URL, defaultProject: raw.defaultProject, defaultEnv: raw.defaultEnv };
  } catch {
    return { apiUrl: process.env.KEYWISE_API_URL ?? DEFAULT_API_URL };
  }
}

export function writeConfig(patch: Partial<KwConfig>): KwConfig {
  const next = { ...readConfig(), ...patch };
  fs.writeFileSync(CONFIG_FILE(), JSON.stringify(next, null, 2) + "\n", { mode: 0o600 });
  return next;
}
