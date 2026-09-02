# ADR-004: Zero-Knowledge Secret Architecture ve Sifreli Yedekleme

## Durum
Kabul edildi

## Uygulama Notu - 2026-05-25
Gecis donemi kapatildi:
- Yeni secret create/update API kontrati plaintext `value` kabul etmez; `encryptedValue` zorunludur.
- Backend plaintext import/export ve service-token plaintext export endpointleri `410 Gone` doner.
- Reveal endpointi client-encrypted payload dondurur; legacy backend-encrypted kayitlar normal reveal yolunda `410 Gone` ile migration ister.
- Import parse/encrypt ve export decrypt/dosya uretimi web client tarafina tasindi.
- Web API client icindeki eski backend import/export helper'lari kaldirildi; UI artik bu endpointleri cagiran ornek veya akış gostermiyor.
- Vault profile ve project vault key payloadlari schema/algoritma/boyut seviyesinde validate edilir.
- Vault profile ve project key wrap islemleri audit log'a metadata olarak yazilir; encrypted blob degerleri audit/log icine alinmaz.
- Unhandled exception logging stack trace yerine requestId + errorType gibi guvenli metadata loglar.

## Tarih
2026-05-25

## Baglam
Bu proje takimlarin API key, token ve ortam degiskenlerini yonetmesi icin kullaniliyor. Bu veriler yuksek hassasiyetli oldugu icin guvenlik hedefi sadece "veritabani sifreli olsun" degil, secret degerlerinin mumkun oldugunca backend, Render, log, audit, e-posta, error tracking ve ucuncu parti servisler tarafindan gorulmemesidir.

Mevcut sistemde secret degerleri backend'e plaintext olarak gelir, backend `SECRET_ENCRYPTION_KEY` ile AES-256-GCM kullanarak sifreler ve veritabanina ciphertext yazar. Bu model temel olarak dogru bir backend-trusted encryption modelidir; ancak backend runtime'i veya `SECRET_ENCRYPTION_KEY` ele gecerse secret degerleri cozulebilir.

Kisitlar:
- Supabase Auth kullanilmaya devam edilecek.
- Render kullanilmaya devam edilecek.
- Resend gibi dis e-posta servisi yerine self-host SMTP tercih edilebilir.
- Dis error tracking servisi baslangicta kullanilmayacak; Render logs ve mevcut safe structured logging modeli gelistirilecek.
- Desktop/Tauri otomatik yedekleme kapsama alinmayacak; desktop kisminin ileride kaldirilmasi planlaniyor.
- Web icin manuel yerel yedek indirme ve geri yukleme desteklenecek. Backup dosyasinin korunmasi kullanicinin sorumlulugunda olacak.

## Karar
Secret saklama mimarisi uzun vadede zero-knowledge client-side encryption modeline tasinacak.

Hedef mimari:

```text
Secret plaintext sadece kullanicinin cihazinda gorulur.
Backend, Render, PostgreSQL, Supabase, e-posta, audit ve log sistemleri secret plaintext gormez.
```

Yeni secret akisi:

```text
Kullanici secret degerini web client'a girer
Client secret degerini proje anahtari ile sifreler
Backend'e sadece encrypted payload gonderilir
Backend encrypted payload'i saklar ve RBAC/audit uygular
Reveal ve export client tarafinda decrypt edilerek yapilir
```

Supabase Auth sadece kimlik dogrulama icin kullanilacak. Supabase secret degerlerini, encrypted secret payloadlarini veya backup icerigini saklamayacak.

Render uygulama ve veritabani altyapisi olarak kullanilabilir; ancak Render loglari request body, response body, token, password veya secret value icermeyecek. Render sadece sanitized structured log gormelidir.

## Vault/KMS Karari
Vault Transit, AWS KMS, Google Cloud KMS veya Azure Key Vault gibi sistemler normalde master encryption key'i uygulama `.env` dosyasinda tutmamak icin kullanilir. Backend-trusted modelde bu sistemler cok degerlidir; cunku backend secret degerini sifrelerken master key'i dogrudan tasimaz.

Bu projede secilen ana hedef zero-knowledge oldugu icin Vault/KMS ilk faz icin zorunlu degildir. Cunku asil guvenlik siniri backend'in secret plaintext'i hic gormemesidir.

