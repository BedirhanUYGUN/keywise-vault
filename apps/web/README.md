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
      auth.ts             Login, register, verify, reset, supabase auth pass-through
      meApi.ts            /me ve /me/activity endpoint'leri
      vaultApi.ts         User vault profile + project vault key/member statuses
      projectsApi.ts      Proje + member + env access + service token CRUD
      secretsApi.ts       Secret CRUD + reveal + versions + search + copy track
      auditApi.ts         Audit feed
      usersApi.ts         Admin kullanici CRUD
      organizationsApi.ts Davet CRUD + managed orgs
      dashboardApi.ts     Dashboard stats
      errorReporting.ts   Client-side hata raporu (best-effort)
      client.ts           Geriye uyumlu re-export aggregator
    auth/             AuthContext + RouteGuards (RequireAuth, RequireRole,
                      RequireCompanyAccount)
    crypto/           Client-side zero-knowledge crypto (vaultCrypto, vaultIdentity,
                      vaultSession, secretTransfer)
    hooks/            usePolling (visibility-aware periyodik polling)
    layout/           MainLayout (sidebar, breadcrumb, tema) + navItems
                      (hesap tipine gore nav gorunurlugu)
    platform/         tokenStorage (web-only no-op; legacy temizlik)
    projects/         ProjectDataContext (proje listesi cache + state)
    ui/               Reusable bilesenler (Modal, ExportModal, ImportModal,
                      LiveDashboard, ActivityFeed, OrbitalScene, Spinner, Card, ...)
    typeGuards.ts     isRole, isEnvironment, isAuditAction, parseEnvironment, parseRole
    types.ts          Domain tipleri (User, Secret, Project, Role, Environment, ...)
    format.ts         Tarih ve string formatlama
  features/           Ozellik bazli moduller
    auth/             Login, Register, Reset, VerifyEmail sayfalari
    projects/         ProjectsPage + hooks/useSecretsList + bilesenler
    team-access/      TeamAccessPage
    settings/         SettingsPage
    audit/            AuditPage (company)
    activity/         ActivityPage (Gecmisim — kendi islem gecmisi, her hesap)
    dashboard/        DashboardPage
    users/            UsersPage (admin)
    search/           SearchPage
    not-found/        NotFoundPage
  test/               Vitest + Testing Library testleri (mevcut: 94 test yesil)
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
