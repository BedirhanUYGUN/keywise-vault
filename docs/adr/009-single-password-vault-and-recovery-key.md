# ADR-009: Tek Sifre Modeli (zkn-v2), Kurtarma Anahtari ve Cihazda Kalici Vault

## Durum

Kabul edildi - 2026-09-02 (uygulandi)

## Tarih

2026-09-02

## Baglam

ADR-004 zero-knowledge mimarisinde kullanicinin iki ayri sifresi vardi:
login sifresi (sunucu Argon2 ile hash'ler) ve **vault sifresi** (client'ta
PBKDF2 ile private key'i sarar). Vault sifresi yalnizca bellekte tutuldugu
icin her sayfa yenilemede ve 60 dk hareketsizlikte yeniden soruluyordu.

Sonuc: uygulama guvenliydi ama kullanilmiyordu. Tek kullanicisi (Bedirhan)
"API key kaydetmek icin siteyi ac, login ol, proje sec, ortam sec, 7 alan
doldur, vault sifresini gir" yolculugunu cok uzun buldu ve key'leri baska
yerlerde tutup surekli yeniden uretmeye basladi. UX sadelestirme planinin
(docs/plans/2026-09-01-ux-sadelestirme-plani.html) birinci fazi bu ADR'dir;
diger her sey "vault zaten acik" varsayimina yaslanir.

Ek kisitlar:
- Sunucu plaintext secret veya vault anahtari GORMEMELI (ADR-004 korunur).
- Takim modeli (project key wrapping, RBAC) degismemeli.
- Mevcut hesaplar veri kaybi olmadan tasinmali.

## Karar

### 1. Tek sifreden iki anahtar (Bitwarden modeli)

Client, login sifresi + e-postadan iki bagimsiz anahtar turetir
(`apps/web/src/core/crypto/vaultIdentity.ts::deriveCredentialKeys`):

```
salt      = SHA-256("keywise:credential-salt:v2:" + lower(email))
master    = PBKDF2-SHA-256(password, salt, 600k)            # 256 bit
authKey   = "kw2." + b64url(HKDF(master, salt, "keywise/auth/v2"))   -> sunucuya "sifre" olarak gider
vaultKey  = HKDF(master, salt, "keywise/vault/v2") -> AES-GCM-256, extractable=false, tarayicidan cikmaz
```

- Sunucu `authKey` string'ini eskisi gibi Argon2 ile hash'ler; sunucu
  tarafinda kimlik dogrulama kodu degismez. authKey'den vaultKey turetilemez
  (farkli HKDF etiketi, master tek yonlu).
- Salt e-postadan deterministik turetilir; login oncesi sunucudan salt
  istemeye gerek kalmaz. E-posta degistirme akisi urunde yoktur; eklenirse
  profil yeniden sarilmali.
- Ham sifrenin karmasikligi client'ta dogrulanir (`core/auth/passwordRules.ts`).
  Sunucu `core/passwords.py` ile authKey bicimini kabul eder, ham sifre gelen
  legacy isteklerde eski kurallari uygular.

### 2. Vault profili zkn-v2 + kurtarma anahtari

`user_vault_profiles` satiri `encryptedPrivateKey.scheme = "zkn-v2"` ile
private key'in vaultKey ile sarili halini tutar; yeni `recovery_envelope`
kolonu (migration 0015) ayni private key'in **kurtarma anahtari** ile sarili
ikinci kopyasidir.

- Kurtarma anahtari: 160 bit rastgele, base32, `XXXX-XXXX-...` (8x4).
  HKDF ile AES anahtarina cevrilir. Yalnizca uretildigi anda gosterilir
  (`core/vault/RecoveryKitModal.tsx`): ekranda gruplu metin + kopyala +
  `.txt` indir + QR; kullanici kaydettigini onaylamadan kapanmaz.
- Sifre unutulursa: `/auth/reset-password/prepare` sifreli profili verir,
  client kurtarma anahtariyla private key'i cozup yeni sifreyle yeniden sarar,
  `/auth/reset-password` sifre + profili birlikte yazar (publicKey ayni
  olmali). Kurtarma anahtari yoksa `discardVault=true`: profil ve tum
  `project_vault_keys` silinir; secret'lara erisim kaybolur (takim
  projesinde baska uye yeniden paylasabilir). UI bunu acikca soyler.