Kendi Vault/KMS sistemimizi yazmak teorik olarak mumkundur, ancak production guvenlik icin onerilmez. Bunun nedenleri:
- Gercek KMS sadece "key-value tablo" degildir; key lifecycle, rotation, audit, access policy, rate limit, backup, disaster recovery, key versioning ve operator guvenligi ister.
- HSM veya cloud KMS gibi donanim/altyapi guvenlik sinirlari olmadan master key yine bizim uygulama/DB/sunucu sinirlarimiz icinde kalir.
- Yanlis tasarlanmis internal KMS, basit env key modelinden daha karmasik ama daha guvenli olmayan bir sisteme donusebilir.

Bu nedenle:
- Ilk fazda zero-knowledge client-side encryption uygulanacak.
- Server-side ek koruma istenirse daha sonra external KMS/Vault veya minimal local wrapping provider degerlendirilecek.
- Kendi KMS benzeri bir modul yazilacaksa, bu sadece development/local veya ek katman olarak ele alinacak; ana guvenlik garantisi olarak sunulmayacak.

## Takim Paylasimi Karari
Takim kullanimi icin proje bazli bir `Project Vault Key` kullanilacak.

Model:

```text
Project Vault Key
  -> secret payloadlarini sifreler

User Key Pair
  -> kullaniciya ait public/private key cifti

Project Vault Key her yetkili kullanici icin ayri wrap edilir:
  encryptedProjectKeyForUserA = encrypt(Project Vault Key, userA public key)
  encryptedProjectKeyForUserB = encrypt(Project Vault Key, userB public key)
```

Backend kullanicinin hangi projeye erisebildigini bilir, ancak decrypted project key'i bilmez. Kullanici login olduktan sonra kendi private key'i ile kendisine ait encrypted project key'i acar ve secret decrypt islemleri client tarafinda yapilir.

Bu karar takim paylasimini mumkun kilar, ancak su trade-off'lari getirir:
- Kullanici private key kaybederse recovery tasarimi gerekir.
- Davet, rol degisimi, uye cikarma ve project key rotation akislari dikkatli tasarlanmalidir.
- Backend artik secret icerigine gore arama yapamaz; arama metadata veya client-side index ile sinirlanir.

## Yedekleme Karari
Kullanici manuel olarak yerel backup indirebilecek. Desktop otomatik backup bu ADR kapsaminda degildir.

Ilk faz backup dosyasi ekstra passphrase ile sifrelenmeyecek. Bunun nedeni kullaniciyi yormamak ve yedekleme akisini basit tutmaktir. Backup dosyasi kullanicinin cihazina indikten sonra dosyanin korunmasi kullanicinin sorumlulugundadir.

Onerilen dosya isimleri:

```text
project-name.env.backup
project-name.secrets.json.backup
```

Backup kullanimi:
1. Kullanici "Yedek indir" aksiyonunu baslatir.
2. Client gerekli secretlari client tarafinda decrypt eder.
3. Client `.env` veya JSON backup dosyasini kullanici cihazina indirir.
4. Geri yukleme sirasinda kullanici dosyayi secer.
5. Client dosyayi parse eder, secretlari project key ile tekrar sifreler ve backend'e encrypted payload olarak yukler.

Google Drive, OneDrive veya benzeri bulut entegrasyonu ilk fazda yapilmayacak. Bunun yerine ilk fazda manuel indirme tercih edilecek. Haftalik yedek alma aliskanligi icin uygulama icinde hatirlatma veya e-posta/bildirim dusunulebilir; bu hatirlatmalarda secret degeri yer almayacak.

## Error Tracking ve Log Karari
Dis error tracking servisi ilk fazda kullanilmayacak. Mevcut `core/logging.py`, request id ve `/client-errors` yaklasimi sertlestirilecek.

Loglanabilir alanlar:
- request id
- method
- path
- status code
- duration
- user id veya hashlenmis user id
- error type
- sanitized metadata

Loglanmayacak alanlar:
- request body
- response body
- `Authorization`
- `Cookie`
- access token
- refresh token
- service token
- password
- reset token
- secret value
- import content
- export content
- backup content

## Kesinlesen Acik Soru Kararlari

### Kullanici Private Key Koruma Karari
Kullanicinin private key'i Supabase sifresinden ayri bir `Vault Password` ile korunacak. Vault Password backend'e, Supabase'e, loglara veya telemetry'ye gonderilmeyecek.

