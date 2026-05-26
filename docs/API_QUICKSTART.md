# API Quickstart

Bu belge temel API kullanimini ozetler. Web uygulamasi API'ye httpOnly cookie ile baglanir; browser tarafinda token saklanmaz.

## 1) Authentication Akisi

### Register

`POST /auth/register`

```json
{
  "firstName": "Ali",
  "lastName": "Yilmaz",
  "email": "ali@company.local",
  "password": "StrongPass1!",
  "purpose": "organization",
  "organizationMode": "create",
  "organizationName": "Nova Labs"
}
```

Notlar:

- `organizationMode=join` icin `inviteCode` zorunludur.
- Join ile gelen kullanici varsayilan `viewer` olarak eklenir.

### Login

`POST /auth/login`

```json
{
  "email": "admin@company.local",
  "password": "admin123"
}
```

Basarili cevap token alanlarini dondurur ve ayni response uzerinde httpOnly auth cookie'lerini set eder:

- `accessToken`
- `refreshToken`
- `tokenType`
- `expiresAt`

Web istemcisi bu token'lari JS storage icinde saklamaz.

### Bootstrap

`POST /auth/bootstrap`

Uygulama acilisinda oturumu tek istekte kontrol eder. Web modunda cookie'ler browser tarafindan otomatik gonderilir; body gondermek gerekmez.

Anonymous cevap:

```json
{
  "authenticated": false,
  "user": null,
  "tokens": null
}
```

Oturum varsa `authenticated=true`, `user` dolu doner. Access token gecersiz ama refresh token gecerliyse yeni token ciftini `tokens` alaninda dondurur ve cookie'leri yeniler.

### Refresh

`POST /auth/refresh`

Web modunda body bos olabilir; refresh token httpOnly cookie'den okunur.

```json
{}
```

### Logout

`POST /auth/logout`

Web modunda body bos olabilir; server refresh token cookie'sini okuyup oturumu sonlandirir ve cookie'leri temizler.

```json
{}
```

### Email Dogrulama

`POST /auth/verify-email`

```json
{ "token": "<verification-token>" }
```

`POST /auth/resend-verification`

```json
{ "email": "ali@company.local" }
```

Email dogrulanmadan login basarisiz olur (`email_not_verified` kodu doner). Kullanici ilk register sonrasi dogrulama bekler.

### Sifre Sifirlama

`POST /auth/forgot-password`

```json
{ "email": "ali@company.local" }
```

`POST /auth/reset-password`

```json
{ "token": "<reset-token>", "newPassword": "NewStrongPass1!" }
```

Supabase auth aktifse (`SUPABASE_AUTH_ENABLED=true`) bu akislar Supabase'in `/auth/v1/recover` ve `/auth/v1/user` endpoint'lerine yonlendirilir.

### Me ve Profil

- `GET /me` — kullanici profili + assignment'lar + preference'lar.
- `PATCH /me/profile` — `displayName` guncellemesi.
- `PATCH /me/preferences` — `maskValues`, `clipboardSeconds`.
- `PATCH /me/password` — self-service sifre degisikligi.
- `GET /me/sessions` / `DELETE /me/sessions[/{id}]` — aktif oturum yonetimi.
- `GET /me/vault-profile` / `PUT /me/vault-profile` — zero-knowledge vault profile.
- `GET /me/activity?limit=10` — LiveDashboard icin aktivite akisi (user-scoped audit feed).

Web modunda access token httpOnly cookie'den okunur. Servis token veya script kullanimi icin `Authorization: Bearer <accessToken>` header'i da desteklenir.

## 2) Proje ve Secret Akislari

- `GET /projects` — kullaniciya gorunen proje ozetleri.
- `GET /projects/{project_id}/secrets?env=dev&provider=...&tag=...&type=...&limit=20&offset=0` — sayfali secret listesi.
- `POST /projects/{project_id}/secrets` — `encryptedValue` payload'i client-side AES-256-GCM ile sifrelenmistir.
- `PATCH /secrets/{secret_id}` — kismi guncelleme; `encryptedValue` opsiyonel (degisirse yeni version olusur).
- `DELETE /secrets/{secret_id}` — sadece project admin.
- `GET /secrets/{secret_id}/reveal` — encrypted payload doner; client tarafinda decrypt edilir. Legacy backend-encrypted secret icin `410 Gone` doner.
- `GET /secrets/{secret_id}/versions` — version gecmisi (masked).
- `POST /secrets/{secret_id}/versions/{version}/restore` — secilen version'i geri yukler.
- `GET /search?q=...` — secret arama (kullanicinin uye oldugu projeler arasinda).

Secret plaintext degerleri normal listeleme response'larinda donmez. Plaintext akisi tamamen client-side'dadir: backend yalniz `encryptedValue` (AES-256-GCM nonce + ciphertext) tutar ve doner; decrypt islemi `vaultCrypto.ts` icinde project vault key ile yapilir.

## 3) Vault (Zero-Knowledge)

