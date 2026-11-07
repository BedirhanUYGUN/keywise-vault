/**
 * Cok alanli secret tipleri (Kapsam genisletme plani Adim 1).
 *
 * Bir kayit tek dize yerine alan kumesi tutabilir. Sifreli zarfin *icerigi*
 * JSON olur; kripto cekirdegine (ADR-004/009) hic dokunulmaz — sunucu yine
 * opak bir ciphertext gorur.
 *
 * Bu dosya tek kaynaktir: web formu, detay modali ve CLI/MCP ayni semayi
 * buradan okur.
 */

export type SecretFieldKind = "text" | "password" | "number" | "multiline";

export type SecretFieldSpec = {
  key: string;
  label: string;
  kind: SecretFieldKind;
  /** Kayit olustururken zorunlu mu. */
  required?: boolean;
  /**
   * Bu alan gizli mi. Gizli alanlar modele hicbir zaman donmez; gizli
   * OLMAYANLAR (host, port, user, url, database) baglanti baglami sayilir ve
   * okunabilir — bu ayrimin tek kaynagi burasidir.
   */
  secret?: boolean;
  placeholder?: string;
  /** Varsayilan deger (ornegin SSH portu 22). */
  defaultValue?: string;
  /**
   * Ayni gruptaki alanlardan en az biri dolu olmali (ornegin SSH'ta
   * parola *veya* ozel anahtar).
   */
  eitherGroup?: string;
};

export type StructuredSecretSchema = {
  type: string;
  label: string;
  /** ENV/Python/Node kopyalamasinda tek deger istendiginde kullanilan alan. */
  primaryField: string;
  fields: SecretFieldSpec[];
};

/** Zarfin icindeki JSON'u duz metinden ayiran isaret. */
export const STRUCTURED_SECRET_MARKER = "kw.fields/v1";

export type StructuredSecretEnvelope = {
  kw: typeof STRUCTURED_SECRET_MARKER;
  type: string;
  fields: Record<string, string>;
};

export const STRUCTURED_SECRET_SCHEMAS: StructuredSecretSchema[] = [
  {
    type: "ssh",
    label: "SSH erişimi",
    primaryField: "password",
    fields: [
      {
        key: "host",
        label: "Sunucu",
        kind: "text",
        required: true,
        placeholder: "1.2.3.4 veya sunucu.example.com",
      },
      { key: "port", label: "Port", kind: "number", defaultValue: "22", placeholder: "22" },
      { key: "user", label: "Kullanıcı", kind: "text", required: true, placeholder: "root" },
      { key: "password", label: "Parola", kind: "password", secret: true, eitherGroup: "auth" },
      {
        key: "privateKey",
        label: "Özel anahtar",
        kind: "multiline",
        secret: true,
        eitherGroup: "auth",
        placeholder: "-----BEGIN OPENSSH PRIVATE KEY-----",
      },
      { key: "knownHosts", label: "known_hosts satırı", kind: "multiline" },
    ],
  },
  {
    type: "database",
    label: "Veritabanı",
    primaryField: "password",
    fields: [
      {
        key: "host",
        label: "Sunucu",
        kind: "text",
        required: true,
        placeholder: "db.example.com",
      },
      { key: "port", label: "Port", kind: "number", defaultValue: "5432", placeholder: "5432" },
      { key: "user", label: "Kullanıcı", kind: "text", required: true },
      { key: "password", label: "Parola", kind: "password", secret: true, required: true },
      { key: "database", label: "Veritabanı adı", kind: "text", required: true },
      { key: "sslmode", label: "SSL modu", kind: "text", placeholder: "require" },
    ],
  },
  {
    type: "login",
    label: "Panel girişi",
    primaryField: "password",
    fields: [
      {
        key: "url",
        label: "Adres",
        kind: "text",
        required: true,
        placeholder: "https://panel.example.com",
      },
      { key: "username", label: "Kullanıcı adı", kind: "text", required: true },
      { key: "password", label: "Parola", kind: "password", secret: true, required: true },
      { key: "totp", label: "TOTP anahtarı", kind: "password", secret: true },
    ],
  },
];

const SCHEMA_BY_TYPE = new Map(STRUCTURED_SECRET_SCHEMAS.map((schema) => [schema.type, schema]));

export function getStructuredSecretSchema(type: string): StructuredSecretSchema | null {
  return SCHEMA_BY_TYPE.get(type.trim().toLowerCase()) ?? null;
}

