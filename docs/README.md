# Dokumantasyon Indexi

Mevcut belge kategorileri:

## Mimari ve Modul Haritalari (her zaman guncel)

- [`project-map.md`](project-map.md) — Katman haritasi, kritik paylasilan dosyalar, route/feature/schema/model eslestirmesi
- [`module-map.md`](module-map.md) — Modul sahipligi, dis bagimliliklar, degisiklik yayilim matrisi
- [`change-impact-checklist.md`](change-impact-checklist.md) — Degisiklik oncesi/sonrasi kontrol listesi

## Runbook'lar (ek)

- [`runbooks/security-package-2026-11-09.md`](runbooks/security-package-2026-11-09.md) — Yerel guvenlik paketi, kaynak butceleri, izole testler ve ayri yayin onayi kapisi
- [`runbooks/security-package-validation-2026-11-09.md`](runbooks/security-package-validation-2026-11-09.md) — Paket regresyonlari, PostgreSQL/Nginx/geri alma kanitlari ve kalan yayin kapilari
- [`runbooks/security-release-2026-11-09.md`](runbooks/security-release-2026-11-09.md) — Onayli yayin sirasi, mevcut korumadan gecis, imaj kimligi ve geri alma

- [`runbooks/self-host-vps.md`](runbooks/self-host-vps.md) — Tek VPS'e tasima: kurulum, veri gocu, cutover, isletme (plan Faz 3)

## Mimari Karar Kayitlari (ADR)

- [`adr/019-abuse-budgets-and-local-consumer-boundaries.md`](adr/019-abuse-budgets-and-local-consumer-boundaries.md) — Kaynak kabul siniri, askida oturum epoch'u, guvenli yerel tuketim ve kademeli Nginx modu

- [`adr/000-sablon.md`](adr/000-sablon.md) — Yeni ADR icin sablon
- [`adr/001-public-route-auth-bootstrap.md`](adr/001-public-route-auth-bootstrap.md)
- [`adr/002-performance-data-loading-and-secret-listing.md`](adr/002-performance-data-loading-and-secret-listing.md)
- [`adr/003-technical-error-logging-and-request-id.md`](adr/003-technical-error-logging-and-request-id.md)
- [`adr/004-zero-knowledge-secret-architecture-and-backup.md`](adr/004-zero-knowledge-secret-architecture-and-backup.md)
- [`adr/005-web-only-docker-self-host.md`](adr/005-web-only-docker-self-host.md)
- [`adr/006-production-deployment-and-security-decisions.md`](adr/006-production-deployment-and-security-decisions.md)
- [`adr/007-service-layer-and-policy-object-refactor.md`](adr/007-service-layer-and-policy-object-refactor.md) — Service layer + ProjectAccessPolicy + repository split (mevcut backend mimarisinin temeli)
- [`adr/008-account-type-personal-company-split.md`](adr/008-account-type-personal-company-split.md) — Bireysel/Company hesap ayrimi (account_type, nav + route gating)
- [`adr/009-single-password-vault-and-recovery-key.md`](adr/009-single-password-vault-and-recovery-key.md) — Tek sifre modeli (zkn-v2), kurtarma anahtari, cihazda kalici vault
- [`adr/010-organization-tenant-and-single-authority.md`](adr/010-organization-tenant-and-single-authority.md) — Organizasyon kiraci modeli, global rolun kaldirilmasi, capraz kiraci sozlesme testi
- [`adr/011-agent-context-and-output-boundary.md`](adr/011-agent-context-and-output-boundary.md) — Aranabilir acik kayit baglami, sunucu envanteri ve MCP komutlarinda yalniz durum yaniti
- [`adr/012-project-key-initialization-and-command-launch.md`](adr/012-project-key-initialization-and-command-launch.md) — Ilk kasa anahtarinin transaction ile korunmasi, 409 sonrasi kalici anahtar, Windows baslaticisi ve yayin yedek kapisi
- [`adr/013-backup-publication-and-build-context.md`](adr/013-backup-publication-and-build-context.md) — Atomik yedek dosyasi, hata temizligi ve ozel dizinlerin Docker build disinda kalmasi
- [`adr/014-jwt-library-migration.md`](adr/014-jwt-library-migration.md) — PyJWT gecisi, mevcut token/hash uyumu ve istisnasiz Python bagimlilik denetimi
- [ADR-017: Projeler ekranı](adr/017-projects-screen.md) — Tıklanabilir proje kartları, ortam özetleri ve responsive kayıt listesi
- [ADR-018: Ayarlar ekranı](adr/018-settings-security-and-sessions-screen.md) — Kasa kilidi, tek şifre, kurtarma anahtarı ve gerçek oturum sayacı/iptal sınırı
- [`runbooks/source-permissions-2026-11-08.md`](runbooks/source-permissions-2026-11-08.md) — Public checkout izinleri, yetkisiz container kullanicisi ve gercek imaj baslangic kontrolu

