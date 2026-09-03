/**
 * Secret islemleri. Plaintext yalnizca bu modulun icinde yasar ve dogrudan
 * hedefe (dosya, process env, pano) gider. Cagiranlara — ozellikle MCP
 * araclarina — HIC BIR ZAMAN deger dondurulmez; yalnizca ad/sayi/durum.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  decodeSecretValue,
  decryptSecretValue,
  detectProvider,
  encryptSecretValue,
  getStructuredSecretSchema,
  listStructuredSecretFields,
  normalizeSecretMetadata,
  STRUCTURED_SECRET_SCHEMAS,
  type Environment,
} from "@keywise/crypto";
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

/**
 * Sunucu aramasina ek olarak sema alan adlarina gore de eslestirir: "port",
 * "known hosts", "veritabani" gibi sorgular cok alanli kayitlari bulur.
 * Alan ADLARI semadan (acik bilgi) gelir; hicbir kayit cozulmez.
 */
export async function searchSecrets(
  query: string,
  opts: { project?: string; env?: Environment } = {},
): Promise<SecretMeta[]> {
  const direct = await findSecrets(query, opts);
  const needle = query.trim().toLowerCase();
  if (!needle) return direct;

  const schemaMatches = STRUCTURED_SECRET_SCHEMAS.filter(
    (schema) =>
      schema.type.includes(needle) ||
      schema.label.toLowerCase().includes(needle) ||
      schema.fields.some(
        (field) =>
          field.key.toLowerCase().includes(needle) || field.label.toLowerCase().includes(needle),
      ),
  );
  // Sorgu hicbir sema alanina benzemiyorsa ek tarama yapilmaz (maliyet yok).
  if (schemaMatches.length === 0) return direct;

  const wantedTypes = new Set(schemaMatches.map((schema) => schema.type));
  const seen = new Set(direct.map((s) => s.id));
  const extra: SecretMeta[] = [];
  const projects = opts.project ? [await resolveProject(opts.project)] : await api.projects();
  for (const project of projects) {
    for (const secret of await listSecrets(project, opts.env)) {
      if (seen.has(secret.id) || !wantedTypes.has(secret.type)) continue;
      seen.add(secret.id);
      extra.push(secret);
    }
  }
  return [...direct, ...extra];
}

/** Plaintext'i doner — SADECE bu modul icinden cagrilir. */
async function readValue(secret: SecretMeta, opts: { track?: boolean } = {}): Promise<string> {
  const revealed = await api.reveal(secret.id);
  if (revealed.encryptionMode !== "client" || !revealed.encryptedValue) {
    throw new Error(`${secret.keyName}: eski (backend) formatta; web'de Duzenle ile yeniden kaydedin.`);
  }
  const key = await getProjectKey(revealed.projectId);
  const value = await decryptSecretValue(revealed.encryptedValue, key);
  // "Kayitta ne var" sorusu kopyalama sayilmaz; audit yalnizca kullanim icin.
  if (opts.track !== false) void api.trackCopy(secret.projectId, secret.id);
  return value;
}

/** Cok alanli kayitta hangi alanin istendigi belirsizse firlatilir. */
export class SecretFieldChoiceRequired extends Error {
  readonly fields: string[];
  constructor(keyName: string, fields: string[]) {
    super(`${keyName} cok alanli bir kayit; alan secilmeli: ${fields.join(", ")}`);
    this.name = "SecretFieldChoiceRequired";
    this.fields = fields;
  }
}

export type SecretDescription = {
  keyName: string;
  projectId: string;
  environment: Environment;
  type: string;
  structured: boolean;
  /** Yalnizca DOLU alanlarin adlari; deger icermez. */
  fields: Array<{ key: string; label: string }>;
};

/**
 * "Bu kayitta ne var?" sorusunu DEGERI gostermeden yanitlar: kayit cozulur ama
 * disari yalnizca alan adlari cikar.
 */
export async function describeSecret(secret: SecretMeta): Promise<SecretDescription> {
  const decoded = decodeSecretValue(await readValue(secret, { track: false }));
  const base = {
    keyName: secret.keyName,
    projectId: secret.projectId,
    environment: secret.environment,
  };
  if (decoded.kind === "single") {
    return { ...base, type: secret.type, structured: false, fields: [] };
  }
  return {
    ...base,
    type: decoded.type || secret.type,
    structured: true,
    fields: listStructuredSecretFields(decoded.type, decoded.fields).map(({ spec }) => ({
      key: spec.key,
      label: spec.label,
    })),
  };
}

