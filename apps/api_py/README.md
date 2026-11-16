# Keywise API (FastAPI + PostgreSQL)

Keywise'in backend katmanidir. FastAPI route'lari -> Service layer -> Repository pattern uzerine kuruludur (ADR-007).

## Mimari Ozeti

```text
api/routes/                       HTTP adapter (yalniz schema + dependency injection)
services/                         Kayıt, proje, kasa, ekip, Çöp Kutusu, oturum ve kayıt servisleri
services/policies/                ProjectAccessPolicy (tek noktada yetki)
services/email/                   EmailProvider strategy (Resend, SMTP) + factory
db/repositories/                  Sadece veri erisimi; db.commit() yasak
  secret_repo, project_repo, membership_repo, invite_repo, service_token_repo,
  vault_repo, team_repo, trash_repo, audit_repo, users_repo, domain_repo (cross-domain helpers)
db/models/                        SQLAlchemy modelleri + OneTimeTokenMixin
core/                             config, security, crypto, errors (AppError ailesi),
                                  logging, rate_limit, cookies
```

UnitOfWork kurali: Repository fonksiyonlari `db.flush()` ile veriyi flush'lar; commit/rollback service veya route sinirindadir. Tek dokumentate edilmis istisna `service_token_repo.validate_service_token_for_project` last-used metadata (caller her zaman HTTPException ile doner).

Exception modeli: Service'ler `app.core.errors` icindeki `AppError` ailesini (`ForbiddenAppError`, `NotFoundAppError`, `ValidationAppError`, `ConflictAppError`, `ExternalServiceAppError`) firlatir. `app/main.py` icindeki global exception handler bunlari standart JSON yanitlarina cevirir.

## Kurulum

Komutları `apps/api_py` dizininde çalıştırın. CI ve üretim imajı Python 3.11, Compose PostgreSQL 17 kullanır.

1. Sanal ortam oluşturun. Windows PowerShell’de aşağıdaki komutları kullanın.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

Linux veya macOS’ta aşağıdaki komutları kullanın.

```bash
python3 -m venv .venv
source .venv/bin/activate
```

2. Bagimliliklar (dev dahil)

```bash
pip install -e ".[dev]"
```

3. Env

```bash
cp .env.example .env            # veya: copy .env.example .env (Windows)
```

PostgreSQL bağlantınızı `DATABASE_URL` alanına yazın. En az 32 karakterlik `JWT_SECRET_KEY` ve 32 baytlık base64 `SECRET_ENCRYPTION_KEY` üretin. `CORS_ORIGINS` ve `FRONTEND_URL` değerlerini tarayıcıda açtığınız web adresine göre ayarlayın. Varsayılan Vite adresi `http://127.0.0.1:5173` olur.

Kayıt, davet ve parola sıfırlama denemeleri için `RESEND_API_KEY` ile `SMTP_FROM_EMAIL` veya SMTP sunucusu ayarlayın. Yerel Mailpit için `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `SMTP_USE_TLS=false` ve bir test gönderen adresi kullanılabilir. Repo kökündeki standart geliştirme Compose dosyası API servisine posta değişkenlerini aktarmadığından bu senaryo için yerel API’yi doğrudan başlatın.

4. Veritabanı geçişi

```bash
python scripts/migrate.py
```

5. API'yi calistir

```bash
python scripts/run_dev.py
```

API `http://localhost:4000`'de calisir. Production modunda `/docs`, `/redoc`, `/openapi.json` kapali olur.

## Test

```bash
python -m pytest
python -m pytest tests/test_secrets.py -k reveal
python -m pytest --durations=10  # hot path olcumleri
python -m pytest tests/test_team_access.py tests/test_company_vault_access.py tests/test_project_operation_permissions.py tests/test_company_trash.py
```

## Yerel test hesabı

Posta yapılandırmasıyla API ve web çalışırken uygulamanın kayıt sayfasından bir hesap açın. Şirket erişimini denemek için bir şirket oluşturun ve ikinci test hesabını e-posta davetiyle ekleyin. `scripts/seed_dev.py` kaldırılmış kullanıcı rolü alanına bağımlıdır. [Şirket hesabı](../../docs/guides/company-quickstart.md)

## Yeni Endpoint Eklerken

1. `app/schemas/<domain>.py` icine request/response modelleri.
2. Use-case mantigi `app/services/<domain>_service.py` icine (mevcut bir service'e metod ekle veya yeni service olustur).
3. Yetki kontrolu icin `ProjectAccessPolicy` uzerinde uygun metodu kullan veya yeni metod ekle.
4. Veri erisimi gerekiyorsa ilgili repository'ye fonksiyon ekle; `db.commit()` koyma.
5. `app/api/routes/<domain>.py` icine HTTP adapter route (schema + service cagrisi + response).
6. `apps/web/src/core/api/<domain>Api.ts` icine client fonksiyonu (FE konsumsiyonu icin).
7. `tests/test_<domain>.py` icine pytest senaryosu; PR'da pytest tum suite yesil olmali.

## Iliskili Belgeler

- [API kılavuzu](../../docs/guides/api-quickstart.md)
- [Servis ve yetki mimarisi](../../docs/adr/007-service-layer-and-policy-object-refactor.md)
- [Şirket rolleri ve Çöp Kutusu](../../docs/adr/020-company-roles-and-trash.md)
- [Modül sahipliği](../../docs/module-map.md)
