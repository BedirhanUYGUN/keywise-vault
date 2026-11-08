# Keywise Web (React + Vite)

Keywise'in React 19 + Vite 7 + TypeScript ile yazilmis web arayuzudur. API katmani Faz 3.1/3.2 sonrasi `http.ts` altyapisi + domain bazli API modulleri uzerine kuruludur.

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
    team-access/      TeamAccessPage
    settings/         SettingsPage
    audit/            AuditPage (company)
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

Ayarlar ekrani `features/settings/SettingsPage.tsx`, `SettingsPage.css`, `hooks/useSettings` ve panel bilesenleriyle yonetilir. Guvenlik varsayilandir; mevcut kasa kilitle/ac, `POST /me/credentials` tek-sifre degisimi ve kaydetme onayli kurtarma kit'i kullanilir. Oturum sayisi gercek API listesinden gelir; `isCurrent` refresh cookie ile sunucuda eslestirilir. Sonlandirma refresh yetkisini iptal eder, mevcut access JWT sure sonuna kadar calisabilir. Profilde plan/kota, hesap-veri ve ekip gecisi korunur. Ayrinti: `docs/adr/018-settings-security-and-sessions-screen.md`.

Anahtarlar ekrani features/keys/KeysPage.tsx ve sayfaya ozel KeysPage.css ile yonetilir. Yeni kayit dugmesi mevcut CommandPalette bilesenini initialMode=add ile acar. Kayit adindan detaylara gidilir; tek degerler ayri dugmeden kopyalanir. SSH/veritabani/panel ve dosya kayitlarinda mevcut proje detaylari kullanilir.

Projeler ekrani ayni tasarim dilini `features/projects/ProjectsPage.css` ile kullanir. Kartin tamami tiklanir; ek "Projeyi ac" yazisi/oku yoktur. Proje arama, kart/liste gorunumu, aciklama ve erisilebilir ortam sayaclari vardir. Proje icinde Tumu varsayilandir; arama sunucuda proje kapsami ve sayfalama ile yapilir. Duzenleme mevcut endpoint'e `managementId` UUID'sini gonderir. Yeni kayit penceresinde hedef ortam secilebilir; Tumu'den disa aktarim Tum ortamlar kapsamiyla baslar. Ayrinti: `docs/adr/017-projects-screen.md`.

Yerel Vite sunucusu 127.0.0.1:5173 uzerinde calisir ve /api isteklerini 127.0.0.1:4000 API'sine yonlendirir. Ayni-origin cookie akisini kullanmak icin PowerShell'de $env:VITE_API_BASE_URL='/api' ayarlayip npm run dev:web calistirin. API, veritabani ve e-posta ayarlari ayrica calismalidir; yerel test hesabinin dogrulama e-postalari icin Mailpit kullanilabilir.

8 Kasim 2026 Anahtarlar tasarimi dogrulamasi: 44 dosyada 348 web testi ve npm run build:web gecti. Bu bir yerel dogrulamadir; canli yayin kaydi degildir.

8 Kasim 2026 Projeler tasarimi dogrulamasi: 45 dosyada 356 web testi, son ortam secimi icin 39 ilgili web testi, 59 ilgili API testi, degisen web dosyalarinda ESLint ve npm run build:web gecti. Yerelde proje olusturma, UUID ile proje duzenleme, ilk sifreli kayit, arama ve 390px responsive gorunum tarayicida denendi.

- Gelistirme: `npm run dev -w apps/web` (http://localhost:5173)
- Lint: `npm run lint -w apps/web`
- Typecheck: `npm run typecheck -w apps/web`
- Test: `npm test -w apps/web` (vitest run)
- Test watch: `npm run test:watch -w apps/web`
- Build: `npm run build -w apps/web`
- Preview build: `npm run preview -w apps/web`

## Iliskili Belgeler

- `docs/adr/007-service-layer-and-policy-object-refactor.md` — Frontend HTTP/domain split + hooks
- `docs/adr/008-account-type-personal-company-split.md` — Bireysel/Company nav + route gating
- `docs/adr/004-zero-knowledge-secret-architecture-and-backup.md` — client-side crypto modeli
- `docs/project-map.md` ve `docs/module-map.md` — katmanlar ve modul sahipligi
