# ADR-019: Kaynak bütçeleri, yerel tüketiciler ve kademeli Nginx modu

## Durum

2026-11-09 — yerel güvenlik paketi. Main'e alınmadı, canlıya uygulanmadı.

## Bağlam

Şifreli bir kayıt çalıştırılabilir sunucu dosyası değildir; ancak çok sayıda
kayıt ortak veritabanını, sınırsız okuma ise API belleğini tüketebilir. Bir
proje üyesinin değiştirdiği şifreli kaydın adı veya SSH alanı, başka üyenin
yerel dosya sistemi ve süreç yetkisine de taşınabilir. Şifreleme bu tüketim
sınırlarının yerine geçmez.

## Kararlar

1. Ticari plan kotalarından ayrı, sonlu kaynak bütçeleri uygulanır. Varsayılan
   sınırlar organizasyon başına 10.000 güncel kayıt ve 256 MiB; tüm
   organizasyonlar için 2 GiB mantıksal kayıt verisi; organizasyon başına
   dakikada 120 başarılı yazmadır. Değerler pozitif ortam ayarlarıdır.
2. `ResourceBudgetPolicy` global tekil satır, ardından organizasyon satırını
   kilitler. Başlangıç ve mutasyon sonrası gerçek SQL toplamları karşılaştırılır;
   veri, sürüm budaması ve kabul kararı aynı transaction'dadır. Okuma ve silme
   bütçede engellenmez; silme/cascade aynı kilit sırasını kullanır. Azaltıcı
   düzeltmeler, önceden aşılmış bütçede de yapılabilir.
3. Bütçe; güncel ve tarihsel ciphertext/legacy byte'ları, açık metadata,
   normalize arama alanları, etiket ve notları kapsar. PostgreSQL fiziksel
   alanı, audit, log ve yedekler ayrı operasyonel ölçüm/retention gerektirir.
   Bu sınırlar dosya sistemi kotası veya boş disk garantisi değildir.
4. Açık arama alanları Python whitespace/casefold semantiğiyle türetilir ve
   migration'da yalnız metadata okunarak doldurulur. Yetki ve filtreler SQL'de
   sayfalamadan önce uygulanır; yalnız sayfanın ciphertext'i yüklenir. Hesap
   export'u aynı JSON sözleşmesini sınırlı keyset batch'leriyle akıtır.
5. Kullanıcı askısı `suspended_at` ile legacy kayıttan ayrılır; `auth_epoch`
   access/refresh tüketicilerinde denetlenir. Askı eski oturumları iptal eder.
   Geçmiş inaktif hesaplarda kaynak bilinmediğinden migration güvenli tarafta
   askı uygular; organizasyon sahibi açmalıdır. Aktif epoch 0 hesaplar korunur.
6. Modern giriş ve hesap silme authKey kullanır. Otomatik 401 ham parola
   geri dönüşü kaldırılır; eski hesap geçişi kullanıcı tarafından açıkça
   seçilir. AES-256-GCM, Argon2, kurtarma ve httpOnly cookie modeli korunur.
7. SSH hedefi tüketim noktasında doğrulanır, kullanıcı `-l` ile ayrılır ve
   hedef `--` sonrasındadır. Dosya sırrının adı güvenli tek basename olmalıdır;
   dışa aktarma varsayılan olarak mevcut dosyayı değiştirmez. CLI/MCP'de
   üzerine yazma açık tercihtir. Bu işlemler yerel istemcinin yetkisiyle çalışır.
8. Kasa kilidi ortak generation'ı artırır. Gecikmiş unlock/decrypt/key-cache,
   IndexedDB yazımı, form dosya okuması, kopyalama ve export sonucu tekrar
   yayımlanamaz. Görünür plaintext, taslaklar, ayar parolaları ve gösterilen
   kurtarma anahtarı temizlenir. Çıkış yerel kilidi ağ yanıtından önce uygular.
   Önceden OS'ye gönderilmiş pano yazımı geri çağrılabilir bir işlem değildir.
9. Standart ve güçlendirilmiş Nginx gizli verisiz sabit log şeması kullanır.
   V1 marker yalnız observe anlamını korur. V2 marker/plan ayrıca
   `requests-enforce` (istek engelleme, bağlantı gözlemi) ve açıkça seçilen
   `enforce` modlarını bilir. Mod/policy byte/hash/peer uyuşmazlığı yayınları
   durdurur. Paket mevcut canlı marker'ını veya eşiği otomatik değiştirmez.
10. İstemciler geçerli kısa Retry-After ile güvenli okumayı en fazla iki kez
    tekrarlar. Mutasyonlar veya sonucu belirsiz ağ hataları otomatik yeniden
    gönderilmez. Depolama reddi ayrı 413 kodudur; sonsuz retry yapılmaz.

## Sonuçlar ve geçiş

Yeni bağımlılık veya ücretli servis yoktur. Global yazma kilidi aynı anda
yazmaları sıraya koyar; mevcut tek VPS için basit ve doğrulanabilir sınırdır.
Yoğun kullanımda kilit bekleme ve sorgu maliyeti ölçülmelidir. SQL toplamları
payload'ları Python'a taşımaz; yine de büyüyen veritabanında ölçüm gerekir.

Migration 0022 ve 0023 eklemelidir. Canlı yayın öncesi mevcut kullanım,
inaktif hesaplar, imaj/kaynak hash'leri ve koruma marker'ı yeniden ölçülür.
V1 renderer byte'ları korunur; V2 politika üretimi hash'i planla sabitlenen
aktivasyon betiğindedir. Mevcut V1 korumanın V2 moduna geçişi, önceki marker ve
policy hash'lerine bağlı açık `transition` işlemidir. Tarihsel journal yeniden
hedeflenmez; güncel korumalı baseline yedeklenir. Marker silerek geçiş yapılmaz.
Epoch bilmeyen eski uygulamaya dönüşte eski JWT'ler tekrar kabul edilebileceği
için oturum iptali ve imzalama anahtarı rotasyonu ayrıca planlanmalıdır.

İzole doğrulama ve yayın kapısı için
[paket runbook'u](../runbooks/security-package-2026-11-09.md) kullanılır.
