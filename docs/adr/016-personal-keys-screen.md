# ADR-016: Bireysel Anahtarlar ekranı ve açık kayıt aksiyonları

## Durum ve tarih

Kabul edildi — 8 Kasım 2026. Kullanıcının onayladığı taslak yerel uygulamaya taşınır.

## Bağlam

Bireysel kullanıcı kaydı kolayca eklemek, kullanım amacıyla doğru kaydı bulmak ve kopyalamak istiyor. Önceki ana ekranda ekleme yolu ağırlıklı olarak Ctrl+K açıklamasıyla anlatılıyor; satıra basmak beklenmedik biçimde kopyalama başlatıyordu. Dar ekranda tablo yatay kaydırma gerektiriyordu.

## Kararlar

1. Anahtarlar ekranı başlık, görünür Yeni kayıt düğmesi, arama, mevcut proje/ortam/sağlayıcı filtreleri ve responsive kayıt listesinden oluşur. Açıklama, kaynak ve izinler mevcut açık context sözleşmesinden okunur; gizli değer listeye yüklenmez.
2. Kaydın adı ve detay oku mevcut proje/ortam/kayıt bağlantısına gider. Kopyalama ayrı ve etiketli bir düğmedir. Mevcut useSecretClipboard, client decrypt, audit ve süreli pano temizliği korunur.
3. SSH/veritabanı/panel kayıtları alan seçimi, dosya kayıtları indirme için mevcut proje detayına yönlenir; kodlanmış zarf tek bir değer gibi kopyalanmaz.
4. Yeni kayıt, mevcut CommandPalette bileşenini opsiyonel initialMode=add ile açar. Bu giriş maskeli başlar, arama moduna geçmez. Kullanıcının elle verdiği ad/değişken adı öneriyle ezilmez. Yeni girişte boş değişken adı mevcut normalizasyonla kayıt adından türetilir. Ctrl+K paletinin varsayılan sözleşmesi korunur.
5. Formun saklama, şifreleme ve liste yenilemesi mevcut servisleri kullanır. Yeni endpoint, veri şeması, bağımlılık veya auth modeli eklenmez. Bakım/yükseltme, sayfalama ve hata durumları kullanılabilir kalır.
6. Vite geliştirme sunucusu loopback adresinde ve sabit 5173 portunda açılır; /api proxy'si yerel 4000 portuna gider. Bu yolun kullanımı için VITE_API_BASE_URL=/api seçilir. Üretim Nginx yapılandırması bu kararla değiştirilmez.

## Doğrulama

Yeni giriş, adın korunması ve şifreli kayıt isteği; detayın reveal/copy yapmaması; açık kopyalama, filtre sıfırlama ve çok alanlı kayıt aksiyonları önce başarısız davranış testleriyle tanımlandı. Projeler ekranının gelen kayıt bağlantısında detay penceresini maskeli açması da ayrı regresyon testiyle korundu. Ardından bütün web paketindeki 348 test ve TypeScript içeren üretim derlemesi geçti.

Yerel kabul ayrı PostgreSQL 17, API ve Mailpit ortamında sentetik kayıtlarla yapılır. Örnekler istemcide şifrelenir; üretim verisi ve sunucu ayarları bu çalışma için kullanılmaz. Yerel ortam ve demo kimlik bilgileri Git dışında .local-validation/design-local/ altında tutulur.
