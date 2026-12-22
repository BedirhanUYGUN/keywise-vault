# Keywise dokümantasyonu

## Kullanım ve geliştirme

- [Ana README](../README.md) ürün özeti ve yerel kurulum (İngilizce) · [Türkçe](../README.tr.md)
- [Güvenlik modeli](../SECURITY.md) tehdit modeli, sınırlar ve açık bildirimi
- [Şirket hesabı ve ekipler](guides/company-quickstart.md) davet, izinler, kasa paylaşımı ve Çöp Kutusu
- [API kılavuzu](guides/api-quickstart.md) oturum, kayıtlar ve yönetim uçları
- [Agent kullanım kılavuzu](guides/agent-quickstart.md) güvenli kurulum, arama ve kayıt kullanımı
- [Kayıt türleri ve MCP](guides/kayit-turleri-ve-mcp.html) etkileşimli referans
- [API geliştirme](../apps/api_py/README.md), [web geliştirme](../apps/web/README.md) ve [CLI/MCP](../packages/keywise-mcp/README.md)

## İşletim

- [Anahtar rotasyonu](runbooks/key-rotation.md)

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
| [014](adr/014-jwt-library-migration.md) | PyJWT geçişi |
| [016](adr/016-personal-keys-screen.md) | Anahtarlar ekranı |
| [017](adr/017-projects-screen.md) | Projeler ekranı |
| [018](adr/018-settings-security-and-sessions-screen.md) | Güvenlik ayarları ve oturumlar |
| [019](adr/019-abuse-budgets-and-local-consumer-boundaries.md) | Kaynak bütçeleri ve yerel istemci sınırları |
| [020](adr/020-company-roles-and-trash.md) | Şirket rolleri, kasa ve Çöp Kutusu |
| [021](adr/021-team-project-environment-grants.md) | Ekipler ve ortam izinleri |
| [022](adr/022-email-bound-invites-and-bulk-export.md) | Alıcıya bağlı davet ve toplu dışa aktarma |
| [023](adr/023-company-project-operation-permissions.md) | Proje işlemi izinleri |

Kod değiştiğinde ilgili kılavuzu aynı değişiklikte güncelleyin. Yeni bir belgeyi bu dizine ekleyin. ADR 013 ve 015 yalnız belirli bir sunucunun kurulumunu anlattığı için bu depoda yer almaz.
