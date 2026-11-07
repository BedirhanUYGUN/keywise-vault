import type { SecretType } from "./types.js";

/**
 * Yapistirilan bir degerden saglayici / tip / ad onerisi uretir (Faz 2c).
 *
 * Yalnizca onbek/format esler; deger sunucuya veya loga gitmez. Tanimazsa
 * null doner ve kullanici alanlari kendisi doldurur. Guven seviyesi UI'da
 * "otomatik dolduruldu, kontrol et" ipucu icin kullanilir.
 */
export type ProviderGuess = {
  provider: string;
  type: SecretType;
  name: string;
  keyName: string;
  confidence: "high" | "medium";
};

type Rule = {
  test: RegExp;
  guess: Omit<ProviderGuess, "confidence"> | ((match: RegExpMatchArray) => Omit<ProviderGuess, "confidence">);
  confidence?: ProviderGuess["confidence"];
};

const RULES: Rule[] = [
  { test: /^sk-ant-/, guess: { provider: "Anthropic", type: "key", name: "Anthropic API Key", keyName: "ANTHROPIC_API_KEY" } },
  { test: /^(sk|rk)_(live|test)_/, guess: { provider: "Stripe", type: "key", name: "Stripe Secret Key", keyName: "STRIPE_SECRET_KEY" } },
  { test: /^pk_(live|test)_/, guess: { provider: "Stripe", type: "key", name: "Stripe Publishable Key", keyName: "STRIPE_PUBLISHABLE_KEY" } },
  { test: /^whsec_/, guess: { provider: "Stripe", type: "key", name: "Stripe Webhook Secret", keyName: "STRIPE_WEBHOOK_SECRET" } },
  { test: /^(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/, guess: { provider: "GitHub", type: "token", name: "GitHub Token", keyName: "GITHUB_TOKEN" } },
  { test: /^github_pat_/, guess: { provider: "GitHub", type: "token", name: "GitHub Token", keyName: "GITHUB_TOKEN" } },
  { test: /^glpat-/, guess: { provider: "GitLab", type: "token", name: "GitLab Token", keyName: "GITLAB_TOKEN" } },
  { test: /^AKIA[0-9A-Z]{16}$/, guess: { provider: "AWS", type: "key", name: "AWS Access Key ID", keyName: "AWS_ACCESS_KEY_ID" } },
  { test: /^re_[A-Za-z0-9_-]{10,}/, guess: { provider: "Resend", type: "key", name: "Resend API Key", keyName: "RESEND_API_KEY" } },
  { test: /^SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/, guess: { provider: "SendGrid", type: "key", name: "SendGrid API Key", keyName: "SENDGRID_API_KEY" } },
  { test: /^xkeysib-/, guess: { provider: "Brevo", type: "key", name: "Brevo API Key", keyName: "BREVO_API_KEY" } },
  { test: /^xox[abprs]-/, guess: { provider: "Slack", type: "token", name: "Slack Token", keyName: "SLACK_BOT_TOKEN" } },
  { test: /^xapp-/, guess: { provider: "Slack", type: "token", name: "Slack App Token", keyName: "SLACK_APP_TOKEN" } },
  { test: /^AIza[0-9A-Za-z_-]{30,}/, guess: { provider: "Google", type: "key", name: "Google API Key", keyName: "GOOGLE_API_KEY" } },
  { test: /^ya29\./, guess: { provider: "Google", type: "token", name: "Google OAuth Token", keyName: "GOOGLE_OAUTH_TOKEN" } },
  { test: /^npm_[A-Za-z0-9]{30,}/, guess: { provider: "npm", type: "token", name: "npm Token", keyName: "NPM_TOKEN" } },
  { test: /^pypi-/, guess: { provider: "PyPI", type: "token", name: "PyPI Token", keyName: "PYPI_TOKEN" } },
  { test: /^hf_[A-Za-z0-9]{20,}/, guess: { provider: "Hugging Face", type: "token", name: "Hugging Face Token", keyName: "HF_TOKEN" } },
  { test: /^dop_v1_/, guess: { provider: "DigitalOcean", type: "token", name: "DigitalOcean Token", keyName: "DIGITALOCEAN_TOKEN" } },
  { test: /^(shpat|shpss|shpca)_/, guess: { provider: "Shopify", type: "token", name: "Shopify Access Token", keyName: "SHOPIFY_ACCESS_TOKEN" } },
  { test: /^sbp_[a-f0-9]{30,}/, guess: { provider: "Supabase", type: "token", name: "Supabase Access Token", keyName: "SUPABASE_ACCESS_TOKEN" } },
  { test: /^SK[0-9a-f]{32}$/, guess: { provider: "Twilio", type: "key", name: "Twilio API Key", keyName: "TWILIO_API_KEY" } },
  { test: /^rnd_[A-Za-z0-9]{20,}/, guess: { provider: "Render", type: "key", name: "Render API Key", keyName: "RENDER_API_KEY" } },
  { test: /^cfut_|^cfat_/, guess: { provider: "Cloudflare", type: "token", name: "Cloudflare API Token", keyName: "CLOUDFLARE_API_TOKEN" } },
  { test: /^sk-proj-[A-Za-z0-9_-]{20,}/, guess: { provider: "OpenAI", type: "key", name: "OpenAI API Key", keyName: "OPENAI_API_KEY" } },
  { test: /^sk-[A-Za-z0-9_-]{32,}$/, guess: { provider: "OpenAI", type: "key", name: "OpenAI API Key", keyName: "OPENAI_API_KEY" }, confidence: "medium" },
  // Baglanti dizeleri
  { test: /^postgres(ql)?:\/\//i, guess: { provider: "PostgreSQL", type: "endpoint", name: "PostgreSQL Bağlantısı", keyName: "DATABASE_URL" } },
  { test: /^mysql:\/\//i, guess: { provider: "MySQL", type: "endpoint", name: "MySQL Bağlantısı", keyName: "DATABASE_URL" } },
  { test: /^mongodb(\+srv)?:\/\//i, guess: { provider: "MongoDB", type: "endpoint", name: "MongoDB Bağlantısı", keyName: "MONGODB_URI" } },
  { test: /^rediss?:\/\//i, guess: { provider: "Redis", type: "endpoint", name: "Redis Bağlantısı", keyName: "REDIS_URL" } },
  { test: /^amqps?:\/\//i, guess: { provider: "RabbitMQ", type: "endpoint", name: "AMQP Bağlantısı", keyName: "AMQP_URL" } },
  {
    test: /^https?:\/\/[^\s]+/i,
    guess: (match) => {
      // Parse the authority: regex capture could mistake URL userinfo for a host.
      const host = new URL(match[0]).hostname.toLowerCase();
      const label = hostLabel(host);
      return {
        provider: label,
        type: "endpoint",
        name: `${label} URL`,
        keyName: `${toEnvName(label)}_URL`,
      };
    },
    confidence: "medium",
  },
  // JWT: uc base64url segment, ilki eyJ ile baslar
  {
    test: /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/,
    guess: { provider: "JWT", type: "token", name: "JWT Token", keyName: "JWT_TOKEN" },
    confidence: "medium",
  },
];

/**
 * Kurallarda gecen sabit saglayici adlari (host tabanli dinamik kural haric).
 * Ad/saglayici normalizasyonunun katalog cekirdegini olusturur (normalize.ts).
 */
export const DETECTED_PROVIDERS: readonly string[] = Array.from(
  new Set(
    RULES.map((rule) => (typeof rule.guess === "function" ? null : rule.guess.provider)).filter(
      (provider): provider is string => Boolean(provider),
    ),
  ),
);

export function detectProvider(rawValue: string): ProviderGuess | null {
  const value = rawValue.trim();
  if (!value) return null;
  for (const rule of RULES) {
    const match = value.match(rule.test);
    if (!match) continue;
    try {
      const guess = typeof rule.guess === "function" ? rule.guess(match) : rule.guess;
      return { ...guess, confidence: rule.confidence ?? "high" };
    } catch {
      // Malformed URLs must not throw an error containing their private input.
      continue;
    }
  }
  return null;
}

/**
 * Tek satir `KEY=value` (veya `export KEY=value`, `KEY: value`) ise ayirir.
 * Deger tirnaklari soyulur. Eslesmezse null.
 */
export function splitKeyValueLine(raw: string): { keyName: string; value: string } | null {
  const line = raw.trim();
  // URI semasi degerin parcasidir; https:// gibi girdiler KEY: value degildir.
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(line)) return null;
  const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*[=:]\s*(.+)$/s);
  if (!match) return null;
  let value = match[2].trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  if (!value) return null;
  return { keyName: match[1].toUpperCase(), value };
}

/** `STRIPE_SECRET_KEY` -> "Stripe Secret Key" */
export function humanizeKeyName(keyName: string): string {
  return keyName
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/** Bir girdiden tam oneri seti uretir: KEY=value satirini da anlar. */
export function suggestFromInput(raw: string): {
  value: string;
  guess: ProviderGuess | null;
  keyNameFromInput: string | null;
} {
  const pair = splitKeyValueLine(raw);
  const value = pair ? pair.value : raw.trim();
  const guess = detectProvider(value);
  return { value, guess, keyNameFromInput: pair?.keyName ?? null };
}

function hostLabel(host: string): string {
  const parts = host.split(".").filter(Boolean);
  // "api.acmehub.com.tr" -> acmehub (iki parcali ulke TLD'lerini atla)
  const secondLevel = new Set(["com", "co", "org", "net", "gov", "edu", "ac"]);
  let index = parts.length - 2;
  if (parts.length >= 3 && parts[parts.length - 1].length === 2 && secondLevel.has(parts[parts.length - 2])) {
    index = parts.length - 3;
  }
  const base = index >= 0 ? parts[index] : parts[0] ?? host;
  const cleaned = base.replace(/[^a-z0-9]/gi, "");
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : host;
}

function toEnvName(label: string): string {
  return label.replace(/[^A-Za-z0-9]+/g, "_").toUpperCase();
}