## Kilavuzlar

- [ADR-016: Bireysel Anahtarlar ekrani](adr/016-personal-keys-screen.md) — Ayri kopyalama/detay aksiyonlari ve mevcut paletten Yeni kayit girisi

- [`guides/api-quickstart.md`](guides/api-quickstart.md) — Temel API kullanim kilavuzu (login, secret CRUD, vault flow)
- [`guides/agent-quickstart.md`](guides/agent-quickstart.md) — Panodan ekleme, token izin/kaynak ayrimi, IP ile sunucu arama, CLI/MCP kurulumu ve gizlilik siniri
- [`guides/kayit-turleri-ve-mcp.html`](guides/kayit-turleri-ve-mcp.html) — Kayit turleri (tek deger / ssh / database / login / dosya) ve `kw` CLI + MCP kullanimi
- [`../packages/keywise-mcp/README.md`](../packages/keywise-mcp/README.md) — `kw` CLI komutlari, Claude Code/Codex stdio baglantisi, MCP metadata ve cikti sozlesmesi

## Operasyon ve Runbook'lar

- [`runbooks/release-checklist.md`](runbooks/release-checklist.md) — Release / self-host dagitim oncesi kontrol listesi
- [`runbooks/pre-release-2026-10-25.md`](runbooks/pre-release-2026-10-25.md) — 0021 icin yayin kapilari, sentetik PG17 yedek/restore provasi, migration sirasi ve geri donus sinirlari
- [`runbooks/preflight-2026-10-26.md`](runbooks/preflight-2026-10-26.md) — Salt okunur canli olcum, 0017→0021 provasi, yerelde kapatilan Docker context/backup engelleri ve kalan yayin kapilari
- [`runbooks/backup-restore.md`](runbooks/backup-restore.md) — PostgreSQL yedek ve geri yukleme
- [`runbooks/key-rotation.md`](runbooks/key-rotation.md) — `SECRET_ENCRYPTION_KEY` rotasyonu
- [`runbooks/audit-retention.md`](runbooks/audit-retention.md) — Audit log saklama politikasi
- [`runbooks/https-domain-migration.md`](runbooks/https-domain-migration.md) — HTTPS / domain gecisi
- [`runbooks/observability.md`](runbooks/observability.md) — Log ve metrik izleme

## Backlog

- [`BACKLOG.md`](BACKLOG.md) — Yapilacak isler (silinen tamamlanmis planlardan kurtarilan kalemler dahil)

> Tamamlanmis plan belgeleri (`planning/` klasoru, MVP blueprint, eski tasarim ciktilari) 2026-06-06 temizliginde silindi; gerekirse git gecmisinden erisilebilir. Yeni buyuk is icin once `BACKLOG.md`'ye madde, kapsam buyurse ayri plan dosyasi + ADR yazilir.

---

## Belge Guncelleme Kurallari

1. **Kod degisikligi sonrasinda**: `project-map.md`, `module-map.md`, ilgili runbook ve sayfa-level README'ler ayni PR'da guncellenmelidir.
2. **Mimari karar gerekiyorsa**: `adr/000-sablon.md` baz alinarak yeni numaralandirilmis ADR yazilir; `docs/README.md` (bu dosya) listeye eklenir.
3. **Yeni dokumantasyon ekleniyorsa**: Bu indeks dosyasi guncellenir, yoksa dokuman gomulu kalir.
4. **Eski belgeler**: Tamamlanan plan belgeleri silinir (git gecmisi yeterli kayittir); ADR'lerde silinen belgeye not dusulur. Yarim kalan maddeler `BACKLOG.md`'ye tasinir.

`AGENTS.md` ve `CLAUDE.md` root'ta tutulur; bu indeks onlari listelemez ama icerik kullanilir.
