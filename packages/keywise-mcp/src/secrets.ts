/**
 * Secret islemleri. Plaintext yalnizca bu modulun icinde yasar ve dogrudan
 * hedefe (dosya, process env, pano) gider. Cagiranlara — ozellikle MCP
 * araclarina — HIC BIR ZAMAN deger dondurulmez; yalnizca ad/sayi/durum.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isIP } from "node:net";
import { fileURLToPath } from "node:url";
import spawnCommand from "cross-spawn";
import {
  decodeSecretValue,
  decryptSecretValue,
  detectProvider,
  encodeFileSecret,
  encodeStructuredSecret,
  encryptSecretValue,
  FILE_SECRET_TYPE,
  getStructuredSecretSchema,
  listStructuredSecretFields,
  MAX_FILE_SECRET_BYTES,
  normalizeSecretMetadata,
  publicStructuredFields,
  secretFieldKeys,
  STRUCTURED_SECRET_SCHEMAS,
  validateStructuredSecret,
  type Environment,
  type SecretContext,
} from "@keywise/crypto";
import { api, type Project, type SecretMeta, type SecretSearchOptions } from "./api.js";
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

export async function listSecrets(project: Project, env?: Environment, forExport = false): Promise<SecretMeta[]> {
  const out: SecretMeta[] = [];
  let offset = 0;
  for (;;) {
    const page = await api.listSecrets(project.id, env, offset, forExport);
    out.push(...page.items);
    if (!page.hasMore || page.items.length === 0) break;
    offset += page.items.length;
  }
  return out;
}

export async function findSecrets(query: string, opts: SecretSearchOptions = {}): Promise<SecretMeta[]> {
  const items: SecretMeta[] = [];
  let offset = 0;
  for (;;) {
    const page = await api.search(query, { ...opts, offset });
    items.push(...page.items);
    if (!page.hasMore || page.items.length === 0) return items;
    offset += page.items.length;
  }
}

/** Tek eslesme bekler; yoksa/birden fazlaysa adlarla hata verir (deger yok). */
export async function findOne(query: string, opts: SecretSearchOptions = {}): Promise<SecretMeta> {
  const normalizedQuery = query.trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(normalizedQuery)) {
    const supportsIdSearch = (await api.capabilities()).secretIdSearch;
    const records = await findSecrets(supportsIdSearch ? normalizedQuery : "", opts);
    const exactId = records.find((record) => record.id.toLowerCase() === normalizedQuery.toLowerCase());
    if (exactId) return exactId;
    throw new Error("Eşleşen kayıt kimliği bulunamadı.");
  }
  const items = await findSecrets(query, opts);
  const byId = items.find((s) => s.id.toLowerCase() === query.toLowerCase());
  if (byId) return byId;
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
  opts: SecretSearchOptions = {},
): Promise<SecretMeta[]> {
  opts = { ...opts };
  for (const key of ["provider", "type", "host", "permission", "resource"] as const) {
    if (opts[key]) opts[key] = opts[key].trim().replace(/\s+/g, " ");
  }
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
      if (opts.type && secret.type.toLowerCase() !== opts.type.toLowerCase()) continue;
      if (opts.provider && secret.provider.toLowerCase() !== opts.provider.toLowerCase()) continue;
      if (opts.host && secret.context?.host?.toLowerCase() !== opts.host.toLowerCase()) continue;
      if (opts.permission && !secret.context?.permissions?.some((p) => p.toLowerCase() === opts.permission?.toLowerCase())) continue;
      if (opts.resource && !secret.context?.resource?.toLowerCase().includes(opts.resource.toLowerCase())) continue;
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
  /** Dosya sirriysa dosyanin gizli olmayan bilgileri. */
  file?: { name: string; mime: string; size: number };
  /** "Nerede kullaniliyor" isaretcisi. */
  sourceRef?: string | null;
  /**
   * Gizli OLMAYAN alan degerleri (host, port, user, url, database…).
   * Baglanti baglami; runbook dosyalarinda zaten acik oldugu icin donulebilir.
   */
  publicFields: Record<string, string>;
  /** Gizli alanlarin yalnizca ADLARI; degerleri asla donmez. */
  secretFields: string[];
  context: SecretContext;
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
    sourceRef: secret.sourceRef ?? null,
    context: secret.context ?? {},
  };
  if (decoded.kind === "single") {
    return { ...base, type: secret.type, structured: false, fields: [], publicFields: {}, secretFields: [] };
  }
  if (decoded.kind === "file") {
    const { name, mime, size } = decoded.file;
    return {
      ...base,
      type: FILE_SECRET_TYPE,
      structured: false,
      fields: [],
      publicFields: {},
      secretFields: [],
      file: { name, mime, size },
    };
  }
  const secretKeys = new Set(secretFieldKeys(decoded.type));
  return {
    ...base,
    type: decoded.type || secret.type,
    structured: true,
    fields: listStructuredSecretFields(decoded.type, decoded.fields).map(({ spec }) => ({
      key: spec.key,
      label: spec.label,
    })),
    publicFields: publicStructuredFields(decoded.type, decoded.fields),
    secretFields: Object.keys(decoded.fields).filter((key) => secretKeys.has(key)),
  };
}

