# ADR-012: İlk proje anahtarı, eşzamanlı kullanım ve komut başlatma

## Durum ve tarih

Kabul edildi — 25 Ekim 2026, yerel uygulama ve izole doğrulama. Yayın ayrı onay gerektirir.

## Bağlam

Bir kullanıcının proje anahtarı GET isteğinin 404 dönmesi, projenin boş olduğu anlamına gelmez: anahtar henüz o üyeyle paylaşılmamış olabilir. CLI her 404'te anahtar oluşturuyordu. İki ilk kullanım da ayrı anahtar üretip aynı kullanıcının zarfını değiştirebiliyordu. Web tek sekmede Promise paylaşsa da başka sekme veya CLI ile yarışı koordine edemiyordu.

Windows başlatıcısı tüm komutları `shell: true` ile açtığı için boşluk içeren mutlak program yolu çalışmıyordu. Yalnız kabuğu kapatmak `.cmd`/`.bat` ve npm shim desteğini kaybettirirdi. Yayın betiğinde ise yedek hatası yayın akışını durdurmuyordu.

## Kararlar

1. Mevcut oturumlu `PUT /projects/manage/{project}/vault-keys/{user}` korunur. `VaultService`, canonical Project satırını `FOR UPDATE` ile kilitler; yetki, başlangıç kararı, zarf ve audit aynı transaction içindedir. Repository commit yapmaz. Slug/UUID desteği ve proje üyelik rolü korunur.
2. Kendi mevcut zarfına farklı payload yazmak `409 PROJECT_VAULT_KEY_EXISTS` verir. Özdeş tekrar timestamp ve audit değiştirmeden 200 döner. Salt mevcut zarfı 200 ile döndürmek yeterli değildir: eski istemci yanıtı yok sayıp kaybeden yerel anahtarı kullanabilir.
3. Aktörün kendi zarfı yoksa projedeki herhangi bir zarf veya güncel/geçmiş client-encrypted payload yeni başlangıcı engeller (`409 PROJECT_VAULT_KEY_SHARE_REQUIRED`). Üyelikten çıkarılmış kullanıcının zarfı da sayılır. Backend-only legacy kayıtlar ilk kasaya geçişi engellemez. Boş projede eski ilk hedef-üye kaydı ve kendi zarfı olan yöneticinin başka üyeye paylaşımı korunur.
4. Web/CLI, kaydı tamamlamadan önce sunucunun kabul ettiği zarfı açar. 409 sonrasında kendi zarfını tekrar GET eder; varsa kalıcı kazananı açar, hâlâ 404 ise paylaşım bekler. Kaybeden candidate cache'e konmaz. CLI eşzamanlı ekleme çağrılarını tek Promise'te birleştirir; salt okumalar anahtar oluşturmaz.
5. `/me/capabilities` yeni `projectVaultKeyInitialization: true` alanını sunar. Yeni istemciler yalnız ilk oluşturma için bunu arar; alanı olmayan eski API'de yazmadan güncelleme ister. Mevcut zarfın okunması bu kontrole bağlı değildir. Yeni API önce, yeni web/CLI sonra yayınlanır. Yeni endpoint, tablo veya migration eklenmez; AES-GCM/ECDH ve parola modeli değişmez.
6. CLI/MCP run başlatıcıları `cross-spawn` kullanır. Zaten kurulu/lock edilmiş 7.0.6 doğrudan bağımlılık yapılır; uygulamaya özel kabuk kaçış kodu yazılmaz. Native executable argümanları ayrı kalır; Windows batch/PATHEXT/npm shim desteği sürer. MCP stdout/stderr'i atar; kullanıcının CLI çıktı seçimi korunur. Komut+argüman API'si kabuk programı olarak yorumlanmaz; kabuk dili isteyen kullanıcı bunu açıkça bir kabuk executable'ıyla başlatır.
7. Yayın yedeği eski çalışan checkout/ayarlarla, candidate checkout ve `.env` değişikliğinden önce alınır. DB keşfi veya yedek hatasında akış durur. Kapsayıcı yokluğu tek başına ilk kurulum kanıtı değildir; eski DB data volume'u kaldıysa yayın durmalıdır. İlk geçişte CI sunucudaki eski deploy betiğini çalıştırabildiği için bağımsız doğrulanmış yedek kapısı korunur.

## Sonuçlar ve sınırlar

Bu değişiklik daha önce yanlış anahtarla yazılmış kayıtları onarmaz ve kaybolmuş anahtarı yeniden üretmez. Zarf kaybında client-encrypted veri varsa erişim paylaşımı veya geçerli yedek gerekir. Otomatik proje anahtarı rotasyonu eklenmez. Proje satır kilidi zarf PUT'larını koordine eder; secret CRUD, kimlik sıfırlama ve diğer bütün işlemlerle küresel bir transaction modeli iddia edilmez.

SQLite testleri kararları ve HTTP sözleşmesini kapsar; kilit davranışı ayrıca PostgreSQL 17 / READ COMMITTED üzerinde bağımsız transaction'larla doğrulanır. Windows testleri gerçek çocuk süreçlerini kullanır; tüm olası batch dili birleşimleri için garanti verilmez. Genel kabuk/dosya/ağ yetkili agent'a karşı OS izolasyonu veya mutlak gizlilik eklenmez.
