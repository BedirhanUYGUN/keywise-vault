# Keywise dokümantasyonu

## Kullanım ve geliştirme

- [Ana README](../README.md) ürün özeti ve yerel kurulum
- [Şirket hesabı ve ekipler](guides/company-quickstart.md) davet, izinler, kasa paylaşımı ve Çöp Kutusu
- [API kılavuzu](guides/api-quickstart.md) oturum, kayıtlar ve yönetim uçları
- [Agent kullanım kılavuzu](guides/agent-quickstart.md) güvenli kurulum, arama ve kayıt kullanımı
- [Kayıt türleri ve MCP](guides/kayit-turleri-ve-mcp.html) etkileşimli referans
- [API geliştirme](../apps/api_py/README.md), [web geliştirme](../apps/web/README.md) ve [CLI/MCP](../packages/keywise-mcp/README.md)
- [Proje haritası](project-map.md), [modül haritası](module-map.md), [değişiklik kontrol listesi](change-impact-checklist.md) ve [backlog](BACKLOG.md)

## Üretim işletimi

- [VPS işletim kılavuzu](runbooks/self-host-vps.md)
- [Yayın kontrol listesi](runbooks/release-checklist.md)
- [Yedek ve geri yükleme](runbooks/backup-restore.md)
- [Anahtar rotasyonu](runbooks/key-rotation.md)
- [Denetim kaydı ve oturum saklama süresi](runbooks/audit-retention.md)
- [HTTPS ve alan adı geçişi](runbooks/https-domain-migration.md)
- [Gözlem ve hata inceleme](runbooks/observability.md)

## Mimari kararlar

| ADR | Konu |
| --- | --- |
| [000](adr/000-sablon.md) | ADR şablonu |
| [001](adr/001-public-route-auth-bootstrap.md) | Oturum başlangıcı ve açık sayfalar |
| [002](adr/002-performance-data-loading-and-secret-listing.md) | Veri yükleme ve liste performansı |
| [003](adr/003-technical-error-logging-and-request-id.md) | Teknik hata kaydı ve istek kimliği |
| [004](adr/004-zero-knowledge-secret-architecture-and-backup.md) | İstemcide şifreleme ve yedekleme |
| [005](adr/005-web-only-docker-self-host.md) | Web uygulaması ve Docker self-host |
| [006](adr/006-production-deployment-and-security-decisions.md) | Üretim ve güvenlik kararları |
| [007](adr/007-service-layer-and-policy-object-refactor.md) | Servis, yetki ve repository katmanları |
| [008](adr/008-account-type-personal-company-split.md) | Bireysel hesap ve şirket hesabı |
| [009](adr/009-single-password-vault-and-recovery-key.md) | Tek parola, kurtarma anahtarı ve kasa |
| [010](adr/010-organization-tenant-and-single-authority.md) | Organizasyon sınırı ve yetki kaynağı |
| [011](adr/011-agent-context-and-output-boundary.md) | Aranabilir bağlam ve MCP çıktı sınırı |
| [012](adr/012-project-key-initialization-and-command-launch.md) | İlk kasa anahtarı ve komut çalıştırma |
| [013](adr/013-backup-publication-and-build-context.md) | Atomik yedek ve Docker build kapsamı |
| [014](adr/014-jwt-library-migration.md) | PyJWT geçişi |
| [015](adr/015-opt-in-server-hardening-and-private-telemetry.md) | Sunucu koruması ve gizli verisiz gözlem |
| [016](adr/016-personal-keys-screen.md) | Anahtarlar ekranı |
| [017](adr/017-projects-screen.md) | Projeler ekranı |
| [018](adr/018-settings-security-and-sessions-screen.md) | Güvenlik ayarları ve oturumlar |
| [019](adr/019-abuse-budgets-and-local-consumer-boundaries.md) | Kaynak bütçeleri ve yerel istemci sınırları |
| [020](adr/020-company-roles-and-trash.md) | Şirket rolleri, kasa ve Çöp Kutusu |
| [021](adr/021-team-project-environment-grants.md) | Ekipler ve ortam izinleri |
| [022](adr/022-email-bound-invites-and-bulk-export.md) | Alıcıya bağlı davet ve toplu dışa aktarma |
| [023](adr/023-company-project-operation-permissions.md) | Proje işlemi izinleri |

## Tarihli kayıtlar

Bu belgelerdeki ölçümler, açık işler ve komutlar kendi yayın tarihlerine aittir. Güncel yayın ve geri dönüş için yukarıdaki işletim kılavuzlarını kullanın.

- **16 Kasım 2026** · [Şirket akışları yayını](runbooks/release-2026-11-16.md)
- **9 Kasım 2026** · [Kimlik deneyimi düzeltmesi](runbooks/auth-experience-repair-2026-11-09.md) · [Güvenlik paketi](runbooks/security-package-2026-11-09.md) · [Paket doğrulaması](runbooks/security-package-validation-2026-11-09.md) · [Güvenlik yayını ve profil geçişi](runbooks/security-release-2026-11-09.md)
- **8 Kasım 2026** · [Uygulama yayını](runbooks/release-2026-11-08.md) · [Sunucu koruma planı](plans/2026-11-08-server-hardening-package.md) · [Koruma paketi](runbooks/server-hardening-2026-11-08.md) · [Koruma doğrulaması](runbooks/server-hardening-validation-2026-11-08.md) · [Etkinleştirme ve geri alma](runbooks/security-activation-2026-11-08.md) · [Konteyner dosya izinleri](runbooks/source-permissions-2026-11-08.md)
- **25–26 Ekim 2026** · [Yayın hazırlığı](runbooks/pre-release-2026-10-25.md) · [Ön kontrol](runbooks/preflight-2026-10-26.md)
- **Eylül 2026** · [UX sadeleştirme](plans/2026-09-01-ux-sadelestirme-plani.html) · [Kiracı ve rol modeli](plans/2026-09-06-faz1-kiraci-ve-rol-modeli.html) · [SaaS hazırlığı](plans/2026-09-06-saas-hazirlik-analizi.html) · [Kayıt taşıma planı](plans/2026-09-06-secrets-keywise-tasima-plani.html)

Kod değiştiğinde ilgili kılavuzu ve haritayı aynı değişiklikte güncelleyin. Yeni bir belgeyi bu dizine, tamamlanmamış işleri backlog’a ekleyin. Tarihli kanıtlarda ölçümün geçerli olduğu sürümü ve kapsamı belirtin.
