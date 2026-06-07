# Keywise

Keywise, kisiler ve ekipler icin API key, token ve ortam degiskenlerini guvenli sekilde yonetmeye yarayan web-only bir full-stack uygulamadir.

- Web: React 19 + Vite 7
- API: FastAPI + SQLAlchemy + Alembic
- DB: PostgreSQL 16
- Auth: JWT access/refresh token, web tarafinda httpOnly cookie
- Security: client-side encryption, AES-256-GCM, Argon2 password hashing
- Docker: PostgreSQL + API + web Nginx reverse proxy

## Docker ile Hizli Baslangic

1. Docker env dosyasini olusturun:

```powershell
Copy-Item .env.docker.example .env
```

2. `.env` icindeki secret degerlerini uretip degistirin:

```bash
python -c "import secrets; print(secrets.token_urlsafe(64))"
python -c "import base64, os; print(base64.urlsafe_b64encode(os.urandom(32)).decode())"
```

3. Sistemi baslatin:

```bash
docker compose up --build
```

Servisler:

- Web: `http://localhost:8080`
- API health: `http://localhost:4000/health`
- DB: `localhost:5432`

Web container Nginx ile static React build servis eder ve browser'dan gelen `/api/*` isteklerini API container'ina proxy'ler. Bu nedenle Docker ortaminda frontend icin varsayilan API base URL `/api` olur.

## Opsiyonel Seed Data

Migration `docker compose up` sirasinda otomatik calisir. Demo/test kullanicilari istenirse API container uzerinden seed calistirilabilir:

```bash
docker compose exec api python scripts/seed_dev.py
```

Varsayilan test kullanicilari:

- `admin@company.local / admin123`
- `member@company.local / member123`
- `viewer@company.local / viewer123`

## Manuel Gelistirme

Gereksinimler:

- Node.js 20+
- Python 3.11+
- PostgreSQL veya Docker ile ayaga kalkmis DB

Kurulum:

```bash
npm install
python -m venv apps/api_py/.venv
apps/api_py/.venv/Scripts/activate
pip install -e "apps/api_py[dev]"
python apps/api_py/scripts/migrate.py
python apps/api_py/scripts/run_dev.py
npm run dev:web
```

Manuel gelistirmede:

- API: `http://localhost:4000`
- Web: `http://localhost:5173`

## Ortam Degiskenleri

Docker icin root `.env` dosyasi kullanilir. Baslangic sablonu:

```bash
.env.docker.example
```

Backend icin temel degiskenler:

- `DATABASE_URL` veya Docker icin `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`
- `JWT_SECRET_KEY`
- `SECRET_ENCRYPTION_KEY`
- `CORS_ORIGINS`
- `FRONTEND_URL`
- `COOKIE_SECURE`
- `COOKIE_SAMESITE`

Web icin temel degiskenler:

- `VITE_API_BASE_URL`
- `VITE_SUPABASE_AUTH_ENABLED`
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Production ortaminda default veya ornek secret kullanmayin.

## Proje Yapisi

```text
Keywise/
  apps/
    api_py/       FastAPI backend (SecretService/ProjectService/VaultService + repository split)
    web/          React web uygulamasi (Vite + http.ts altyapisi + domain API modulleri)
    landing/      Statik tanitim sitesi (Cloudflare Pages hedefli)
  docs/           Mimari haritalar, ADR'ler, runbook'lar ve kullanim kilavuzlari
  docker-compose.yml  PostgreSQL + migrate + API + web stack'i
  Dockerfile          API image
  .env.docker.example Docker compose icin sablon
  LICENSE             MIT
```

Backend katmani (`apps/api_py/app/`):

```text
api/routes/         FastAPI route'lari (HTTP adapter)
services/           SecretService, ProjectService, VaultService, auth_service, registration_service
services/policies/  ProjectAccessPolicy
services/email/     EmailProvider strategy (Resend, SMTP)
services/export/    ExportFormatter strategy (env, json) — zero-knowledge export icin hazirlik
db/repositories/    secret_repo, project_repo, membership_repo, invite_repo, service_token_repo,
                    vault_repo, audit_repo, users_repo, domain_repo (cross-domain helpers)
db/models/          SQLAlchemy modelleri + OneTimeTokenMixin
core/               config, security, crypto, errors (AppError ailesi), logging, rate_limit
```

Web katmani (`apps/web/src/`):

```text
core/api/           http.ts (alt katman) + auth/meApi/vaultApi/projectsApi/secretsApi/
                    auditApi/usersApi/organizationsApi/dashboardApi/errorReporting + client.ts (re-export)
core/auth/          AuthContext, RouteGuards
core/crypto/        vaultCrypto, vaultIdentity, vaultSession, secretTransfer
core/hooks/         usePolling (visibility-aware)
core/ui/            Reusable bilesenler (Modal, ExportModal, ImportModal, LiveDashboard, ...)
core/typeGuards.ts  Domain string-union'lar icin runtime guard'lar
core/layout/        MainLayout + navItems (hesap tipine gore nav/erisim)
features/           Sayfa bazli moduller (auth, projects, team-access, settings,
                    audit, activity/Gecmisim, ...)
```

## Test ve Dogrulama

Web (mevcut basari kriterleri: typecheck temiz + 94 vitest test):

```bash
npm run typecheck -w apps/web   # tsc --noEmit
npm test -w apps/web            # vitest run
npm run build -w apps/web       # tsc -b && vite build
```

API (mevcut basari kriteri: 152 pytest test):

```bash
cd apps/api_py
python -m pytest
```

Tum stack (Docker):

```bash
docker compose --env-file .env.docker.example config   # syntax/env dogrulama
docker compose up --build                              # gercek calistirma
```

## Guvenlik Ozeti

- Secret degerleri veritabaninda AES-256-GCM ile sifrelenir.
- Parolalar Argon2 ile hashlenir.
- Refresh token'lar veritabaninda hashli saklanir.
- Web istemcisi token'i localStorage veya sessionStorage icinde saklamaz.
- Browser auth akisi httpOnly cookie ile calisir.
- CORS wildcard (`*`) kullanimi config seviyesinde engellenir.
- Production modunda `/docs`, `/redoc`, `/openapi.json` kapatilir.

## Lisans

MIT. Detaylar icin `LICENSE` dosyasina bakin.