export function isStructuredSecretType(type: string): boolean {
  return SCHEMA_BY_TYPE.has(type.trim().toLowerCase());
}

/** Sema alanlarinin varsayilanlariyla bos bir form nesnesi uretir. */
export function emptyStructuredFields(type: string): Record<string, string> {
  const schema = getStructuredSecretSchema(type);
  if (!schema) return {};
  const result: Record<string, string> = {};
  for (const field of schema.fields) result[field.key] = field.defaultValue ?? "";
  return result;
}

/**
 * Alanlari sifrelenecek duz metne cevirir: sema sirasina gore, bos alanlar
 * atilarak. Deger yine tek bir opak dizedir.
 */
export function encodeStructuredSecret(type: string, fields: Record<string, string>): string {
  const schema = getStructuredSecretSchema(type);
  const keys = schema ? schema.fields.map((field) => field.key) : Object.keys(fields);
  const payload: Record<string, string> = {};
  for (const key of keys) {
    const value = (fields[key] ?? "").trim();
    if (value) payload[key] = value;
  }
  const envelope: StructuredSecretEnvelope = {
    kw: STRUCTURED_SECRET_MARKER,
    type: schema ? schema.type : type.trim().toLowerCase(),
    fields: payload,
  };
  return JSON.stringify(envelope);
}

/** Dosya sirri zarfi (Kapsam genisletme plani Adim 3). */
export const FILE_SECRET_MARKER = "kw.file/v1";

/** Dosya sirlari icin kullanilan tip etiketi. */
export const FILE_SECRET_TYPE = "file";

export type FileSecretEnvelope = {
  kw: typeof FILE_SECRET_MARKER;
  /** Orijinal dosya adi (orn. service-account.json). */
  name: string;
  /** MIME turu; bilinmiyorsa application/octet-stream. */
  mime: string;
  /** Ham (base64 oncesi) bayt sayisi. */
  size: number;
  /** Dosya icerigi, standart base64. */
  data: string;
};

export type FileSecretContent = Omit<FileSecretEnvelope, "kw">;

/** Dosya icerigini sifrelenecek duz metne cevirir. */
export function encodeFileSecret(file: {
  name: string;
  mime?: string;
  size: number;
  data: string;
}): string {
  const envelope: FileSecretEnvelope = {
    kw: FILE_SECRET_MARKER,
    name: file.name.trim() || "dosya",
    mime: (file.mime ?? "").trim() || "application/octet-stream",
    size: file.size,
    data: file.data,
  };
  return JSON.stringify(envelope);
}

export type DecodedSecretValue =
  | { kind: "single"; value: string }
  | { kind: "fields"; type: string; fields: Record<string, string> }
  | { kind: "file"; file: FileSecretContent };

/**
 * Cozulmus degeri okur. Isaretli JSON degilse kayit eskisi gibi duz dizedir —
 * bu sayede mevcut kayitlar hic bozulmaz.
 */
export function decodeSecretValue(plaintext: string): DecodedSecretValue {
  const trimmed = plaintext.trim();
  if (!trimmed.startsWith("{")) return { kind: "single", value: plaintext };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { kind: "single", value: plaintext };
  }
  if (typeof parsed !== "object" || parsed === null) return { kind: "single", value: plaintext };

  const marker = (parsed as { kw?: unknown }).kw;
  if (marker === FILE_SECRET_MARKER) {
    const file = parsed as FileSecretEnvelope;
    return {
      kind: "file",
      file: {
        name: String(file.name ?? "dosya"),
        mime: String(file.mime ?? "application/octet-stream"),
        size: Number.isFinite(file.size) ? Number(file.size) : 0,
        data: typeof file.data === "string" ? file.data : "",
      },
    };
  }
  if (marker !== STRUCTURED_SECRET_MARKER) return { kind: "single", value: plaintext };

  const envelope = parsed as StructuredSecretEnvelope;
  const fields: Record<string, string> = {};
  if (envelope.fields && typeof envelope.fields === "object") {
    for (const [key, value] of Object.entries(envelope.fields)) {
      if (typeof value === "string") fields[key] = value;
    }
  }
  return { kind: "fields", type: String(envelope.type ?? ""), fields };
}

/** Dosya sirlarinin boyut siniri (duz metin, bayt). Sunucu tarafiyla ayni. */
export const MAX_FILE_SECRET_BYTES = 512 * 1024;