- `GET /me/vault-profile` / `PUT /me/vault-profile` — kullanicinin Vault Password ile korunan public key + encrypted private key + KDF parametreleri.
- `GET /projects/manage/{project_id}/vault-key` — kullaniciya wrap'lanmis project vault key.
- `GET /projects/manage/{project_id}/vault-members` — vault key'i hangi uyelerin wrap'landigi (project admin gorur).
- `PUT /projects/manage/{project_id}/vault-keys/{target_user_id}` — proje admin'i baska bir uyenin public key'i ile project vault key envelope'unu wrap'lar.

Bu akis client tarafinda `vaultIdentity.ts` + `vaultSession.ts` araciligi ile yonetilir; backend asla plaintext private key veya project key gormez.

## 4) Import / Export

- `POST /imports/preview` — TXT/ENV/JSON parse + conflict raporu.
- `POST /imports/commit` — `conflictStrategy`: `skip` veya `overwrite`. Plaintext degerler client tarafinda encrypt edilip gonderilir.
- `GET /exports/{project_id}?env=dev&format=env|json` — `410 Gone` doner (zero-knowledge mode). Plaintext export client tarafinda decrypt + format ile uretilir; `secretTransfer.ts` bu isi yapar.
- `GET /exports/{project_id}/all?format=env|json` — `410 Gone` (zero-knowledge).
- `GET /service-access/projects/{project_id}/exports?env=dev&format=env` — CI/CD service token kullanimi; bu da `410 Gone` doner. Plaintext service export ileride client-side encrypted flow ile geri donebilir.

## 5) Audit

- `POST /audit/copy` — frontend kopya islemi sonrasi izleme.
- `GET /audit?action=...&projectId=...&userEmail=...&from=...&to=...` — admin audit listesi.

Olay tipleri (sik kullanilanlar):

- `secret_created`, `secret_updated`, `secret_deleted`, `secret_copied`, `secret_exported`, `secret_revealed`, `secret_restored`
- `invite_created`, `invite_rotated`, `invite_revoked`
- `member_added`, `member_removed`, `member_role_changed`, `member_joined`
- `project_created`, `project_updated`, `project_deleted`
- `env_access_changed`
- `service_token_created`, `service_token_revoked`
- `vault_profile_updated`, `project_vault_key_wrapped`
- `password_changed`
- `user_created`, `user_updated`, `user_disabled`
- `import_preview`, `import_commit`

Tam liste icin: `apps/web/src/core/types.ts` -> `AuditAction`.

## 6) Organizasyon / Davet Key

- `GET /organizations/managed`
- `GET /organizations/{project_id}/invites`
- `POST /organizations/{project_id}/invites`
- `POST /organizations/{project_id}/invites/rotate`
- `DELETE /organizations/{project_id}/invites/{invite_id}`

`POST /organizations/{project_id}/invites` ornek payload:

```json
{
  "expiresInHours": 720,
  "maxUses": 0
}
```

Notlar:

- `maxUses=0` sinirsiz kullanim anlamina gelir.
- Join ile katilan kullanici varsayilan olarak `viewer` rolunde eklenir.

## 7) Proje Yonetimi (admin only)

- `GET /projects/manage` — admin'in gorebilecegi projeler (global admin: hepsi, project admin: yonettigi).
- `POST /projects/manage` — proje olustur (slug + name + description + tags).
- `PATCH /projects/manage/{project_id}` / `DELETE /projects/manage/{project_id}`
- `POST /projects/manage/{project_id}/members` — uye ekle.
- `PATCH /projects/manage/{project_id}/members/{user_id}` — rol degisikligi.
- `DELETE /projects/manage/{project_id}/members/{user_id}` — uye cikar.
- `POST /projects/manage/{project_id}/access` — environment-bazli read/export izni.
- `GET/POST/DELETE /projects/manage/{project_id}/service-tokens[/{token_id}]` — service token CRUD.

## 8) Hata Modeli

Service'ler `app.core.errors.AppError` ailesinden firlatir:

| Status | Kod | Public message |
|--------|-----|----------------|
| 400 | `VALIDATION_ERROR` | service tarafindan sapecify edilir |
| 403 | `FORBIDDEN` | "Forbidden" veya "Bu islem icin yetkiniz yok." |
| 404 | `NOT_FOUND` | "Secret not found", "Project not found", ... |
| 409 | `CONFLICT` | service tarafindan specify edilir |
| 410 | (HTTPException) | Plaintext export/reveal devre disi |
| 502 | `EXTERNAL_SERVICE_ERROR` | "Harici servis yanit vermedi." |

Response sablonu (`app/main.py` global handler):

```json
{
  "detail": "Secret not found",
  "code": "NOT_FOUND",
  "requestId": "req_..."
}
```

## 6) Lokal Calistirma

Docker:

```bash
cp .env.docker.example .env
docker compose up --build
```

Manuel backend:

```bash
cd apps/api_py
pip install -e ".[dev]"
python scripts/migrate.py
python scripts/seed_dev.py
python scripts/run_dev.py
```

Manuel web:

```bash
npm install
npm run dev:web
```