```text
Vault Password -> encrypted private key'i client tarafinda acar
Private key -> kullaniciya wrap edilen project key'i acar
Project key -> secret payloadlarini client tarafinda acar
```

Vault Password degisikligi mevcut private key'i yeni parola-turetilmis AES-256-GCM
anahtariyla yeniden sifreler; public key ve kullaniciya wrap edilmis project key'ler
korunur. Kullanici mevcut Vault Password'u unuttuysa private key kriptografik olarak
kurtarilamaz. Bu durumda uygulama yalnizca acik veri kaybi uyarisi ve onayi sonrasinda
yeni bir kimlik cifti olusturan sifirlama akisi sunar. Project key'e sahip baska bir
uye yeniden paylasmaya yetkiliyse key yeni public key icin tekrar wrap edilerek secret erisimi kurtarilabilir;
project key'in baska kopyasi yoksa eski secret'lar kalici olarak okunamaz.

### Kullanici Projeden Ayrilinca Key Rotation Karari
2026-05-25 ADR-006 karariyla hedef tam otomatik project key rotation olarak guncellendi. Kullanici projeden cikarildiginda uygulama admin'e uygun bir uyari gostermeye devam eder, fakat nihai hedef eski project key'in emekli edilmesi ve kalan aktif uyeler icin yeni project key'in otomatik wrap edilmesidir:

```text
Bu kullanici daha once su projelere erisebiliyordu. Kullanici projeden cikarildi, ancak daha once goruntulemis olabilecegi keyleri teknik olarak geri alamayiz. Gerekli goruyorsaniz ilgili API keyleri saglayici tarafinda rotate etmeniz onerilir.
```

Mevcut projede kullanicinin hangi projelere erisebildigini gosteren ekip/proje erisim ekranlari vardir; bu yetenek gerekirse kullanici cikarildiktan sonra uyarida veya bildirimde kullanilacak sekilde genisletilecek.

### Viewer Decrypt Karari
Viewer role secret decrypt edebilecek. Viewer read-only kullanicidir; secret degerlerini gorebilir ve mevcut export davranisi korunur. Aksi halde viewer rolunun pratik anlami azalir. Kullanici secret'i gordukten sonra kopyalama veya ekran goruntusu alma gibi davranislar teknik olarak tamamen engellenemez; bu kabul edilen bir trade-off'tur.

### Backup Passphrase Karari
Ilk fazda backup dosyasina ek passphrase konulmayacak. Kullanici indirilen backup dosyasini kendi cihazinda korumaktan sorumludur.

### Cloud Backup Karari
Ilk fazda Google Drive veya baska bulut yedek entegrasyonu yapilmayacak. Sadece bilgisayara manuel indirme desteklenecek. Yedek alma hatirlatmasi icin uygulama ici bildirim veya e-posta sonraki is olarak degerlendirilebilir.

### Mevcut Secret Migration Karari
Mevcut backend-encrypted secretlar icin pratik client-assisted migration uygulanacak. Backend eski secretlari kontrollu bir migration akisiyle son kez authorized admin client'a gonderecek, client bunlari project key ile zero-knowledge encrypted payload'a cevirecek ve backend'e geri yukleyecek. Migration tamamlandiktan sonra eski backend-decryptable alanlar temizlenecek.

## Alternatifler

### Alternatif 1: Mevcut Backend-Trusted AES-256-GCM Modelini Korumak
- **Aciklama**: Secret backend'e plaintext gelir, backend AES-256-GCM ile sifreler.
- **Avantajlar**: Mevcut koda en yakin modeldir; reveal/export/search daha kolaydir.
- **Dezavantajlar**: Backend veya `SECRET_ENCRYPTION_KEY` ele gecerse tum secretlar risk altindadir.
- **Neden secilmedi**: Hedef, Render/backend dahil hicbir sunucu tarafinin secret plaintext gormemesidir.

### Alternatif 2: Backend-Trusted Envelope Encryption + KMS/Vault
- **Aciklama**: Backend secret plaintext gorur, per-secret data key ile sifreler, data key KMS/Vault ile wrap edilir.
- **Avantajlar**: Production backend-trusted sistemler icin guclu ve standart modeldir.
- **Dezavantajlar**: Backend yine secret plaintext'i gorur; zero-knowledge hedefini tam karsilamaz.
- **Neden secilmedi**: Ilk hedef backend'in secret plaintext'i hic gormemesidir. KMS/Vault daha sonra ek katman olarak degerlendirilebilir.

