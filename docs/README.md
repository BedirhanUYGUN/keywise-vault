# Dokumantasyon Indexi

Mevcut belge kategorileri:

## Mimari ve Modul Haritalari (her zaman guncel)

- [`project-map.md`](project-map.md) — Katman haritasi, kritik paylasilan dosyalar, route/feature/schema/model eslestirmesi
- [`module-map.md`](module-map.md) — Modul sahipligi, dis bagimliliklar, degisiklik yayilim matrisi
- [`change-impact-checklist.md`](change-impact-checklist.md) — Degisiklik oncesi/sonrasi kontrol listesi

## Mimari Karar Kayitlari (ADR)

- [`adr/000-sablon.md`](adr/000-sablon.md) — Yeni ADR icin sablon
- [`adr/001-public-route-auth-bootstrap.md`](adr/001-public-route-auth-bootstrap.md)
- [`adr/002-performance-data-loading-and-secret-listing.md`](adr/002-performance-data-loading-and-secret-listing.md)
- [`adr/003-technical-error-logging-and-request-id.md`](adr/003-technical-error-logging-and-request-id.md)
- [`adr/004-zero-knowledge-secret-architecture-and-backup.md`](adr/004-zero-knowledge-secret-architecture-and-backup.md)
- [`adr/005-web-only-docker-self-host.md`](adr/005-web-only-docker-self-host.md)
- [`adr/006-production-deployment-and-security-decisions.md`](adr/006-production-deployment-and-security-decisions.md)
- [`adr/007-service-layer-and-policy-object-refactor.md`](adr/007-service-layer-and-policy-object-refactor.md) — Service layer + ProjectAccessPolicy + repository split (mevcut backend mimarisinin temeli)

## Operasyon ve Runbook'lar

- [`runbooks/backup-restore.md`](runbooks/backup-restore.md) — PostgreSQL yedek ve geri yukleme
- [`runbooks/key-rotation.md`](runbooks/key-rotation.md) — `SECRET_ENCRYPTION_KEY` rotasyonu
- [`runbooks/audit-retention.md`](runbooks/audit-retention.md) — Audit log saklama politikasi
- [`runbooks/https-domain-migration.md`](runbooks/https-domain-migration.md) — HTTPS / domain gecisi
- [`runbooks/observability.md`](runbooks/observability.md) — Log ve metrik izleme

## API Kullanimi

- [`API_QUICKSTART.md`](API_QUICKSTART.md) — Temel API kullanim kilavuzu (login, secret CRUD, vault flow)

## Deployment

- [`DEPLOY_RENDER_CLOUDFLARE_SUPABASE.md`](DEPLOY_RENDER_CLOUDFLARE_SUPABASE.md) — Render (API) + Cloudflare Pages (web) + Supabase (auth) rehberi

## MVP ve Release

- [`MVP_WEB_BLUEPRINT.md`](MVP_WEB_BLUEPRINT.md) — MVP urun kapsam blueprint'i
- [`MVP_RELEASE_CHECKLIST.md`](MVP_RELEASE_CHECKLIST.md) — Release oncesi kontrol listesi

## Planlar

`planning/` klasoru aktif ve tarihsel calisma planlarini icerir. En guncel olanlar:

- [`planning/PLAN.md`](planning/PLAN.md) — Aktif urun/teknik gelisim plani
- [`planning/ROADMAP.md`](planning/ROADMAP.md) — Yol haritasi
- [`planning/oop-refactor-execution-plan.md`](planning/oop-refactor-execution-plan.md) — OOP refactor uygulama plani ve ilerleme notlari (Faz 2.4-4 tamam; ADR-007 ile kaydedildi)
- [`planning/web-only-docker-transition-plan.md`](planning/web-only-docker-transition-plan.md) — Web-only Docker gecis plani (tamamlandi, ADR-005 referansi)
- [`planning/landing-content-checklist.md`](planning/landing-content-checklist.md), [`planning/landing-site-plan.md`](planning/landing-site-plan.md) — `apps/landing/` icerik ve plan dosyalari

## Tasarim Referanslari

- `design/stitch/` — UI design ciktilari (HTML + ekran goruntusu)
- `prototypes/` — Erken prototip cizimleri (varsa)

---

## Belge Guncelleme Kurallari

1. **Kod degisikligi sonrasinda**: `project-map.md`, `module-map.md`, ilgili runbook ve sayfa-level README'ler ayni PR'da guncellenmelidir.
2. **Mimari karar gerekiyorsa**: `adr/000-sablon.md` baz alinarak yeni numaralandirilmis ADR yazilir; `docs/README.md` (bu dosya) listeye eklenir.
3. **Yeni dokumantasyon ekleniyorsa**: Bu indeks dosyasi guncellenir, yoksa dokuman gomulu kalir.
4. **Eski belgeler**: Eski hale gelmis bir belge kategorisi varsa once `Eksik / Eski` notu eklenir, sonraki refactor'de silinir veya birlestirilir.

`AGENTS.md` ve `CLAUDE.md` root'ta tutulur; bu indeks onlari listelemez ama icerik kullanilir.
