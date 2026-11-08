# ADR-017: Projeler ekranında ortak tasarım dili

## Durum ve tarih

Kabul edildi — 8 Kasım 2026. Onaylanan Projeler taslağı yerel uygulamaya uygulanır.

## Bağlam

Anahtarlar ekranının ardından Projeler ekranı da aynı görsel dili kullanmalıdır. Kullanıcı, kart zaten tıklanabildiği için ek “Projeyi aç” yazısı ve okunun kaldırılmasını istedi. Önceki projeler ekranında kartlar klavyeyle kullanılamıyordu; proje içindeki geniş tablo dar ekranda yatay kaydırma gerektiriyordu.

## Kararlar

1. Proje kartı tek bir yerel button ile açılır. Düzenleme ayrı bir kardeş düğmedir; yalnız proje admin'ine sunulur. Kartta ek açma yazısı veya oku bulunmaz. Arama ad, açıklama ve etiketleri kapsar; kart/liste görünümü ve sıralama istemcide yapılır.
2. Mevcut `GET /projects` yanıtına `description`, `environmentCounts`, `updatedAt` ve `managementId` eklenir. `id` slug olarak kalır; mevcut yönetim endpoint'i UUID beklediğinden düzenleme `managementId` kullanır. Eski yanıt alanları korunur. Bu alanları içermeyen API'de sayaçlar uydurulmaz ve düzenleme düğmesi gösterilmez.
3. Sayaçlar ve son kayıt güncellemesi mevcut toplu sorgudan hesaplanır. Prod okuma izni olmayan kullanıcının prod kayıt sayısı ve son kayıt güncellemesi özete katılmaz. Proje üyeliği, kiracı ve erişim politikası değişmez. Secret değerleri bu sorguya alınmaz; DB migration gerekmez.
4. Proje içinde varsayılan seçim Tümü'dür; `env` parametresi gönderilmez. Arama mevcut `/search` endpoint'ini proje ve filtre kapsamıyla kullanır. Sayfalama korunur; sıralamanın yalnız yüklenen sayfayı kapsadığı belirtilir.
5. Kayıt adına tek tıklama mevcut maskeli detay penceresini açar. Kopyalama ayrı aksiyondur. Çok alanlı ve dosya kayıtları detaydan kullanılır; kodlanmış zarf tek değer gibi panoya gönderilmez. Şifreleme, vault, audit ve pano süresi mevcut hook'larda kalır.
6. Proje oluşturma/düzenleme penceresinde ad ve açıklama öndedir; bağlantı adı ve etiketler Diğer seçenekler altındadır. Yeni kayıt mevcut tip/alan formunu bir modalda açar. Tümü görünümünden ekleme Geliştirme ortamını açıkça seçer. Dışa aktarımın başlangıç kapsamı ise Tüm ortamlar olur; mevcut prod onayı korunur.

## Doğrulama

Web testleri kartın klavyeyle açılmasını, açıklamada aramayı, liste/sıralamayı, sunucuda sayfalanan proje aramasını, maskeli detay açılmasını, UUID ile düzenlemeyi ve dışa aktarım kapsamını kapsar. API testleri ortam özetini viewer/member/admin ve prod erişimi olan/olmayan kullanıcılar için doğrular. Yerel tarayıcı kabulü `.local-validation/design-local` ortamında sentetik verilerle yapılır.
