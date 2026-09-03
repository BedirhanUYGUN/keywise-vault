"""Ad ve saglayici normalizasyonu (Temizlik plani Adim 2).

Client tarafindaki `packages/crypto/src/normalize.ts` ile AYNI kurallari uygular:
API'den gelen duzensiz metadata da tek forma girer. Secret DEGERI bu modulden
gecmez; yalnizca ad/saglayici gibi acik metadata normalize edilir.

Iki dosya birlikte guncellenmelidir (kural degisirse ikisinde de degisir).
"""

import re
import unicodedata
from typing import Dict, Optional

_TURKISH_ASCII = {
    "ç": "c",
    "Ç": "C",
    "ğ": "g",
    "Ğ": "G",
    "ı": "i",
    "İ": "I",
    "ö": "o",
    "Ö": "O",
    "ş": "s",
    "Ş": "S",
    "ü": "u",
    "Ü": "U",
}

# detectProvider.ts kurallarindaki saglayicilar + normalize.ts'teki ek katalog.
_PROVIDER_CATALOG = [
    "Algolia",
    "Anthropic",
    "Apple",
    "Asana",
    "Atlassian",
    "Auth0",
    "AWS",
    "Azure",
    "Brevo",
    "Clerk",
    "Cloudflare",
    "Cloudinary",
    "Cohere",
    "Datadog",
    "DeepSeek",
    "DigitalOcean",
    "Discord",
    "Docker Hub",
    "Elasticsearch",
    "ElevenLabs",
    "Expo",
    "Figma",
    "Firebase",
    "Fly.io",
    "GitHub",
    "GitLab",
    "Google",
    "Google Cloud",
    "Grafana",
    "Groq",
    "Heroku",
    "Hugging Face",
    "Iyzico",
    "Jira",
    "JWT",
    "Linear",
    "LinkedIn",
    "Mailchimp",
    "Mailgun",
    "Meta",
    "Mistral",
    "MongoDB",
    "MySQL",
    "Neon",
    "Netlify",
    "Notion",
    "npm",
    "Okta",
    "Ollama",
    "OpenAI",
    "PayTR",
    "Pinecone",
    "PlanetScale",
    "Plaid",
    "Postmark",
    "PostgreSQL",
    "PyPI",
    "RabbitMQ",
    "Railway",
    "Redis",
    "Render",
    "Replicate",
    "Resend",
    "RevenueCat",
    "Sentry",
    "SendGrid",
    "Shopify",
    "Slack",
    "SQL Server",
    "SQLite",
    "Stripe",
    "Supabase",
    "Telegram",
    "Twilio",
    "Vercel",
    "X",
]

_PROVIDER_ALIASES = {
    "open ai": "OpenAI",
    "chat gpt": "OpenAI",
    "chatgpt": "OpenAI",
    "gpt": "OpenAI",
    "claude": "Anthropic",
    "github actions": "GitHub",
    "github action": "GitHub",
    "gh": "GitHub",
    "git hub": "GitHub",
    "amazon web services": "AWS",
    "amazon": "AWS",
    "s3": "AWS",
    "gcp": "Google Cloud",
    "google cloud platform": "Google Cloud",
    "postgres": "PostgreSQL",
    "psql": "PostgreSQL",
    "pg": "PostgreSQL",
    "mongo": "MongoDB",
    "ms sql": "SQL Server",
    "mssql": "SQL Server",
    "huggingface": "Hugging Face",
    "hf": "Hugging Face",
    "digital ocean": "DigitalOcean",
    "sendgrid mail": "SendGrid",
    "twitter": "X",
    "facebook": "Meta",
    "instagram": "Meta",
    "apple developer": "Apple",
    "docker": "Docker Hub",
    "dockerhub": "Docker Hub",
    "elastic": "Elasticsearch",
    "fly": "Fly.io",
    "revenue cat": "RevenueCat",
}


def fold_to_ascii(raw: str) -> str:
    """Turkce ve aksanli harfleri ASCII karsiligina indirger."""
    text = "".join(_TURKISH_ASCII.get(char, char) for char in str(raw or ""))
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def normalize_key_name(raw: str) -> str:
    """`personel ac token` -> `PERSONEL_AC_TOKEN`."""
    folded = fold_to_ascii(raw).upper()
    return re.sub(r"[^A-Z0-9]+", "_", folded).strip("_")


def _provider_lookup_key(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", fold_to_ascii(value).lower())


_PROVIDER_LOOKUP: Dict[str, str] = {}
for _canonical in _PROVIDER_CATALOG:
    _PROVIDER_LOOKUP[_provider_lookup_key(_canonical)] = _canonical
for _alias, _target in _PROVIDER_ALIASES.items():
    _PROVIDER_LOOKUP[_provider_lookup_key(_alias)] = _target


def normalize_provider(raw: str) -> str:
    """`OPENAI` / `open ai` -> `OpenAI`; katalogda yoksa yazildigi gibi kalir."""
    trimmed = re.sub(r"\s+", " ", str(raw or "").strip())
    if not trimmed:
        return ""
    return _PROVIDER_LOOKUP.get(_provider_lookup_key(trimmed), trimmed)


def humanize_key_name(key_name: str) -> str:
    """`STRIPE_SECRET_KEY` -> `Stripe Secret Key`."""
    parts = [part for part in key_name.lower().split("_") if part]
    return " ".join(part[:1].upper() + part[1:] for part in parts)


def normalize_secret_name(name: Optional[str], key_name: str) -> str:
    """Ad bossa `key_name`'den turetir."""
    trimmed = str(name or "").strip()
    if trimmed:
        return trimmed
    return humanize_key_name(key_name) if key_name else ""


# Cok alanli tipler (Kapsam genisletme plani Adim 1). Web/CLI tarafindaki
# `packages/crypto/src/secretFields.ts` semalari ile ayni adlar; sunucu icerigi
# gormez, yalnizca tip etiketini dogrular.
STRUCTURED_SECRET_TYPES = ("ssh", "database", "login")

_SECRET_TYPE_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]*$")


def normalize_secret_type(raw: str) -> str:
    """`SSH ` -> `ssh`; tip serbesttir ama slug bicimi zorunludur."""
    trimmed = fold_to_ascii(str(raw or "").strip()).lower()
    trimmed = re.sub(r"[\s]+", "-", trimmed)
    if not trimmed:
        raise ValueError("type must not be empty")
    if len(trimmed) > 100:
        raise ValueError("type must be at most 100 characters")
    if not _SECRET_TYPE_PATTERN.match(trimmed):
        raise ValueError("type may contain only letters, digits, '-' and '_'")
    return trimmed
