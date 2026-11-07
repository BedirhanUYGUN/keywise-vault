# Keywise

Keywise, kisiler ve ekipler icin API key, token, ortam degiskeni, sunucu/veritabani girisi ve
kimlik dosyalarini **uctan uca sifreli** yonetmeye yarayan web-only bir full-stack uygulamadir.

Gizli degerler tarayicida (veya CLI surecinde) sifrelenir. Arama icin kullanilan ad, saglayici
ve `context` (aciklama, izin, kaynak, sunucu/proje envanteri) acik metadata'dir; credential icermez.

| Katman | Teknoloji |
|---|---|
| Web | React 19 + Vite 7 + TypeScript |
| API | FastAPI + SQLAlchemy + Alembic |
| DB | PostgreSQL 16 |
| Kripto cekirdegi | `packages/crypto` (WebCrypto; tarayici + Node 20+) |
| CLI / MCP | `packages/keywise-mcp` (`kw` komutu + Claude Code/Codex stdio MCP sunucusu) |
| Tanitim sitesi | `apps/landing` (statik, Cloudflare Pages) |
| Dagitim | Docker Compose: PostgreSQL + API + Nginx web |

## Ne Saklanabilir

- **Tek degerli kayit** — API key, token, parola, ortam degiskeni.
- **Cok alanli kayit** — `ssh` (host/port/user/parola/ozel anahtar), `database`
  (host/port/user/parola/veritabani/sslmode), `login` (url/kullanici/parola/TOTP).
  Semadaki alanlar `secret: true` ile isaretlenir: gizli olmayan alanlar (host, port, user,
  url, database) baglanti baglami sayilir ve okunabilir; login URL'sinin acik izdushumu yalniz
  HTTP(S) origin'idir (sema/host/port); tam URL sifreli payload'da kalir. Gizli alan degerleri normal MCP
  yanitina konmaz. Kullanicinin web reveal ve terminal cikisi ayri kullanim yollaridir.
- **Dosya sirri** — `.json`, `.pem`, `.jks`, `.env` (en fazla 512 KB); icerik diske yazilir,
  sohbete veya loga dusmez.
- **"Nerede kullaniliyor" isaretcisi** — her kayit `source_ref` ile bir runbook satirina
  baglanabilir (`secrets/tbr-project.md#deploy`); runbook'un kendisi Keywise'a tasinmaz.

## Guvenlik Modeli

- **Tek sifre modeli (ADR-009)**: Sunucuya ham sifre degil `kw2.` prefix'li turetilmis authKey
  gider. Vault anahtari ayni sifreden istemcide turetilir ve sunucuya hic gitmez.
- **Kurtarma anahtari**: Sifre sifirlamada vault'u kurtaran tek yol; yoksa vault silinir.
- **Zero-knowledge payload**: Secret degerleri istemcide sifrelenir (`zkn-v2`), API ve veritabani
  yalnizca sifreli payload gorur. Sunucu tarafinda ayrica AES-256-GCM uygulanir.
- Parolalar Argon2 ile hashlenir; refresh token'lar veritabaninda hashli saklanir.
- Web istemcisi token'i localStorage/sessionStorage'da tutmaz; httpOnly cookie kullanilir.
- CORS wildcard karakteri config seviyesinde engellenir.
- Production modunda `/docs`, `/redoc`, `/openapi.json` kapatilir.
- Her reveal/kopyalama audit kaydina duser.
- `/me/export`, her proje/ortam icin hem `can_read_env` hem `can_export_env` ister;
  sifreli degerler de bu iki yetkiye tabidir.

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

Web container Nginx ile static React build servis eder ve browser'dan gelen `/api/*` isteklerini
API container'ina proxy'ler. Bu nedenle Docker ortaminda frontend icin varsayilan API base URL
`/api` olur.

## Opsiyonel Seed Data

Migration `docker compose up` sirasinda otomatik calisir. Demo/test kullanicilari istenirse API
container uzerinden seed calistirilabilir:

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

> `packages/crypto` ve `packages/keywise-mcp` derlenmis `dist/` uzerinden calisir. `src/`
> degistiginde `npm run build:crypto` (ve gerekiyorsa `npm run build -w packages/keywise-mcp`)
> calistirilmalidir; aksi halde CLI/MCP eski kodu kullanir.

## CLI ve MCP (`kw`)

`packages/keywise-mcp` ayni kayitlari terminalden ve Claude Code'dan **degerlerini gostermeden**
kullandirir.

```bash
npm run build:crypto
npm run build -w packages/keywise-mcp
npm link -w packages/keywise-mcp     # istege bagli: global kw

kw login                             # sifre terminalde sorulur
kw ls -p tbr -e dev
kw search --provider cloudflare --permission Zone:DNS:Read
kw search --type ssh --host 203.0.113.10
kw context PROD_SSH --file ./server-context.json
kw get STRIPE_SECRET_KEY             # panoya kopyalar (30 sn)
kw describe PROD_SSH                 # baglanti bilgileri; parola gosterilmez
kw ssh PROD_SSH -- docker ps         # uzak komut (ozel anahtar varsa)
kw dsn ANALYTICS_DB                  # baglanti dizesini panoya kopyalar
kw get GCP_SA --out ./sa.json        # dosya sirrini diske yazar (600)
kw env pull -p tbr -e dev -o .env
kw run -p tbr -e dev -- npm run dev
```