### 3. Sifre + vault tek transaction: `POST /me/credentials`

Sifre degisikligi ve legacy migrasyonu `{currentPassword, newPassword,
vaultProfile}` alir; hash guncelleme + profil upsert + audit tek commit'tir
(`auth_service.change_credentials`). Yarim guncelleme (yeni sifre + eski
sargi) vault'u kilitleyeceginden ayri endpoint'ler kullanilmaz. Mevcut oturum
korunur (refresh cookie varsa), diger oturumlar iptal edilir.

`PATCH /me/password` zkn-v2 profili olan hesapta **409** doner; bu endpoint
vault'u yeniden sarmaz ve kullaniciyi kilitler.

### 4. Migrasyon (mevcut hesaplar)

Login: client once authKey ile dener; 401 alirsa ham sifreyle dener
(legacy). Basarili legacy login veya zkn-v1 profil goruldugunde
`LegacyMigrationModal` engelleyici olarak acilir:

- v1 profil varsa eski vault sifresi bir kez istenir -> private key cozulur
  -> zkn-v2 sarilir + kurtarma anahtari uretilir -> `/me/credentials`
  (currentPassword=ham sifre, newPassword=authKey). Proje anahtarlari ayni
  key pair'e bagli oldugu icin korunur.
- Eski vault sifresi hatirlanmiyorsa "yeni vault olustur": publicKey
  degisir, `vault_repo` mevcut project key sargilarini siler (ADR-004
  davranisi), veri kaybi UI'da acikca yazilir.
- Profil hic yoksa yalnizca sifre hash'i authKey'e cevrilir + yeni kimlik.

Ham sifre yalnizca migrasyon bitene kadar bellekte tutulur. Legacy fallback
tum hesaplar tasindiktan sonra kaldirilmali (BACKLOG).

### 5. Cihazda kalici vault ("B modeli") ve sertlestirme

Acik private key bellekte tutulur ve varsayilan olarak IndexedDB'de saklanir
(`core/crypto/vaultStore.ts`):

- Depoda **extractable=false** bir AES-GCM cihaz anahtari ve private key
  JWK'sinin bununla sifreli hali durur. WebCrypto ham anahtar bytes'ini
  vermez: XSS kodu depodan anahtari okuyup disari cikaramaz, yalnizca sayfa
  acikken decrypt icin kullanabilir. vaultKey, login sifresi veya plaintext
  secret depoda yoktur.
- Sayfa yenilemede `restoreVaultSession` sessizce acar; 8 saat
  hareketsizlik (`lastActivity`), logout, AUTH_UNAUTHORIZED, "Kilitle"
  dugmesi ve baska sekmeden reset temizler.
- Ayarlar -> "Her acilista sifre iste" (`memory` modu) yalnizca bellek
  davranisina dondurur.
- Bellekteki private key `extractable=true` kalir (sifre degisikligi /
  kurtarma anahtari yenileme icin yeniden sarma gerekir); bu, v1 ile ayni
  tehdit modelidir: sayfa acikken canli XSS anahtari kullanabilir.
- Asil savunma XSS'in girmemesi: CSP `script-src 'self'` (inline/CDN yok),
  yeni `object-src 'none'`, React auto-escape, sifir `innerHTML`/`eval`,
  az bagimlilik. `src/test/securityHeaders.test.ts` inline script /
  handler ve CSP direktiflerini regresyon olarak izler.
- Refresh token 7 -> 30 gun (`REFRESH_TOKEN_EXPIRE_DAYS`); DB satir suresi
  de artik settings'ten okunur (onceden 7 gun hardcoded idi).

## Alternatifler

### Alternatif 1: Vault sifresini ayri tut, cihazda hatirla
- **Aciklama**: Iki sifre kalir; vault anahtari cihazda sifreli saklanir.
- **Avantajlar**: Sifre sifirlama vault'a dokunmaz; kurtarma anahtari gerekmez.
- **Dezavantajlar**: Her yeni cihazda iki sifre; tek kullanicida ana sikayet
  cozulmez; UI'da iki sifre kavrami kalir.
- **Neden secilmedi**: Kullanim sikayetinin kaynagi ikinci sifre kavraminin
  kendisi.

