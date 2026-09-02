import { DETECTED_PROVIDERS, humanizeKeyName } from "./detectProvider.js";

/**
 * Ad ve saglayici normalizasyonu (Temizlik plani Adim 2).
 *
 * `detectProvider` DEGERDEN tahmin yapar; buradaki fonksiyonlar ise kullanicinin
 * YAZDIGI metni standarda ceker. Ikisi bagimsizdir: normalize hicbir zaman deger
 * gormez, bu yuzden tarayicida, CLI'da ve backend'de ayni kurallar gecerlidir.
 */

const TURKISH_ASCII: Record<string, string> = {
  ç: "c",
  Ç: "C",
  ğ: "g",
  Ğ: "G",
  ı: "i",
  İ: "I",
  ö: "o",
  Ö: "O",
  ş: "s",
  Ş: "S",
  ü: "u",
  Ü: "U",
};

/** Turkce ve aksanli harfleri ASCII karsiligina indirger. */
export function foldToAscii(raw: string): string {
  return String(raw ?? "")
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (char) => TURKISH_ASCII[char] ?? char)
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

/**
 * `personel ac token` -> `PERSONEL_AC_TOKEN`
 *
 * Bosluk/tire/nokta gibi ayiricilar `_` olur, harfler buyur, Turkce karakterler
 * ASCII'ye duser, art arda gelen `_` tekile iner, bas/son `_` kirpilir.
 */
export function normalizeKeyName(raw: string): string {
  return foldToAscii(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** Ad zaten standarda uyuyor mu (bos ad uymaz sayilir). */
export function isNormalizedKeyName(raw: string): boolean {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return false;
  return normalizeKeyName(trimmed) === trimmed;
}

/**
 * Katalog: `detectProvider` kurallarindaki adlar + elle eklenen yaygin
 * saglayicilar. Kanonik yazim buradaki dizidir.
 */
const EXTRA_PROVIDERS = [
  "Figma",
  "Vercel",
  "Netlify",
  "Cloudflare",
  "Notion",
  "Linear",
  "Asana",
  "Jira",
  "Atlassian",
  "Sentry",
  "Datadog",
  "Grafana",
  "Firebase",
  "Google Cloud",
  "Azure",
  "Heroku",
  "Railway",
  "Fly.io",
  "Docker Hub",
  "Expo",
  "RevenueCat",
  "Apple",
  "Discord",
  "Telegram",
  "Meta",
  "X",
  "LinkedIn",
  "Auth0",
  "Clerk",
  "Okta",
  "Algolia",
  "Cloudinary",
  "Mailgun",
  "Postmark",
  "Mailchimp",
  "Plaid",
  "Iyzico",
  "PayTR",
  "Elasticsearch",
  "PlanetScale",
  "Neon",
  "Pinecone",
  "Replicate",
  "ElevenLabs",
  "Groq",
  "Mistral",
  "Cohere",
  "DeepSeek",
  "Ollama",
  "SQLite",
  "SQL Server",
] as const;

/** Kanonik saglayici adlari (alias cozumlemesinin hedefi). */
export const PROVIDER_CATALOG: readonly string[] = Array.from(
  new Set<string>([...DETECTED_PROVIDERS, ...EXTRA_PROVIDERS]),
).sort((a, b) => a.localeCompare(b, "en"));

/** Katalogda kanonik adla eslesmeyen yaygin yazimlar. */
const PROVIDER_ALIASES: Record<string, string> = {
  openai: "OpenAI",
  "open ai": "OpenAI",
  "chat gpt": "OpenAI",
  chatgpt: "OpenAI",
  gpt: "OpenAI",
  claude: "Anthropic",
  anthropic: "Anthropic",
  "github actions": "GitHub",
  "github action": "GitHub",
  gh: "GitHub",
  "git hub": "GitHub",
  "amazon web services": "AWS",
  amazon: "AWS",
  s3: "AWS",
  gcp: "Google Cloud",
  "google cloud platform": "Google Cloud",
  postgres: "PostgreSQL",
  psql: "PostgreSQL",
  pg: "PostgreSQL",
  mongo: "MongoDB",
  "ms sql": "SQL Server",
  mssql: "SQL Server",
  "hugging face": "Hugging Face",
  huggingface: "Hugging Face",
  hf: "Hugging Face",
  "digital ocean": "DigitalOcean",
  "sendgrid mail": "SendGrid",
  twitter: "X",
  facebook: "Meta",
  instagram: "Meta",
  "apple developer": "Apple",
  docker: "Docker Hub",
  dockerhub: "Docker Hub",
  elastic: "Elasticsearch",
  fly: "Fly.io",
  "revenue cat": "RevenueCat",
};

function providerLookupKey(value: string): string {
  return foldToAscii(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

const PROVIDER_LOOKUP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const canonical of PROVIDER_CATALOG) {
    map.set(providerLookupKey(canonical), canonical);
  }
  for (const [alias, canonical] of Object.entries(PROVIDER_ALIASES)) {
    map.set(providerLookupKey(alias), canonical);
  }
  return map;
})();

/**
 * `OPENAI` / `open ai` / `Open  AI` -> `OpenAI`; `FİGMA` -> `Figma`.
 *
 * Katalogda yoksa kullanicinin yazdigi hali korunur (yalnizca bosluklar
 * sadelestirilir) — uydurma yapilmaz.
 */
export function normalizeProvider(raw: string): string {
  const trimmed = String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ");
  if (!trimmed) return "";
  return PROVIDER_LOOKUP.get(providerLookupKey(trimmed)) ?? trimmed;
}

/** Saglayici zaten kanonik yazimda mi (bos deger "uyumlu" sayilir). */
export function isNormalizedProvider(raw: string): boolean {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return true;
  return normalizeProvider(trimmed) === trimmed;
}

export type SecretMetadataInput = {
  keyName: string;
  name?: string;
  provider?: string;
};

export type NormalizedSecretMetadata = {
  keyName: string;
  name: string;
  provider: string;
};

/**
 * Form/API girdisini tek forma ceker. Ad bossa `keyName`'den turetilir
 * (`STRIPE_SECRET_KEY` -> "Stripe Secret Key").
 */
export function normalizeSecretMetadata(input: SecretMetadataInput): NormalizedSecretMetadata {
  const keyName = normalizeKeyName(input.keyName);
  const name = String(input.name ?? "").trim();
  return {
    keyName,
    name: name || (keyName ? humanizeKeyName(keyName) : ""),
    provider: normalizeProvider(input.provider ?? ""),
  };
}

/** Kayit standarda uymuyorsa true (Anahtarlar sayfasindaki "Duzelt" rozeti). */
export function needsMetadataFix(input: SecretMetadataInput): boolean {
  const normalized = normalizeSecretMetadata(input);
  return (
    normalized.keyName !== String(input.keyName ?? "").trim() ||
    normalized.name !== String(input.name ?? "").trim() ||
    normalized.provider !== String(input.provider ?? "").trim()
  );
}