MCP tarafinda `get_value` benzeri bir arac **yoktur**: degerler Keywise -> surec -> hedef
(dosya / process env / pano / uzak sunucu) akar, modele yalnizca adlar, sayilar, yollar ve
acik baglam doner. Genel run/SSH komutlari yalniz durum dondurur; stdout/stderr atilir,
ham calistirma hatalari aktarilmaz. Kural `mcp-tools.test.ts` ve `agent-execution.test.ts` ile korunur.

Belirli bir token icin `keywise_run_with_key` kesin secilmis tek kaydi/alanini komutun bekledigi
env adiyla verir; projenin diger Keywise anahtarlarini cozmez. `keywise_run` tum proje ortami
gerektiginde kullanilir. Iki yol da mevcut surec ortamini devralir ve yalniz durum dondurur.

Ayni kullaniciyla genel kabuk/dosya/pano erisimi olan agent'a karsi OS izolasyonu saglanmaz.
Dosya cikisi diger araclarla okunabilir; serbest komut env degerlerini ag veya diske aktarabilir.
`context.permissions` secim bilgisidir, saglayici yetkisini uygulamaz. Sunucu envanteri kullanici
girisidir; canli kesif yapilmaz. Yeni API icin `0021` migration'i dagitimdan once gerekir.

Oturumlu `GET /me/capabilities`, `secretContext`, `secretContextFilters` ve `secretIdSearch`
destegini bildirir. Yalniz `404` eski API sayilir; diger hatalarda islem durur. Desteklenmeyen
acik baglam veya filtreler API yukseltme mesaji verir; metadata kaybedilmez ve arama genisletilmez.
Eski API'de UUID secimi metadata icinde tam kimlik esitligiyle cozulur. Web hizli eklemede
Enter yalniz ana giristen kaydeder; baglam alanlarinin etiketleri form ornegine ozeldir.

Detay: [`packages/keywise-mcp/README.md`](packages/keywise-mcp/README.md) ve
[`docs/guides/agent-quickstart.md`](docs/guides/agent-quickstart.md).

## Ortam Degiskenleri

Docker icin root `.env` dosyasi kullanilir; baslangic sablonu `.env.docker.example`.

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

Production ortaminda default veya ornek secret kullanmayin.

## Proje Yapisi

```text
Keywise/
  apps/
    api_py/       FastAPI backend (SecretService/ProjectService/VaultService + repository split)
    web/          React web uygulamasi (Vite + http.ts altyapisi + domain API modulleri)
    landing/      Statik tanitim sitesi (Cloudflare Pages hedefli)
  packages/
    crypto/       @keywise/crypto — vault kripto, kayit semalari, normalizasyon (web + CLI ortak)
    keywise-mcp/  @keywise/mcp — kw CLI + Claude Code MCP sunucusu
  deploy/vps/     Tek VPS self-host dosyalari
  docs/           Mimari haritalar, ADR'ler, runbook'lar ve kullanim kilavuzlari
  docker-compose.yml  PostgreSQL + migrate + API + web stack'i
  Dockerfile          API image
  .mcp.json           Claude Code MCP kaydi (keywise)
  .env.docker.example Docker compose icin sablon
  LICENSE             MIT
```

Backend katmani (`apps/api_py/app/`):

```text
api/routes/         FastAPI route'lari (HTTP adapter)
services/           SecretService, ProjectService, VaultService, auth_service, registration_service
services/policies/  ProjectAccessPolicy
services/email/     EmailProvider strategy (Resend, SMTP)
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
core/crypto/        vaultCrypto, vaultIdentity, vaultSession, vaultStore, secretTransfer
core/secrets/       secretFields (@keywise/crypto re-export), normalize, copyFormatPreference
core/hooks/         usePolling (visibility-aware)
core/ui/            Reusable bilesenler (Modal, ExportModal, ImportModal, LiveDashboard, ...)
core/typeGuards.ts  Domain string-union'lar icin runtime guard'lar
core/layout/        MainLayout + navItems (hesap tipine gore nav/erisim)
features/           Sayfa bazli moduller (auth, projects, team-access, settings,
                    audit, activity/Gecmisim, ...)
```

Ortak paket (`packages/crypto/src/`):

```text
secretFields.ts     Cok alanli/dosya kayit semalari, gizli alan isaretleri, kodlama/cozme
normalize.ts        Ad ve saglayici normalizasyonu (apps/api_py/app/core/normalize.py ile ikiz)
```

## Test ve Dogrulama

```bash
npm run typecheck                    # web: tsc --noEmit
npm run typecheck:crypto             # packages/crypto
npm run typecheck -w packages/keywise-mcp

npm test -w apps/web                 # 212 vitest testi
npm test -w packages/keywise-mcp     # 16 vitest testi (sifir-gorunurluk sozlesmesi)
cd apps/api_py && python -m pytest   # 216 pytest testi

npm run build -w apps/web            # tsc -b && vite build
```

Tum stack (Docker):

```bash
docker compose --env-file .env.docker.example config   # syntax/env dogrulama
docker compose up --build                              # gercek calistirma
```

## Dokumantasyon

Baslangic noktasi: [`docs/README.md`](docs/README.md) — mimari haritalar, ADR'ler, runbook'lar
ve kullanim kilavuzlarinin indeksi.

## Lisans

MIT. Detaylar icin `LICENSE` dosyasina bakin.