/** Cok alanli kayittan tek alani secer; tek degerli kayitta degeri aynen verir. */
async function readFieldValue(secret: SecretMeta, field?: string): Promise<string> {
  const raw = await readValue(secret);
  const decoded = decodeSecretValue(raw);
  if (decoded.kind === "file") {
    throw new Error(`${secret.keyName} bir dosya sirri; \`kw get --out <dosya>\` ile diske yazin.`);
  }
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
  await api.assertBulkExportSupported();
  const secrets = await listSecrets(project, env, true);
  const entries: Record<string, string> = {};
  const skipped: string[] = [];
  for (const s of secrets) {
    try {
      if (s.encryptionMode !== "client" || !s.encryptedValue) {
        skipped.push(s.keyName);
        continue;
      }
      const key = await getProjectKey(s.projectId);
      const decoded = decodeSecretValue(await decryptSecretValue(s.encryptedValue, key));
      void api.trackCopy(s.projectId, s.id);
      if (decoded.kind === "single") {
        entries[s.keyName] = decoded.value;
        continue;
      }
      // Dosya sirri .env satirina sigmaz; `kw get --out` ile diske yazilir.
      if (decoded.kind === "file") {
        skipped.push(s.keyName);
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
  opts: { cwd?: string; inherit?: boolean; maxOutput?: number; discardOutput?: boolean } = {},
): Promise<{ exitCode: number; output: string; injected: string[]; skipped: string[] }> {
  const { entries, skipped } = await buildEnv(project, env);
  return new Promise((resolve, reject) => {
    const child = spawnCommand(command, args, {
      cwd: opts.cwd,
      env: { ...process.env, ...entries },
      stdio: opts.discardOutput ? "ignore" : opts.inherit ? "inherit" : ["ignore", "pipe", "pipe"],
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

/** Use one explicitly selected credential; never load the rest of the project. */
export async function runWithSelectedSecret(
  secret: SecretMeta,
  command: string,
  args: string[],
  opts: { cwd?: string; envName?: string; field?: string } = {},
): Promise<{ exitCode: number; injected: string[] }> {
  const envName = opts.envName ?? secret.keyName;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(envName)) {
    throw new Error("Geçerli bir ortam değişken adı seçin.");
  }
  const value = await readFieldValue(secret, opts.field);
  return new Promise((resolve, reject) => {
    const child = spawnCommand(command, args, {
      cwd: opts.cwd,
      env: { ...process.env, [envName]: value },
      stdio: "ignore",
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ exitCode: code ?? -1, injected: [envName] }));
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
  if (clearAfterSeconds > 0) {
    try {
      await scheduleClipboardClear(Date.now() + clearAfterSeconds * 1000);
    } catch {
      // Do not leave a copied secret behind if its expiry worker never started.
      try { await clipboard.write(""); } catch { /* The adapter may also be unavailable. */ }
      throw new Error("Pano temizleme işlemi başlatılamadı.");
    }
  }
}

async function scheduleClipboardClear(expiresAt: number): Promise<void> {
  // Ana surec kapaninca da calissin diye ayri, bagimsiz bir node sureci.
  // Import now, then wait only until the original deadline: cold module loading
  // must not add another delay after the configured clipboard lifetime.
  const script = `try{const c=(await import("clipboardy")).default;setTimeout(async()=>{try{await c.write("")}catch{}},Math.max(0,${expiresAt}-Date.now()))}catch{process.exitCode=1}`;
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", script], {
      detached: true,
      stdio: "ignore",
      cwd: path.dirname(fileURLToPath(import.meta.url)),
    });
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(); });
  });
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
  sourceRef?: string;
  context?: SecretContext;
}): Promise<{ keyName: string; provider: string; type: string }> {
  // Clipboard URLs may contain credentials or a private hostname. Never derive
  // public metadata from any part of those values on the agent/CLI path.
  const guess = /^https?:\/\//i.test(params.value.trim())
    ? { provider: "HTTP", type: "endpoint", name: "HTTP Endpoint" }
    : detectProvider(params.value);
  // Ad/saglayici normalizasyonu web ve backend ile ayni kurallari kullanir.
  const { keyName, name, provider } = normalizeSecretMetadata({
    keyName: params.keyName,
    name: params.name ?? guess?.name ?? "",
    provider: params.provider ?? guess?.provider ?? "",
  });
  const type = params.type ?? guess?.type ?? "key";
  const projectKey = await getProjectKey(params.project.id, { allowCreate: true });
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
    sourceRef: params.sourceRef ?? "",
    context: params.context,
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
  /** capture:true ise uzak komutun ciktisi (secret degil). */
  output?: string;
};

/** SSH kaydiyla baglanti kurar; parola/anahtar surec disina sizmaz. */
export async function openSshSession(
  secret: SecretMeta,
  opts: {
    extraArgs?: string[];
    clipboardSeconds?: number;
    /** Uzak sunucuda calistirilacak komut; verilirse oturum etkilesimli olmaz. */
    remoteCommand?: string[];
    /** Ciktiyi yakala (etkilesimli terminal yerine). */
    capture?: boolean;
    /** MCP yolunda stdout/stderr tamamen atilir; model hicbir cikti gormez. */
    discardOutput?: boolean;
  } = {},
): Promise<SshSessionResult> {
  const fields = await readStructuredFields(secret, "ssh");
  const rawHost = fields.host?.trim() ?? "";
  const host = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
  const user = fields.user?.trim();
  const hostname = host.endsWith(".") ? host.slice(0, -1) : host;
  // Preserve local SSH Host aliases (including underscores), as well as DNS
  // and IP destinations. Option/shell/control characters are never names.
  const validHost = isIP(host) !== 0 || /^[a-z0-9_][a-z0-9_.-]{0,252}$/i.test(hostname);
  const port = fields.port?.trim() || "22";
  if (!validHost || !user || user.length > 255 || user.startsWith("-") || !/^[\p{L}\p{N}_.@\\-]+\$?$/u.test(user)
      || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("SSH sunucu, kullanıcı veya port alanı geçersiz.");
  }
  const target = `${user}@${host}`;
  const clipboardSeconds = opts.clipboardSeconds ?? 30;

  const args = ["-p", port, "-l", user];
  let keyFile: string | null = null;
  let auth: "key" | "password" = "password";

  if (fields.privateKey?.trim()) {
    auth = "key";
    keyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kw-ssh-")), "id");
    fs.writeFileSync(keyFile, `${fields.privateKey.trimEnd()}\n`, { mode: 0o600 });
    args.push("-i", keyFile, "-o", "IdentitiesOnly=yes");
  } else if (fields.password?.trim()) {
    // Parola ssh'e otomatik verilemez (sshpass yok, argv/env'e konmaz):
    // etkilesimli oturumda panoya verilir, otomasyonda ise desteklenmez.
    if (opts.capture || opts.remoteCommand?.length) {
      throw new Error(
        `${secret.keyName}: yalnizca parola var; parola ile otomatik komut calistirilamaz. ` +
          "Ozel anahtar ekleyin ya da terminalde `kw ssh` ile baglanin.",
      );
    }
    await writeClipboard(fields.password, clipboardSeconds);
  } else {
    throw new Error(`${secret.keyName}: ne parola ne ozel anahtar dolu.`);
  }

  // ssh secenekleri -> hedef -> uzak komut. Hedeften sonrasi uzak kabuga gider.
  args.push(...(opts.extraArgs ?? []), "--", host, ...(opts.remoteCommand ?? []));

  try {
    let output = "";
    const exitCode = await new Promise<number>((resolve, reject) => {
      const child = spawn("ssh", args, {
        stdio: opts.discardOutput ? "ignore" : opts.capture ? ["ignore", "pipe", "pipe"] : "inherit",
      });
      const onData = (chunk: Buffer) => {
        if (output.length < 20_000) output += chunk.toString("utf8").slice(0, 20_000 - output.length);
      };
      child.stdout?.on("data", onData);
      child.stderr?.on("data", onData);
      child.on("error", reject);
      child.on("close", (code) => resolve(code ?? -1));
    });
    return { target, auth, clipboardSeconds, exitCode, output };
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

/**
 * Dosya sirlari (Kapsam genisletme plani Adim 3).
 *
 * Icerik diskten okunur, base64 zarfa girer ve her zamanki gibi bu cihazda
 * sifrelenir. Cagirana yalnizca ad/boyut/yol doner; icerik donmez.
 */
export async function addFileSecret(params: {
  project: Project;
  env: Environment;
  keyName: string;
  filePath: string;
  name?: string;
  provider?: string;
  tags?: string[];
  notes?: string;
  sourceRef?: string;
  context?: SecretContext;
}): Promise<{ keyName: string; fileName: string; size: number }> {
  const abs = path.resolve(params.filePath);
  const stat = fs.statSync(abs);
  if (!stat.isFile()) throw new Error(`Dosya degil: ${abs}`);
  if (stat.size > MAX_FILE_SECRET_BYTES) {
    throw new Error(
      `Dosya cok buyuk (${stat.size} bayt). Sinir ${MAX_FILE_SECRET_BYTES} bayt.`,
    );
  }
  const fileName = path.basename(abs);
  const value = encodeFileSecret({
    name: fileName,
    mime: guessMimeType(fileName),
    size: stat.size,
    data: fs.readFileSync(abs).toString("base64"),
  });

  const { keyName, name, provider } = normalizeSecretMetadata({
    keyName: params.keyName,
    name: params.name ?? fileName,
    provider: params.provider ?? "",
  });
  const projectKey = await getProjectKey(params.project.id, { allowCreate: true });
  await api.createSecret(params.project.id, {
    name,
    provider,
    type: FILE_SECRET_TYPE,
    environment: params.env,
    keyName,
    encryptedValue: await encryptSecretValue(value, projectKey),
    tags: params.tags ?? [],
    notes: params.notes ?? "",
    sourceRef: params.sourceRef ?? "",
    context: params.context,
  });
  writeConfig({ defaultProject: params.project.id, defaultEnv: params.env });
  return { keyName, fileName, size: stat.size };
}

const MIME_BY_EXTENSION: Record<string, string> = {
  ".json": "application/json",
  ".pem": "application/x-pem-file",
  ".key": "application/x-pem-file",
  ".crt": "application/x-x509-ca-cert",
  ".jks": "application/octet-stream",
  ".p12": "application/x-pkcs12",
  ".env": "text/plain",
  ".txt": "text/plain",
  ".yaml": "application/yaml",
  ".yml": "application/yaml",
};

function guessMimeType(fileName: string): string {
  return MIME_BY_EXTENSION[path.extname(fileName).toLowerCase()] ?? "application/octet-stream";
}

/** Dosya sirrini diske yazar (izin 600); geri donen bilgi icerik icermez. */
export async function writeSecretFile(
  secret: SecretMeta,
  target?: string,
  opts: { overwrite?: boolean } = {},
): Promise<{ path: string; fileName: string; size: number }> {
  const decoded = decodeSecretValue(await readValue(secret));
  if (decoded.kind !== "file") {
    throw new Error(`${secret.keyName} bir dosya sirri degil; ${decoded.kind === "fields" ? "kw get -f <alan>" : "kw get"} kullanin.`);
  }
  const name = decoded.file.name;
  // The producer may be another project member. Validate at the OS boundary,
  // including Windows forms even when this client runs on Unix.
  if (!name || name === "." || name === ".." || /[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name)
      || /[. ]$/.test(name) || /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name)) {
    throw new Error("Kayıttaki dosya adı geçersiz.");
  }
  const bytes = Buffer.from(decoded.file.data, "base64");
  if (bytes.length > MAX_FILE_SECRET_BYTES || bytes.toString("base64") !== decoded.file.data) {
    throw new Error("Dosya içeriği veya boyutu geçersiz.");
  }
  const resolved = target ? path.resolve(target) : path.resolve(decoded.file.name);
  const abs = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()
    ? path.join(resolved, name)
    : resolved;
  if (opts.overwrite && fs.existsSync(abs) && fs.lstatSync(abs).isSymbolicLink()) {
    throw new Error("Hedef dosya bir bağlantı olamaz.");
  }
  try {
    const flags = opts.overwrite
      ? fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | (fs.constants.O_NOFOLLOW ?? 0)
      : "wx";
    const descriptor = fs.openSync(abs, flags, 0o600);
    try {
      fs.writeFileSync(descriptor, bytes);
    } finally {
      fs.closeSync(descriptor);
    }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") {
      throw new Error("Hedef dosya mevcut. Üzerine yazmak için açıkça overwrite seçin.");
    }
    throw new Error("Dosya yazılamadı. Hedef yolu ve izinleri kendi terminalinizden kontrol edin.");
  }
  return { path: abs, fileName: decoded.file.name, size: bytes.length };
}

/**
 * Cok alanli kayit olusturur. Gizli alan (parola / ozel anahtar) ARGUMANDAN
 * ALINMAZ: yalnizca kullanicinin panosundan okunur; boylece deger modelin
 * baglamina hic girmez.
 */
export async function addStructuredSecret(params: {
  project: Project;
  env: Environment;
  keyName: string;
  type: string;
  /** Gizli olmayan alanlar (host, port, user, url, database, sslmode…). */
  fields: Record<string, string>;
  /** Panodan doldurulacak gizli alan; verilmezse pano kullanilmaz. */
  secretField?: string;
  /**
   * Gizli alanlar `fields` icinde gelebilir mi. YALNIZCA CLI'nin gizli
   * terminal istemi icin true'dur; MCP yolunda asla verilmez.
   */
  allowSecretFields?: boolean;
  name?: string;
  provider?: string;
  tags?: string[];
  notes?: string;
  sourceRef?: string;
  context?: SecretContext;
}): Promise<{ keyName: string; type: string; fields: string[]; ignored: string[] }> {
  const schema = getStructuredSecretSchema(params.type);
  if (!schema) {
    throw new Error(
      `Bilinmeyen cok alanli tip: ${params.type}. (${STRUCTURED_SECRET_SCHEMAS.map((s) => s.type).join("|")})`,
    );
  }

  // Gizli alanlar arguman olarak gelemez; gelirse yok sayilir ve bildirilir.
  const secretKeys = new Set(secretFieldKeys(schema.type));
  const fields: Record<string, string> = {};
  const ignored: string[] = [];
  for (const [key, value] of Object.entries(params.fields)) {
    if (secretKeys.has(key) && !params.allowSecretFields) {
      if ((value ?? "").trim()) ignored.push(key);
      continue;
    }
    fields[key] = value;
  }
  for (const spec of schema.fields) {
    if (!fields[spec.key] && spec.defaultValue) fields[spec.key] = spec.defaultValue;
  }

  if (params.secretField) {
    if (!secretKeys.has(params.secretField)) {
      throw new Error(
        `${params.secretField} gizli bir alan degil; panodan okunmaz. Gizli alanlar: ${[...secretKeys].join(", ")}`,
      );
    }
    const clipboard = await readClipboard();
    if (!clipboard) throw new Error("Pano bos. Kullanici gizli degeri once kopyalamali.");
    fields[params.secretField] = clipboard;
  }

  const problem = validateStructuredSecret(schema.type, fields);
  if (problem) throw new Error(problem);

  const { keyName, name, provider } = normalizeSecretMetadata({
    keyName: params.keyName,
    name: params.name ?? "",
    provider: params.provider ?? "",
  });
  const projectKey = await getProjectKey(params.project.id, { allowCreate: true });
  await api.createSecret(params.project.id, {
    name,
    provider,
    type: schema.type,
    environment: params.env,
    keyName,
    encryptedValue: await encryptSecretValue(encodeStructuredSecret(schema.type, fields), projectKey),
    tags: params.tags ?? [],
    notes: params.notes ?? "",
    sourceRef: params.sourceRef ?? "",
    context: {
      ...params.context,
      ...(fields.host ? { host: params.context?.host || fields.host } : {}),
      ...(schema.type === "ssh" ? { serverName: params.context?.serverName || name } : {}),
    },
  }, {
    contextIsAutomatic: !Object.values(params.context ?? {}).some((value) =>
      typeof value === "string" ? value.trim().length > 0 : Array.isArray(value) ? value.length > 0 : value !== undefined,
    ),
  });
  writeConfig({ defaultProject: params.project.id, defaultEnv: params.env });
  return {
    keyName,
    type: schema.type,
    fields: Object.keys(fields).filter((key) => (fields[key] ?? "").trim().length > 0),
    ignored,
  };
}
