# ADR-006: Production Deployment and Security Decisions

## Durum

Kabul edildi - 2026-05-25

Güncel üretim topolojisi paylaşılan Caddy, VPS üzerindeki Docker Compose ve tanıtım sitesi için Cloudflare Pages kullanır. Bu ADR ilk dağıtım kararlarını kaydeder. [Güncel VPS işletimi](../runbooks/self-host-vps.md)

## Baglam

Production readiness calismasinda birkac konu kod degisikliginden once net
karar gerektiriyordu: web hosting hedefi, observability saglayicisi, service
token stratejisi, vault setup/key wrap UX'i, key rotation modeli ve kayit
politikasi.

## Kararlar

1. (Tarihce) Web production hedefi Cloudflare Pages idi. API proxy `functions/api/[[path]].ts`
   ile `/api/* -> Render` seklinde calisir. Netlify production hedefi degildir.
2. Ilk fazda harici Sentry, Prometheus veya log drain kullanilmayacak. Buna
   ragmen structured log, request id, health endpoint ve client error endpoint
   korunur.
3. Service token plaintext export simdilik kullanilmayacak. Test tasarimi IDOR,
   expiry ve scope kurallarini korumaya devam edecek; CI/CD zero-knowledge SDK
   ayrica tasarlanacak.
4. Vault Setup UI ve Admin Key Wrap UI yapildi. Kullanici vault'u Settings
   uzerinden kurar; proje yoneticisi proje uyelerinin vault/key durumunu gorur
   ve eksik project key wrap'lerini tamamlar.
5. Key rotation hedefi tam otomatik rotation'dir. JWT `kid`, backend legacy key
   versioning ve zero-knowledge project key rotation ayni operasyonel model
   altinda ele alinacak.
6. Acik kayit aktif kalacak. Kayit serbesttir fakat e-posta dogrulamasi
   tamamlanmadan login ve uygulama erisimi verilmez.

## Sonuclar

- Eski Netlify config'i kaldirildi; dokumantasyon Cloudflare Pages'e cekildi.
- `ALLOW_OPEN_REGISTRATION=true` production ve Docker config'lerinde gorunur
  hale getirildi.
- Observability runbook'u harici servis zorunlulugu olmadan minimum sinyal
  kontratini tanimliyor.
- Tam otomatik rotation, kodun mevcut guvenlik kontrollerini bozmadan ayri ve
  testli faz olarak uygulanacak.