### Alternatif 3: Kendi Internal KMS/Vault Sistemimizi Yazmak
- **Aciklama**: Key wrapping, key versioning ve rotation icin uygulama icinde veya ayri servis olarak kendi KMS benzeri modulumuzu yazmak.
- **Avantajlar**: Ucuncu parti servis kullanimi azalir; uygulama icinde daha fazla kontrol saglanir.
- **Dezavantajlar**: Gercek KMS guvenlik ozelliklerini dogru yapmak zordur; master key yine bizim altyapi sinirlarimizda kalir; operasyonel risk artar.
- **Neden secilmedi**: Ana guvenlik garantisi olarak guvenilir degildir. Sadece local/dev veya ikincil wrapping katmani olarak degerlendirilebilir.

### Alternatif 4: Zero-Knowledge Client-Side Encryption
- **Aciklama**: Secret plaintext sadece client tarafinda gorulur; backend encrypted payload saklar.
- **Avantajlar**: Render, DB, backend logs ve server runtime secret plaintext gormez.
- **Dezavantajlar**: Takim paylasimi, recovery, arama, import/export ve key rotation daha karmasik hale gelir.
- **Neden secildi**: Projenin hassas API key saklama hedefiyle en uyumlu modeldir.

## Uygulama Sirasi
1. Mevcut log/audit/mail veri cikisi testleri genisletilecek.
2. `redact_sensitive_data` kapsami ve testleri guclendirilecek.
3. Zero-knowledge crypto tasarimi icin web client crypto modulu eklenecek.
4. Secret schema/model encrypted payload yapisina tasinacak.
5. Secret create/update akislari client-side encryption'a tasinacak.
6. Import akisi client tarafinda parse + encrypt modeline tasinacak.
7. Reveal akisi backend decrypt yerine client decrypt modeline tasinacak.
8. Export akisi client decrypt + client-side dosya uretimi modeline tasinacak.
9. Team sharing icin project key wrapping modeli eklenecek.
10. Manuel local backup download ve restore akisi eklenecek.
11. Gerekirse server-side ek wrapping icin KMS/Vault veya local wrapping provider ayrica degerlendirilecek.

## Sonuclar
- Secret plaintext backend tarafindan gorulmeyecek.
- Render ve PostgreSQL leak senaryolarinda attacker ciphertext elde eder, plaintext elde edemez.
- Supabase Auth kullanilmaya devam eder; ancak Supabase secret verisini gormez.
- Export ve backup kullanici cihazinda uretilir; backend plaintext export payload'i uretmez.
- Backend tarafinda secret icerigine dayali arama ve isleme yetenekleri azalir.
- Recovery ve takim paylasimi icin ek key management akislari gerekir.

## Ilgili Dosyalar
- `apps/web/src/core/api/client.ts` - secret create/update/reveal/export/import API kontratlari degisecek
- `apps/web/src/core/types.ts` - encrypted secret payload ve backup tipleri eklenecek
- `apps/web/src/features/projects/ProjectsPage.tsx` - reveal ve export client decrypt modeline tasinacak
- `apps/web/src/core/ui/ExportModal.tsx` - backend export yerine client-side export uretilecek
- `apps/web/src/core/ui/ImportModal.tsx` - import parse/encrypt davranisi client tarafina tasinacak
- `apps/api_py/app/api/routes/secrets.py` - backend decrypt/reveal davranisi kaldirilacak veya encrypted payload dondurecek
- `apps/api_py/app/api/routes/imports.py` - plaintext import content alma davranisi kaldirilacak
- `apps/api_py/app/api/routes/exports.py` - plaintext export endpointleri kaldirilacak veya sadece encrypted export destekleyecek
- `apps/api_py/app/api/routes/service_access.py` - service token plaintext export modeli yeniden tasarlanacak
- `apps/api_py/app/core/crypto.py` - backend-trusted encryption rolu azalacak; migration veya optional wrapping icin kalabilir
- `apps/api_py/app/core/logging.py` - sensitive redaction testleri ve kapsami genisletilecek
- `apps/api_py/app/db/models/secret.py` - encrypted payload, key metadata ve wrapping alanlari eklenecek