/** Cok alanli kayittan tek alani secer; tek degerli kayitta degeri aynen verir. */
async function readFieldValue(secret: SecretMeta, field?: string): Promise<string> {
  const raw = await readValue(secret);
  const decoded = decodeSecretValue(raw);
  if (decoded.kind === "single") {
    if (field) throw new Error(`${secret.keyName} tek degerli bir kayit; alan secilemez.`);
    return raw;
  }
  const rows = listStructuredSecretFields(decoded.type, decoded.fields);
  if (!field) throw new SecretFieldChoiceRequired(secret.keyName, rows.map((row) => row.spec.key));
  const hit = rows.find((row) => row.spec.key.toLowerCase() === field.trim().toLowerCase());
  if (!hit) {
    throw new Error(
      `${secret.keyName} icinde "${field}" alani yok. Mevcut: ${rows.map((row) => row.spec.key).join(", ")}`,
    );
  }
  return hit.value;
}

export type EnvBuildResult = { entries: Record<string, string>; skipped: string[] };

/** `privateKey` -> `PRIVATE_KEY` (env degisken adi bicimi). */
export function fieldToEnvSuffix(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
}

async function buildEnv(project: Project, env: Environment): Promise<EnvBuildResult> {
  const secrets = await listSecrets(project, env);
  const entries: Record<string, string> = {};
  const skipped: string[] = [];
  for (const s of secrets) {
    try {
      const decoded = decodeSecretValue(await readValue(s));
      if (decoded.kind === "single") {
        entries[s.keyName] = decoded.value;
        continue;
      }
      // Cok alanli kayit tek satira sigmaz: her alan KEY_ALAN olarak acilir.
      for (const { spec, value } of listStructuredSecretFields(decoded.type, decoded.fields)) {
        entries[`${s.keyName}_${fieldToEnvSuffix(spec.key)}`] = value;
      }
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
export async function readValueForTerminal(secret: SecretMeta, field?: string): Promise<string> {
  return readFieldValue(secret, field);
}

export async function copySecretToClipboard(
  secret: SecretMeta,
  clearAfterSeconds = 30,
  field?: string,
): Promise<void> {
  await writeClipboard(await readFieldValue(secret, field), clearAfterSeconds);
}

async function writeClipboard(value: string, clearAfterSeconds: number): Promise<void> {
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
  // Ad/saglayici normalizasyonu web ve backend ile ayni kurallari kullanir.
  const { keyName, name, provider } = normalizeSecretMetadata({
    keyName: params.keyName,
    name: params.name ?? guess?.name ?? "",
    provider: params.provider ?? guess?.provider ?? "",
  });
  const type = params.type ?? guess?.type ?? "key";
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


/**
 * Cok alanli kayittan turetilmis ciktilar (Kapsam genisletme plani Adim 2).
 *
 * Ortak kural: deger sureci terk etmez. Ozel anahtar gecici bir dosyaya 600
 * izniyle yazilip is bitince silinir; parola argv/env'e KONMAZ, kullanicinin
 * panosuna verilir ve ssh kendi istemiyle sorar.
 */

type StructuredFields = Record<string, string>;

async function readStructuredFields(secret: SecretMeta, expectedType: string): Promise<StructuredFields> {
  const decoded = decodeSecretValue(await readValue(secret));
  if (decoded.kind !== "fields") {
    const schema = getStructuredSecretSchema(expectedType);
    throw new Error(
      `${secret.keyName} tek degerli bir kayit; "${schema?.label ?? expectedType}" alanlari yok. ` +
        "Web arayuzunde tipi degistirip alanlari doldurun.",
    );
  }
  if (decoded.type !== expectedType) {
    throw new Error(`${secret.keyName} "${decoded.type}" tipinde; bu komut "${expectedType}" kayitlari icindir.`);
  }
  return decoded.fields;
}

export type SshSessionResult = {
  target: string;
  auth: "key" | "password";
  /** Parola panoya verildiyse kullaniciya soylenecek sure. */
  clipboardSeconds: number;
  exitCode: number;
};

/** SSH kaydiyla baglanti kurar; parola/anahtar surec disina sizmaz. */
export async function openSshSession(
  secret: SecretMeta,
  opts: { extraArgs?: string[]; clipboardSeconds?: number } = {},
): Promise<SshSessionResult> {
  const fields = await readStructuredFields(secret, "ssh");
  const host = fields.host?.trim();
  const user = fields.user?.trim();
  if (!host || !user) throw new Error(`${secret.keyName}: sunucu ve kullanici alanlari dolu olmali.`);
  const port = fields.port?.trim() || "22";
  const target = `${user}@${host}`;
  const clipboardSeconds = opts.clipboardSeconds ?? 30;

  const args = ["-p", port];
  let keyFile: string | null = null;
  let auth: "key" | "password" = "password";

  if (fields.privateKey?.trim()) {
    auth = "key";
    keyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kw-ssh-")), "id");
    fs.writeFileSync(keyFile, `${fields.privateKey.trimEnd()}\n`, { mode: 0o600 });
    args.push("-i", keyFile, "-o", "IdentitiesOnly=yes");
  } else if (fields.password?.trim()) {
    // Parolayi argv/env'e koymak baska sureclere gorunur olurdu; panoya verip
    // ssh'in kendi istemine biraktik.
    await writeClipboard(fields.password, clipboardSeconds);
  } else {
    throw new Error(`${secret.keyName}: ne parola ne ozel anahtar dolu.`);
  }

  args.push(...(opts.extraArgs ?? []), target);

  try {
    const exitCode = await new Promise<number>((resolve, reject) => {
      const child = spawn("ssh", args, { stdio: "inherit" });
      child.on("error", reject);
      child.on("close", (code) => resolve(code ?? -1));
    });
    return { target, auth, clipboardSeconds, exitCode };
  } finally {
    if (keyFile) fs.rmSync(path.dirname(keyFile), { recursive: true, force: true });
  }
}

/** `kw dsn` icin desteklenen sema adlari; deger degil, bicim secimi. */
export const DSN_SCHEMES: Record<string, string> = {
  postgresql: "postgresql",
  postgres: "postgresql",
  mysql: "mysql",
  mariadb: "mysql",
  mssql: "sqlserver",
  mongodb: "mongodb",
};

/** Saf bicimlendirme: alanlardan baglanti dizesi uretir (IO yok, test edilebilir). */
export function buildDsn(fields: StructuredFields, scheme: string): string {
  const host = fields.host?.trim();
  const database = fields.database?.trim();
  if (!host || !database) throw new Error("Kayitta sunucu ve veritabani adi dolu olmali.");
  const auth = [fields.user, fields.password]
    .filter((part) => (part ?? "").length > 0)
    .map((part) => encodeURIComponent(part as string))
    .join(":");
  const port = fields.port?.trim();
  const sslmode = fields.sslmode?.trim();
  const query = sslmode ? `?sslmode=${encodeURIComponent(sslmode)}` : "";
  return `${scheme}://${auth ? `${auth}@` : ""}${host}${port ? `:${port}` : ""}/${database}${query}`;
}

/** DSN'i panoya verir; geri donen bilgi yalnizca gizli olmayan baglamdir. */
export async function copyDatabaseDsn(
  secret: SecretMeta,
  opts: { scheme?: string; clearAfterSeconds?: number } = {},
): Promise<{ scheme: string; host: string; database: string }> {
  const fields = await readStructuredFields(secret, "database");
  const requested = (opts.scheme ?? "postgresql").toLowerCase();
  const scheme = DSN_SCHEMES[requested];
  if (!scheme) throw new Error(`Bilinmeyen sema: ${requested}. (${Object.keys(DSN_SCHEMES).join("|")})`);
  await writeClipboard(buildDsn(fields, scheme), opts.clearAfterSeconds ?? 30);
  return { scheme, host: fields.host.trim(), database: fields.database.trim() };
}

/** `kw dsn --stdout` icin (kullanicinin kendi terminali). MCP cagirmaz. */
export async function buildDatabaseDsnForTerminal(secret: SecretMeta, scheme = "postgresql"): Promise<string> {
  const fields = await readStructuredFields(secret, "database");
  const resolved = DSN_SCHEMES[scheme.toLowerCase()];
  if (!resolved) throw new Error(`Bilinmeyen sema: ${scheme}. (${Object.keys(DSN_SCHEMES).join("|")})`);
  return buildDsn(fields, resolved);
}
