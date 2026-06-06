# ADR-005: Web-Only Docker Self-Host Dagitimi

## Durum

KABUL EDILDI

## Tarih

2026-05-25

## Baglam

Proje daha once React web uygulamasi, FastAPI backend, PostgreSQL ve Tauri desktop uygulamasindan olusuyordu. Desktop katmani Tauri/Rust build zinciri, OS keyring entegrasyonu, ayri package lock ve ek CORS/auth kosullari nedeniyle bakim maliyeti olusturuyordu.

Hedef, kullanicinin projeyi indirip kendi Docker ortaminda DB, API ve web arayuzunu calistirabilmesidir. Bu hedef icin web arayuzunun Docker Compose icinde yer almasi, migration akisinin netlesmesi ve auth davranisinin web-only httpOnly cookie modeline indirgenmesi gerekir.

## Karar

- Tauri desktop uygulamasi urun kapsamindan cikarildi.
- Web istemcisi tek bir auth modeli kullanacak: httpOnly cookie.
- Token'lar localStorage, sessionStorage veya desktop keyring icinde saklanmayacak.
- Docker Compose artik `db`, `migrate`, `api` ve `web` servislerini icerir.
- Web image multi-stage build ile React production bundle uretir ve Nginx ile servis eder.
- Nginx `/api/*` isteklerini API container'ina proxy'ler.
- Migration Compose icinde ayri `migrate` servisiyle API baslamadan once calisir.
- Production veya self-host icin secret degerleri env variable ile saglanir.

## Alternatifler

### Alternatif 1: Desktop katmanini opsiyonel tutmak

- **Aciklama**: Tauri uygulamasi repo icinde kalir, web ana arayuz olur.
- **Avantajlar**: Ileride desktop build devam edebilir.
- **Dezavantajlar**: Bakim maliyeti, auth/CORS dallanmasi ve package karmasasi devam eder.
- **Neden secilmedi**: Hedef self-host web deneyimi oldugu icin desktop kodu aktif deger uretmiyor.

### Alternatif 2: Web container icinde Vite dev server kullanmak

- **Aciklama**: Docker web servisi `npm run dev -- --host` ile calisir.
- **Avantajlar**: Basit ve gelistirme icin hizli.
- **Dezavantajlar**: Production benzeri degil, static asset ve proxy davranisini dogru temsil etmez.
- **Neden secilmedi**: Self-host kullanicisi icin production build + Nginx daha dogru.

### Alternatif 3: Cross-origin web/API kullanmak

- **Aciklama**: Web `localhost:8080`, API `localhost:4000` olarak dogrudan haberlesir.
- **Avantajlar**: Proxy config gerekmez.
- **Dezavantajlar**: Cookie, SameSite, CORS ve secure ayarlari daha hassas hale gelir.
- **Neden secilmedi**: Same-origin `/api` proxy web auth davranisini daha sade ve guvenli yapar.

## Sonuclar

- Repo web-only mimariye sadelesir.
- Docker ile self-host deneyimi tek Compose akisi etrafinda toplanir.
- Auth davranisi tek modele iner ve JS tarafinda token saklama ortadan kalkar.
- Desktop geri getirilmek istenirse yeni bir ADR ve ayri kapsam gerekir.
- Nginx proxy artik web/API entegrasyonunun kritik parcasidir; degisikliklerde smoke test zorunludur.

## Ilgili Dosyalar

- `apps/web/src/core/api/client.ts` - cookie tabanli API istekleri
- `apps/web/src/core/platform/tokenStorage.ts` - web-only no-op token storage
- `apps/web/Dockerfile` - web production image
- `apps/web/nginx.conf` - static web ve `/api` proxy
- `docker-compose.yml` - DB, migration, API ve web servisleri
- `.env.docker.example` - Docker env sablonu
- Uygulama plani (`docs/planning/web-only-docker-transition-plan.md`) tamamlandiktan sonra silindi; git gecmisinde mevcut.
