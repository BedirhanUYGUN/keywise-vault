<div align="center">

<img src="docs/images/logo.png" alt="Keywise logo" width="88">

# Keywise

**A self-hosted, end-to-end encrypted vault for API keys, tokens and server credentials.**<br>
Web app, CLI and an MCP server that lets AI agents *use* a secret without ever receiving it.

[![CI](https://github.com/BedirhanUYGUN/keywise-vault/actions/workflows/ci.yml/badge.svg)](https://github.com/BedirhanUYGUN/keywise-vault/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-4f46e5.svg)](LICENSE)

[Live app](https://app.keywise.bedirhanuygun.com/) · [Website](https://keywise.bedirhanuygun.com/) · [Security model](SECURITY.md) · [Türkçe](README.tr.md)

</div>

![Keywise key list](docs/images/keys.png)

> The interface is in Turkish. All data in the screenshots is fake.

## Why

API keys end up in `.env` files, chat messages and notes. Since coding agents arrived, they end up in model context too. Keywise keeps them in one place with two rules:

1. **The server never sees a secret in plain text.** Records are encrypted in the browser or the CLI before they are sent.
2. **An agent can use a key without reading it.** The MCP tools inject a value into a process, a file or the clipboard, and return only the outcome.

## What it does

- **Records**: single values, multi-field records (SSH, database, login) and files up to 512 KB such as `.pem`, `.json` or `.jks`
- **Organisation**: projects and `local` / `dev` / `prod` environments, provider detection, version history, `.env` import and export
- **Teams**: companies, teams, e-mail-bound invites, read / edit / export permissions per environment, audit log and trash
- **CLI**: `kw run`, `kw env pull`, `kw ssh`, `kw dsn`
- **MCP server**: works with Claude Code, Codex and other stdio MCP clients

| Search or paste anything with <kbd>Ctrl</kbd>+<kbd>K</kbd> | Teams, environment permissions and pending key shares |
| --- | --- |
| ![Command palette](docs/images/command-palette.png) | ![Team access](docs/images/teams.png) |
| **Projects** | **Vault lock, recovery key and clipboard timeout** |
| ![Projects](docs/images/projects.png) | ![Security settings](docs/images/security-settings.png) |

<p align="center">
  <img src="docs/images/mobile-keys.png" alt="Key list on mobile" width="260">
  &nbsp;&nbsp;
  <img src="docs/images/mobile-security.png" alt="Security settings on mobile" width="260">
</p>

## How encryption works

One password produces two independent keys. One proves who you are, the other opens your vault. Only the first one leaves your device.

```mermaid
flowchart TB
  subgraph device["Your device (browser or CLI)"]
    direction TB
    PW["Password + e-mail"] -->|"PBKDF2-SHA-256, 600,000 rounds"| MK["Master key"]
    MK -->|"HKDF: auth"| AK["authKey"]
    MK -->|"HKDF: vault"| VK["vaultKey"]
    VK -->|"AES-256-GCM"| PRIV["Private key (ECDH P-256)"]
    REC["Recovery key, 160-bit random"] -->|"HKDF + AES-256-GCM"| PRIV
    PRIV -->|"ECDH + AES-256-GCM"| PK["Project key"]
    PK -->|"AES-256-GCM, fresh nonce"| SEC["Secret value"]
  end
  subgraph server["Server"]
    direction TB
    H["Argon2 hash of authKey"]
    C["Encrypted private key, project keys and secrets"]
  end
  AK ==>|"sent at login"| H
  PRIV -.->|"ciphertext only"| C
  PK -.->|"ciphertext only"| C
  SEC -.->|"ciphertext only"| C
```

| Step | Algorithm | Purpose |
| --- | --- | --- |
| Password stretching | PBKDF2-SHA-256, 600,000 iterations | Makes guessing a password expensive |
| Key separation | HKDF-SHA-256 with separate labels | `authKey` cannot be turned into `vaultKey` |
| Secrets | AES-256-GCM, random 96-bit nonce | Confidentiality and tamper detection |
| Sharing | ECDH P-256 + AES-256-GCM | Each member gets the project key wrapped for their own public key |
| Login verification | Argon2 over `authKey` | A database leak does not expose the login credential |
| Sessions | HttpOnly cookies, hashed refresh tokens with rotation | JavaScript cannot read tokens; replaying an old refresh token revokes that whole session |
| Recovery | 160-bit random key, shown once | Password reset without losing the vault |

This is what the database holds for one secret:

```json
{
  "key_name": "STRIPE_SECRET_KEY",
  "encryption_mode": "client",
  "encrypted_payload": {
    "scheme": "zkn-v1",
    "algorithm": "AES-256-GCM",
    "nonce": "Qbjqwl8Hs9DEEXPc",
    "ciphertext": "QAnBSwXrpX0mv1G7gMU8HgWV8TB1E6q2tPZrNLhXi835vj7bIw"
  }
}
```

**Know the limits.** Names, providers, descriptions, permissions and host addresses are *not* encrypted, because they are searchable. Keywise has not had an independent security audit. The full threat model, including what a malicious server could do, is in [SECURITY.md](SECURITY.md).

## Agents use keys, they don't read them

```mermaid
sequenceDiagram
  participant A as AI agent
  participant M as Keywise MCP (your machine)
  participant S as Keywise server
  participant C as Your command
  A->>M: run "npm run deploy" with CF_DNS_READ
  M->>S: fetch the record
  S-->>M: ciphertext
  M->>M: decrypt locally
  M->>C: start with the key as an environment variable
  C-->>M: exit code (output is discarded)
  M-->>A: exit code 0, injected: CF_DNS_READ
```

No MCP tool returns a value, and the test suite enforces that. It is not a sandbox: an agent that also has a general shell under your user can reach secrets in other ways. See [ADR-011](docs/adr/011-agent-context-and-output-boundary.md).

```bash
kw login --api http://localhost:8080/api
kw run -p storefront -e dev -- npm run dev      # inject an environment into a command
kw env pull -p storefront -e dev -o .env        # write a .env file
kw ssh PROD_SSH -p infrastructure -e prod       # connect with a stored SSH record
```

## Run it locally

You need Docker.

```bash
git clone https://github.com/BedirhanUYGUN/keywise-vault.git
cd keywise-vault
cp .env.docker.example .env
```

Fill in three values in `.env`:

```bash
python -c "import secrets; print(secrets.token_hex(24))"                                    # POSTGRES_PASSWORD
python -c "import secrets; print(secrets.token_urlsafe(64))"                                # JWT_SECRET_KEY
python -c "import base64, os; print(base64.urlsafe_b64encode(os.urandom(32)).decode())"     # SECRET_ENCRYPTION_KEY
```

```bash
docker compose up --build
```

Open <http://localhost:8080> and sign up. The verification e-mail arrives in the bundled test inbox at <http://localhost:8025>.

This setup is for local use. To put it on the internet, add HTTPS in front, set `APP_ENV=production` and `COOKIE_SECURE=true`, and configure a real mail provider.

## Architecture

```mermaid
flowchart LR
  W["Web app<br>React 19, TypeScript"] --> N["Nginx"]
  K["kw CLI and MCP server<br>Node.js"] --> N
  N --> R["FastAPI routes"]
  R --> SV["Services"]
  SV --> P["Access policy"]
  SV --> RP["Repositories"]
  RP --> DB[("PostgreSQL 17")]
  CR["@keywise/crypto<br>WebCrypto"] -.-> W
  CR -.-> K
```

The web app and the CLI share one crypto package, so there is a single implementation to review. Permission rules live in one policy class rather than in route handlers.

| Path | Contents |
| --- | --- |
| `apps/web` | React 19, Vite, Tailwind |
| `apps/api_py` | FastAPI, SQLAlchemy, Alembic |
| `apps/landing` | Static website |
| `packages/crypto` | Shared encryption and record schemas |
| `packages/keywise-mcp` | `kw` CLI and MCP server |
| `docs` | Guides and architecture decision records (Turkish) |

## Development

Node.js 22.12+, Python 3.11 and PostgreSQL 17. Setup: [API](apps/api_py/README.md) · [web](apps/web/README.md) · [CLI and MCP](packages/keywise-mcp/README.md)

```bash
npm ci && npm run build:crypto
npm run typecheck && npm test -w apps/web
npm test -w packages/keywise-mcp
cd apps/api_py && python -m pytest
```

More than 950 automated tests run in CI, together with dependency audits, secret scanning and image builds.

## Security

Please report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Bedirhan Uygun