/** Semada gizli isaretli alan adlari (password, privateKey, totp…). */
export function secretFieldKeys(type: string): string[] {
  const schema = getStructuredSecretSchema(type);
  return (schema?.fields ?? []).filter((field) => field.secret).map((field) => field.key);
}

/**
 * Gizli OLMAYAN alanlar: baglanti baglami (host, port, user, url, database).
 * URL yalniz HTTP(S) origin olarak acilir; kimlik bilgisi, path, query ve hash
 * gizli kalir. Ham alan ve sifreli payload degistirilmez.
 * Semada tanimsiz alanlar guvenli tarafta kalmak icin gizli sayilir.
 */
export function publicStructuredFields(
  type: string,
  fields: Record<string, string>,
): Record<string, string> {
  const schema = getStructuredSecretSchema(type);
  if (!schema) return {};
  const out: Record<string, string> = {};
  for (const spec of schema.fields) {
    if (spec.secret) continue;
    let value = (fields[spec.key] ?? "").trim();
    if (schema.type === "login" && spec.key === "url") {
      // WHATWG also accepts shorthand and repairs backslashes/control characters.
      // Require an explicit absolute URL before publishing any derived location.
      if (!/^https?:\/\/[^/\\]/i.test(value) || /[\\\u0000-\u001f\u007f]/.test(value)) continue;
      try {
        const url = new URL(value);
        value = url.protocol === "https:" || url.protocol === "http:" ? url.origin : "";
      } catch {
        // Never expose the raw input when parsing fails.
        value = "";
      }
    }
    if (value) out[spec.key] = value;
  }
  return out;
}

/** Tek deger beklenen yerlerde (ENV/Python/Node cikti) kullanilacak alan. */
export function structuredSecretPrimaryValue(decoded: DecodedSecretValue): string {
  if (decoded.kind === "single") return decoded.value;
  // Dosya icerigi tek satirlik ciktilara konmaz; cagiran ayrica ele alir.
  if (decoded.kind === "file") return "";
  const schema = getStructuredSecretSchema(decoded.type);
  if (schema) {
    const primary = decoded.fields[schema.primaryField];
    if (primary) return primary;
  }
  const first = Object.values(decoded.fields).find((value) => value.length > 0);
  return first ?? "";
}

/**
 * Alanlari sema sirasinda, etiketleriyle birlikte dondurur. Semada olmayan
 * alanlar (eski/serbest kayitlar) sona eklenir.
 */
export function listStructuredSecretFields(
  type: string,
  fields: Record<string, string>,
): Array<{ spec: SecretFieldSpec; value: string }> {
  const schema = getStructuredSecretSchema(type);
  const seen = new Set<string>();
  const rows: Array<{ spec: SecretFieldSpec; value: string }> = [];
  for (const spec of schema?.fields ?? []) {
    seen.add(spec.key);
    const value = fields[spec.key] ?? "";
    if (value) rows.push({ spec, value });
  }
  for (const [key, value] of Object.entries(fields)) {
    if (seen.has(key) || !value) continue;
    rows.push({ spec: { key, label: key, kind: "text" }, value });
  }
  return rows;
}

/**
 * Form dogrulamasi: eksik zorunlu alan veya bos "en az biri" grubu icin
 * kullaniciya gosterilecek mesaji dondurur; sorun yoksa null.
 */
export function validateStructuredSecret(
  type: string,
  fields: Record<string, string>,
): string | null {
  const schema = getStructuredSecretSchema(type);
  if (!schema) return null;
  const missing = schema.fields
    .filter((field) => field.required && !(fields[field.key] ?? "").trim())
    .map((field) => field.label);
  if (missing.length > 0) return `Zorunlu alanlar eksik: ${missing.join(", ")}`;

  const groups = new Map<string, SecretFieldSpec[]>();
  for (const field of schema.fields) {
    if (!field.eitherGroup) continue;
    const list = groups.get(field.eitherGroup) ?? [];
    list.push(field);
    groups.set(field.eitherGroup, list);
  }
  for (const list of groups.values()) {
    if (list.some((field) => (fields[field.key] ?? "").trim())) continue;
    const labels = list.map((field) => field.label).join(" veya ");
    return `Şu alanlardan en az biri doldurulmalı: ${labels}`;
  }
  return null;
}
