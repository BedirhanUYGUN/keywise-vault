# Keywise Web (React + Vite)

Keywise’in React 19, Vite 7 ve TypeScript web arayüzüdür. API çağrıları `http.ts` ve konuya göre ayrılan API modüllerini kullanır.

## Klasor Yapisi

```text
apps/web/src/
  app/                Router ve uygulama composition katmani
  core/               Ortak altyapi katmani
    api/
      http.ts             Alt katman: request, ApiError, buildUrl, refresh retry,
                          AUTH_UNAUTHORIZED_EVENT, refreshSession
      auth.ts             Login, register, verify, reset
      meApi.ts            /me ve /me/activity endpoint'leri
      vaultApi.ts         User vault profile + project vault key/member statuses
      projectsApi.ts      Proje + member + env access + service token CRUD
      secretsApi.ts       Secret CRUD + reveal + versions + search + copy track
      auditApi.ts         Audit feed
      usersApi.ts         Admin kullanici CRUD
      organizationsApi.ts Davet CRUD + managed orgs
      teamsApi.ts         Ekipler, ekip davetleri, proje izinleri ve bekleyen kasa erişimi
      trashApi.ts         Çöp Kutusu ve yönetici incelemesi
      errorReporting.ts   Client-side hata raporu (best-effort)
      client.ts           Geriye uyumlu re-export aggregator
    auth/             AuthContext + RouteGuards (RequireAuth, RequireRole,
                      RequireCompanyAccount)
    crypto/           Client-side zero-knowledge crypto (vaultCrypto, vaultIdentity,
                      vaultSession, secretTransfer)
    hooks/            usePolling (visibility-aware periyodik polling)
    layout/           MainLayout (sidebar, breadcrumb, tema) + navItems
                      (hesap tipine gore nav gorunurlugu)
    projects/         ProjectDataContext (proje listesi cache + state)
    ui/               Reusable bilesenler (Modal, ExportModal, ImportModal,
                      LiveDashboard, ActivityFeed, OrbitalScene, Spinner, Card, ...)
    types.ts          Domain tipleri (User, Secret, Project, Role, Environment, ...)
    format.ts         Tarih ve string formatlama
  features/           Ozellik bazli moduller
    auth/             Login, Register, Reset, VerifyEmail sayfalari
    projects/         ProjectsPage + hooks/useSecretsList + bilesenler
    team-access/      Ekipler, kişiler, proje erişimi ve proje yönetimi
    trash/            Yönetici Çöp Kutusu ve üye silme talepleri
    settings/         SettingsPage
    audit/            AuditPage (şirket yöneticisi)
    activity/         ActivityPage (Gecmisim — kendi islem gecmisi, her hesap)
    users/            UsersPage (admin)
    search/           SearchPage
    not-found/        NotFoundPage
  test/               Vitest + Testing Library testleri (davranis ve regresyon testleri)
```

## API Modul Sahipligi

`core/api/client.ts` artik salt re-export aggregator. Yeni kod yazarken **dogrudan ilgili domain modulunden** import etmek tercih edilir, ornegin:

```ts
import { fetchProjectSecrets } from "@core/api/secretsApi";
import { ApiError } from "@core/api/http";
```

Mevcut `import { ... } from "@core/api/client"` yazimi geriye uyumlu olarak calismaya devam eder; hicbir consumer kirilmaz.

## Auth Notu

Web istemcisi access/refresh token'lari localStorage veya sessionStorage icinde saklamaz. Auth cookie'leri server tarafindan httpOnly olarak set edilir ve browser tarafindan otomatik gonderilir.

`http.ts` 401 yaniti aldiginda otomatik olarak `refreshSession` cagirir; refresh basarisiz olursa `AUTH_UNAUTHORIZED_EVENT` event'i dispatch edilir ve `AuthContext` kullaniciyi cikarir.

Docker production build icinde `VITE_API_BASE_URL=/api` kullanilir; Nginx `/api/*` isteklerini API container'ina proxy'ler.

## Import Aliaslari

- `@app/*` -> `src/app/*`
- `@core/*` -> `src/core/*`
- `@features/*` -> `src/features/*`

## Komutlar

Ayarlar ekranında kasa kilidi, parola değişikliği, kurtarma anahtarı, oturum listesi ve hesap verileri bulunur. **Güvenlik** şirket kasa aktarımını da içerir. Oturum sonlandırma refresh yetkisini iptal eder. [Ayarlar ve oturumlar](../../docs/adr/018-settings-security-and-sessions-screen.md)

Anahtarlar ekrani features/keys/KeysPage.tsx ve sayfaya ozel KeysPage.css ile yonetilir. Yeni kayit dugmesi mevcut CommandPalette bilesenini initialMode=add ile acar. Kayit adindan detaylara gidilir; tek degerler ayri dugmeden kopyalanir. SSH/veritabani/panel ve dosya kayitlarinda mevcut proje detaylari kullanilir.

Projeler ekranı proje kartları, kayıt araması ve ortam sayaçlarını gösterir. Şirket ortamlarında yeni kayıt ve dışa aktarma seçenekleri etkin izinlere göre açılır. Projeyi düzenleme ve Çöp Kutusu’na taşıma ayrı izinlere bağlıdır. Yönetim çağrıları `managementId` UUID’sini kullanır. [Projeler ekranı](../../docs/adr/017-projects-screen.md) · [Şirket kullanımı](../../docs/guides/company-quickstart.md)

Yerel Vite sunucusu 127.0.0.1:5173 uzerinde calisir ve /api isteklerini 127.0.0.1:4000 API'sine yonlendirir. Ayni-origin cookie akisini kullanmak icin PowerShell'de $env:VITE_API_BASE_URL='/api' ayarlayip npm run dev:web calistirin. API, veritabani ve e-posta ayarlari ayrica calismalidir; yerel test hesabinin dogrulama e-postalari icin Mailpit kullanilabilir.

- Gelistirme: `npm run dev -w apps/web` (http://localhost:5173)
- Lint: `npm run lint -w apps/web`
- Typecheck: `npm run typecheck -w apps/web`
- Test: `npm test -w apps/web` (vitest run)
- Test watch: `npm run test:watch -w apps/web`
- Build: `npm run build -w apps/web`
- Preview build: `npm run preview -w apps/web`

## Iliskili Belgeler

- [Hesap türü ve ekran erişimi](../../docs/adr/008-account-type-personal-company-split.md)
- [İstemcide şifreleme](../../docs/adr/004-zero-knowledge-secret-architecture-and-backup.md)
- [Proje haritası](../../docs/project-map.md) ve [modül haritası](../../docs/module-map.md)
