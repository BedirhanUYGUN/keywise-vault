/**
 * Secret islemleri. Plaintext yalnizca bu modulun icinde yasar ve dogrudan
 * hedefe (dosya, process env, pano) gider. Cagiranlara — ozellikle MCP
 * araclarina — HIC BIR ZAMAN deger dondurulmez; yalnizca ad/sayi/durum.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { decryptSecretValue, detectProvider, encryptSecretValue, type Environment } from "@keywise/crypto";
import { api, type Project, type SecretMeta } from "./api.js";
import { readConfig, writeConfig } from "./config.js";
import { getProjectKey } from "./vault.js";

export const ENVS: Environment[] = ["local", "dev", "prod"];

export async function resolveProject(nameOrSlug?: string): Promise<Project> {
  const projects = await api.projects();
  const wanted = (nameOrSlug ?? readConfig().defaultProject ?? "").trim().toLowerCase();
  if (!wanted) {
    if (projects.length === 1) return projects[0];
    throw new Error(`Proje belirtin (-p). Mevcut: ${projects.map((p) => p.id).join(", ")}`);
  }
  const hit =
    projects.find((p) => p.id.toLowerCase() === wanted) ??
    projects.find((p) => p.name.toLowerCase() === wanted) ??
    projects.filter((p) => p.id.toLowerCase().includes(wanted) || p.name.toLowerCase().includes(wanted));
  if (Array.isArray(hit)) {
    if (hit.length === 1) return hit[0];
    throw new Error(
      hit.length === 0
        ? `Proje bulunamadi: ${nameOrSlug}. Mevcut: ${projects.map((p) => p.id).join(", ")}`
        : `Birden fazla proje eslesti: ${hit.map((p) => p.id).join(", ")}`,
    );
  }
  return hit;
}

export function resolveEnv(env?: string): Environment {
  const value = (env ?? readConfig().defaultEnv ?? "dev").toLowerCase();
  if (!ENVS.includes(value as Environment)) throw new Error(`Gecersiz ortam: ${env}. (local|dev|prod)`);
  return value as Environment;
}

export async function listSecrets(project: Project, env?: Environment): Promise<SecretMeta[]> {
  const out: SecretMeta[] = [];
  let offset = 0;
  for (;;) {
    const page = await api.listSecrets(project.id, env, offset);
    out.push(...page.items);
    if (!page.hasMore || page.items.length === 0) break;
    offset += page.items.length;
  }
  return out;
}

export async function findSecrets(query: string, opts: { project?: string; env?: Environment } = {}): Promise<SecretMeta[]> {
  const page = await api.search(query, opts);
  return page.items;
}

/** Tek eslesme bekler; yoksa/birden fazlaysa adlarla hata verir (deger yok). */
export async function findOne(query: string, opts: { project?: string; env?: Environment } = {}): Promise<SecretMeta> {
  const items = await findSecrets(query, opts);
  const exact = items.filter((s) => s.keyName.toLowerCase() === query.toLowerCase() || s.name.toLowerCase() === query.toLowerCase());
  const pool = exact.length ? exact : items;
  if (pool.length === 1) return pool[0];
  if (pool.length === 0) throw new Error(`Eslesen anahtar yok: ${query}`);
  throw new Error(
    `Birden fazla eslesme (${pool.length}): ` +
      pool.map((s) => `${s.keyName} [${s.projectId}/${s.environment}]`).join(", ") +
      ". -p / -e ile daraltin.",
  );
}

/** Plaintext'i doner — SADECE bu modul icinden cagrilir. */
async function readValue(secret: SecretMeta): Promise<string> {
  const revealed = await api.reveal(secret.id);
  if (revealed.encryptionMode !== "client" || !revealed.encryptedValue) {
    throw new Error(`${secret.keyName}: eski (backend) formatta; web'de Duzenle ile yeniden kaydedin.`);
  }
  const key = await getProjectKey(revealed.projectId);
  const value = await decryptSecretValue(revealed.encryptedValue, key);
  void api.trackCopy(secret.projectId, secret.id);
  return value;
}

export type EnvBuildResult = { entries: Record<string, string>; skipped: string[] };

async function buildEnv(project: Project, env: Environment): Promise<EnvBuildResult> {
  const secrets = await listSecrets(project, env);
  const entries: Record<string, string> = {};
  const skipped: string[] = [];
  for (const s of secrets) {
    try {
      entries[s.keyName] = await readValue(s);
    } catch {
      skipped.push(s.keyName);
    }
  }
  return { entries, skipped };
}

