# Web Uygulamasi

Bu paket Secret Management Dashboard'in React + Vite web arayuzunu icerir.

## Klasor Yapisi

```text
apps/web/src/
  app/          Router ve uygulama composition katmani
  core/         Ortak altyapi katmani
    api/        HTTP client
    auth/       Auth context + route guards
    layout/     Main layout
    platform/   Web-only token storage
    ui/         Ortak UI bilesenleri
    types.ts    Ortak tipler
  features/     Ozellik bazli moduller
  test/         Vitest + Testing Library testleri
```

## Auth Notu

Web istemcisi access/refresh token'lari localStorage veya sessionStorage icinde saklamaz. Auth cookie'leri server tarafindan httpOnly olarak set edilir ve browser tarafindan otomatik gonderilir.

Docker production build icinde `VITE_API_BASE_URL=/api` kullanilir; Nginx `/api/*` isteklerini API container'ina proxy'ler.

## Import Aliaslari

- `@app/*` -> `src/app/*`
- `@core/*` -> `src/core/*`
- `@features/*` -> `src/features/*`

## Komutlar

- Gelistirme: `npm run dev -w apps/web`
- Lint: `npm run lint -w apps/web`
- Typecheck: `npm run typecheck -w apps/web`
- Test: `npm test -w apps/web`
- Build: `npm run build -w apps/web`
