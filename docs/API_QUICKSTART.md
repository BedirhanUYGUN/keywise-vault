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

### Me

`GET /me`

Web modunda access token httpOnly cookie'den okunur. Servis token veya script kullanimi icin `Authorization: Bearer <accessToken>` header'i da desteklenir.

## 2) Proje ve Secret Akislari

- `GET /projects`
- `GET /projects/{project_id}/secrets`
- `POST /projects/{project_id}/secrets`
- `PATCH /secrets/{secret_id}`
- `DELETE /secrets/{secret_id}`
- `GET /secrets/{secret_id}/reveal`

Secret plaintext degerleri normal listeleme response'larinda donmez. Plaintext sadece yetkili reveal/export akisi icinde doner.

## 3) Import / Export

- `POST /imports/preview`
- `POST /imports/commit`
  - `conflictStrategy`: `skip` veya `overwrite`
- `GET /exports/{project_id}?env=dev&format=env|json`
- `GET /exports/{project_id}/all?format=env|json`

## 4) Audit

- `POST /audit/copy`
- `GET /audit`

Olay tipleri:

- `secret_created`
- `secret_updated`
- `secret_deleted`
- `secret_copied`
- `secret_exported`

## 5) Organizasyon / Davet Key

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
