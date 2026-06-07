# Keywise API (FastAPI + PostgreSQL)

Keywise'in backend katmanidir. FastAPI route'lari -> Service layer -> Repository pattern uzerine kuruludur (ADR-007).

## Mimari Ozeti

```text
api/routes/                       HTTP adapter (yalniz schema + dependency injection)
services/                         Use-case servisleri (SecretService, ProjectService, VaultService,
                                  auth_service, registration_service, email_service)
services/policies/                ProjectAccessPolicy (tek noktada yetki)
services/email/                   EmailProvider strategy (Resend, SMTP) + factory
services/export/                  ExportFormatter strategy (env, json) + factory
db/repositories/                  Sadece veri erisimi; db.commit() yasak
  secret_repo, project_repo, membership_repo, invite_repo, service_token_repo,
  vault_repo, audit_repo, users_repo, domain_repo (cross-domain helpers)
db/models/                        SQLAlchemy modelleri + OneTimeTokenMixin
core/                             config, security, crypto, errors (AppError ailesi),
                                  logging, rate_limit, cookies
```

UnitOfWork kurali: Repository fonksiyonlari `db.flush()` ile veriyi flush'lar; commit/rollback service veya route sinirindadir. Tek dokumentate edilmis istisna `service_token_repo.validate_service_token_for_project` last-used metadata (caller her zaman HTTPException ile doner).

Exception modeli: Service'ler `app.core.errors` icindeki `AppError` ailesini (`ForbiddenAppError`, `NotFoundAppError`, `ValidationAppError`, `ConflictAppError`, `ExternalServiceAppError`) firlatir. `app/main.py` icindeki global exception handler bunlari standart JSON yanitlarina cevirir.

## Kurulum

1. Virtual environment olustur

```bash
python -m venv .venv
.venv\Scripts\activate          # Windows
source .venv/bin/activate       # Linux/macOS
```

2. Bagimliliklar (dev dahil)

```bash
pip install -e ".[dev]"
```

3. Env

```bash
cp .env.example .env            # veya: copy .env.example .env (Windows)
```

Onemli env degiskenleri: `DATABASE_URL`, `JWT_SECRET_KEY` (>= 32 karakter), `SECRET_ENCRYPTION_KEY` (base64 32 byte), `CORS_ORIGINS`. Opsiyonel Supabase auth icin `SUPABASE_AUTH_ENABLED`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`. Email icin `RESEND_API_KEY` veya `SMTP_HOST` ailesi.

4. Migration ve opsiyonel seed

```bash
python scripts/migrate.py
python scripts/seed_dev.py      # opsiyonel demo verisi
```

5. API'yi calistir

```bash
python scripts/run_dev.py
```

API `http://localhost:4000`'de calisir. Production modunda `/docs`, `/redoc`, `/openapi.json` kapali olur.

## Test

```bash
python -m pytest                 # mevcut: 152 test yesil
python -m pytest tests/test_secrets.py -k reveal
python -m pytest --durations=10  # hot path olcumleri
```

## Demo Kullanicilari (seed_dev.py)

- `admin@company.local / admin123`
- `member@company.local / member123`
- `viewer@company.local / viewer123`

Production'da bu kullanicilari ASLA olusturma; `scripts/seed_dev.py` sadece local gelistirme icin.

## Yeni Endpoint Eklerken

1. `app/schemas/<domain>.py` icine request/response modelleri.
2. Use-case mantigi `app/services/<domain>_service.py` icine (mevcut bir service'e metod ekle veya yeni service olustur).
3. Yetki kontrolu icin `ProjectAccessPolicy` uzerinde uygun metodu kullan veya yeni metod ekle.
4. Veri erisimi gerekiyorsa ilgili repository'ye fonksiyon ekle; `db.commit()` koyma.
5. `app/api/routes/<domain>.py` icine HTTP adapter route (schema + service cagrisi + response).
6. `apps/web/src/core/api/<domain>Api.ts` icine client fonksiyonu (FE konsumsiyonu icin).
7. `tests/test_<domain>.py` icine pytest senaryosu; PR'da pytest tum suite yesil olmali.

## Iliskili Belgeler

- `docs/adr/007-service-layer-and-policy-object-refactor.md` — mevcut mimarinin temelleri
- `docs/adr/008-account-type-personal-company-split.md` — Bireysel/Company hesap ayrimi (account_type)
- `docs/adr/004-zero-knowledge-secret-architecture-and-backup.md` — zero-knowledge model
- `docs/module-map.md` — modul sahipligi haritasi
- `docs/guides/api-quickstart.md` — endpoint kullanimi