### Alternatif 2: Sunucuya ham sifre gonder, vaultKey'i de ondan turet
- **Aciklama**: Sunucu ham sifreyi gorur, hash'ler; client ayni sifreden vaultKey turetir.
- **Avantajlar**: En az degisiklik.
- **Dezavantajlar**: Sunucu (veya sunucuya erisen) ham sifreden vaultKey'i
  turetebilir -> zero-knowledge biter.
- **Neden secilmedi**: ADR-004 garantisini bozar.

### Alternatif 3: Sunucudan kullanici basi rastgele salt al
- **Aciklama**: Login oncesi `GET /auth/kdf?email=` ile salt.
- **Avantajlar**: E-postadan bagimsiz salt.
- **Dezavantajlar**: Hesap varligini sizdirir veya sahte salt uretimi
  gerektirir; ek istek.
- **Neden secilmedi**: E-posta-turevi salt (Bitwarden pratigi) yeterli;
  PBKDF2 600k + kullanici basi benzersizlik saglanir.

### Alternatif 4: Argon2id (WASM) ile KDF
- **Aciklama**: PBKDF2 yerine bellek-sert KDF.
- **Neden ertelendi**: Ek WASM bagimliligi (supply chain yuzeyi); mevcut
  `kdf.name` alani strategy gecisine hazir. BACKLOG "KDF Strategy".

## Sonuclar

- Kullanici bir sifre bilir; sayfa yenileme, sekme kapatma, gunluk
  kullanimda ikinci prompt yok. Idle kilidinde LOGIN sifresi istenir.
- Sifre unutma = kurtarma anahtari zorunlu. Anahtari kaybeden vault'unu
  kaybeder; bu trade-off bilincli kabul edildi ve UI'da uc ayri yerde
  soylenir (kit modal, sifirlama ekrani, migrasyon).
- Supabase Auth modu (`SUPABASE_AUTH_ENABLED=true`) zkn-v2 ile uyumsuzdur:
  IdP ham sifre bekler. Bu mod prod'da kapali; kaldirilmasi BACKLOG'da.
- CLI (Faz 4) ve tarayici eklentisi (Faz 5) ayni turetmeyi kullanir; sunucuya
  yeni plaintext yolu acilmaz.

## Ilgili Dosyalar

- `apps/web/src/core/crypto/vaultIdentity.ts` — deriveCredentialKeys, zkn-v2 create/unlock/rewrap, kurtarma anahtari
- `apps/web/src/core/crypto/vaultSession.ts` — establish/restore/lock, idle, prompt ile unlock, credential change hazirlik
- `apps/web/src/core/crypto/vaultStore.ts` — IndexedDB cihaz anahtari kaydi
- `apps/web/src/core/auth/AuthContext.tsx` — login (authKey -> legacy fallback), vaultPending, migrasyon
- `apps/web/src/core/vault/{VaultGate,RecoveryKitModal,LegacyMigrationModal}.tsx`
- `apps/web/src/core/auth/passwordRules.ts` — client tarafi sifre kurallari
- `apps/web/src/features/auth/{RegisterPage,ResetPasswordPage}.tsx`, `features/settings/SettingsPage.tsx`
- `apps/web/src/core/api/{auth,meApi,vaultApi}.ts` — prepareResetPassword, changeCredentials, recoveryEnvelope
- `apps/web/nginx.conf` — `object-src 'none'`
- `apps/api_py/app/core/passwords.py` — authKey bicimi + legacy kurallar
- `apps/api_py/app/schemas/{auth,vault}.py` — CredentialsChangeRequest, PasswordResetPrepareSchema, zkn-v2, recoveryEnvelope
- `apps/api_py/app/services/auth_service.py` — change_credentials, prepare_password_reset, reset_password_with_token (vault)
- `apps/api_py/app/api/routes/{auth,me}.py` — `/auth/reset-password/prepare`, `/me/credentials`, `/me/password` 409
- `apps/api_py/app/db/models/vault.py`, `alembic/versions/20260902_0015_vault_recovery_envelope.py`
- `apps/api_py/app/core/config.py`, `render.yaml`, `.env.example` — refresh 30 gun
- Testler: `apps/api_py/tests/test_credentials_v2.py`, `apps/web/src/test/{vaultIdentity,vaultSession,VaultGate,securityHeaders,SettingsPage,AuthContext}.test.*`