function quoteEnv(value: string): string {
  return /[\s#"'\\$]/.test(value) ? `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"` : value;
}

/** .env dosyasina yazar; sonuc olarak yalnizca adlar/sayilar doner. */
export async function writeEnvFile(
  project: Project,
  env: Environment,
  target: string,
): Promise<{ path: string; written: string[]; skipped: string[]; gitignored: boolean }> {
  const { entries, skipped } = await buildEnv(project, env);
  const abs = path.resolve(target);
  const lines = [
    `# Keywise · ${project.name} · ${env} · ${new Date().toISOString()}`,
    ...Object.entries(entries)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${quoteEnv(v)}`),
    "",
  ];
  fs.writeFileSync(abs, lines.join("\n"), { mode: 0o600 });
  return { path: abs, written: Object.keys(entries).sort(), skipped, gitignored: isGitignored(abs) };
}

function isGitignored(file: string): boolean {
  let dir = path.dirname(file);
  const base = path.basename(file);
  for (let i = 0; i < 6; i += 1) {
    const gi = path.join(dir, ".gitignore");
    if (fs.existsSync(gi)) {
      const rules = fs.readFileSync(gi, "utf8").split(/\r?\n/).map((l) => l.trim());
      if (rules.some((r) => r === base || r === `*.env` || r === ".env" || r === `${base}*` || r === "*.env*")) return true;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return false;
}

/** Komutu secret'lar env'e enjekte edilmis sekilde calistirir; ciktiyi doner (degerleri degil). */
export async function runWithEnv(
  project: Project,
  env: Environment,
  command: string,
  args: string[],
  opts: { cwd?: string; inherit?: boolean; maxOutput?: number } = {},
): Promise<{ exitCode: number; output: string; injected: string[]; skipped: string[] }> {
  const { entries, skipped } = await buildEnv(project, env);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: opts.cwd,
      env: { ...process.env, ...entries },
      stdio: opts.inherit ? "inherit" : ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
    let output = "";
    const cap = opts.maxOutput ?? 20_000;
    const onData = (chunk: Buffer) => {
      if (output.length < cap) output += chunk.toString("utf8").slice(0, cap - output.length);
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", reject);
    child.on("close", (code) => resolve({ exitCode: code ?? -1, output, injected: Object.keys(entries).sort(), skipped }));
  });
}

/**
 * YALNIZCA CLI `kw get --stdout` icin (kullanicinin kendi terminali, pipe
 * senaryosu). MCP araclari bunu ASLA cagirmaz.
 */
export async function readValueForTerminal(secret: SecretMeta): Promise<string> {
  return readValue(secret);
}

export async function copySecretToClipboard(secret: SecretMeta, clearAfterSeconds = 30): Promise<void> {
  const value = await readValue(secret);
  const clipboard = (await import("clipboardy")).default;
  await clipboard.write(value);
  if (clearAfterSeconds > 0) scheduleClipboardClear(clearAfterSeconds);
}

function scheduleClipboardClear(seconds: number) {
  // Ana surec kapaninca da calissin diye ayri, bagimsiz bir node sureci.
  const script = `setTimeout(async()=>{const c=(await import("clipboardy")).default;try{await c.write("")}catch{}},${seconds * 1000})`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { detached: true, stdio: "ignore", cwd: path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")) });
  child.unref();
}

export async function readClipboard(): Promise<string> {
  const clipboard = (await import("clipboardy")).default;
  return (await clipboard.read()).trim();
}

export async function addSecret(params: {
  project: Project;
  env: Environment;
  keyName: string;
  value: string;
  name?: string;
  provider?: string;
  type?: string;
  tags?: string[];
  notes?: string;
}): Promise<{ keyName: string; provider: string; type: string }> {
  const guess = detectProvider(params.value);
  const keyName = params.keyName.trim().toUpperCase();
  const provider = params.provider ?? guess?.provider ?? "";
  const type = params.type ?? guess?.type ?? "key";
  const name = params.name ?? guess?.name ?? humanize(keyName);
  const projectKey = await getProjectKey(params.project.id);
  const encryptedValue = await encryptSecretValue(params.value, projectKey);
  await api.createSecret(params.project.id, {
    name,
    provider,
    type,
    environment: params.env,
    keyName,
    encryptedValue,
    tags: params.tags ?? [],
    notes: params.notes ?? "",
  });
  writeConfig({ defaultProject: params.project.id, defaultEnv: params.env });
  return { keyName, provider, type };
}

function humanize(keyName: string): string {
  return keyName
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}
