# SirIKI Secret Management Dashboard

SirIKI, takimlar icin API key, token ve ortam degiskenlerini guvenli sekilde yonetmeye yarayan web-only bir full-stack uygulamadir.

- Web: React 19 + Vite 7
- API: FastAPI + SQLAlchemy + Alembic
- DB: PostgreSQL 16
- Auth: JWT access/refresh token, web tarafinda httpOnly cookie
- Security: AES-256-GCM secret encryption, Argon2 password hashing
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
Secret-Management-Dashboard-Desktop/
  apps/
    api_py/       FastAPI backend
    web/          React web uygulamasi
  docs/           Mimari, plan ve release dokumanlari
  docker-compose.yml
  Dockerfile      API image
  .env.docker.example
```

## Test ve Dogrulama

Web:

```bash
npm run typecheck -w apps/web
npm test -w apps/web
npm run build -w apps/web
```

API:

```bash
cd apps/api_py
python -m pytest
```

Docker config:

```bash
docker compose --env-file .env.docker.example config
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
