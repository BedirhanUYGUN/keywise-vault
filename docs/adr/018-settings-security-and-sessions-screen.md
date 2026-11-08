# ADR-018: Ayarlar ekranında güvenlik ve gerçek oturum durumu

## Durum ve tarih

Kabul edildi — 8 Kasım 2026. Onaylanan Ayarlar taslağı yerel uygulamaya uygulanır.

## Bağlam

Anahtarlar ve Projeler ekranlarının ardından Ayarlar da aynı tasarım dilini kullanmalıdır. Taslaktaki oturum sayısı örnektir; ürün gerçek sunucu durumunu göstermelidir. Kasa kilidi, hesap oturumu ve kurtarma anahtarı ayrı kavramlar olarak açıklanmalıdır.

## Kararlar

1. Güvenlik varsayılan bölümdür; Oturumlar ve Profil `aria-pressed` düğmeleriyle açılır. `SettingsPage` görünümü, `useSettings` yükleme/tercih/oturum işlemlerini, panel bileşenleri de içerik ve pencereleri yönetir. CSS bu ekrana uygulanır. Profil, maskeleme, plan/kota, veri işlemleri ve ekip hesabına geçiş korunur; ek hesap işlemleri açılır bölümlerdedir.
2. Mevcut `lockVaultNow` ve `unlockVault` kullanılır. Kilitleme bellekteki çözme anahtarlarını ve tarayıcıdaki sarılı kimlik kaydını temizler, diğer sekmelere yayılır; HTTP hesap oturumu sona ermez. Cihaz tercihi fiziksel cihaz takibi değil bu tarayıcı profilinin `persist`/`memory` tercihidir. Sekiz saatlik kasa kullanımı süresi ve IndexedDB cihaz anahtarı davranışı değiştirilmez.
3. Giriş şifresi ADR-009'daki tek şifredir. Şifre değişimi mevcut `prepareCredentialChange` ve `POST /me/credentials` ile aynı kimliği yeni şifreyle yeniden sarar. Ham şifre veya kasa anahtarı sunucuya gönderilmez. Kurtarma yenileme şifre doğrulamasıyla mevcut `rotateRecoveryKey` üzerinden yapılır; eski anahtar yeni profil kaydedildiği anda geçersiz olur. Yeni anahtar yalnız paylaşılan `RecoveryKitModal` içinde gösterilir; kaydetme/kopyalama ve onay şartı korunur. Mevcut anahtar tekrar gösterilmez; profil güncellenme tarihi anahtar tarihi olarak sunulmaz.
4. `GET /me/sessions` yanıtına geriye uyumlu `isCurrent: bool = false` eklenir. Mevcut refresh cookie'nin hash'i yalnız kullanıcının aktif oturum satırlarıyla karşılaştırılır. Cookie yoksa veya eşleşmiyorsa hiçbir satır mevcut sayılmaz. User-agent/IP ile tahmin yapılmaz. Web tipi eski API için alanı isteğe bağlı tutar. Token/hash yanıtlanmaz; migration veya yeni endpoint yoktur.
5. Sayaç, iptal edilmemiş ve süresi dolmamış refresh oturumlarının sayısıdır; cihaz veya çevrimiçi kullanıcı sayısı değildir. Liste ilk açılışta ve görünür sekmede 30 saniyede bir yenilenir; elle Yenile de vardır. Hata ile boş liste ayrılır. Son yenileme son auth/refresh zamanıdır; anlık aktivite değildir. IP, user-agent, oluşturulma ve bitiş metadata'sı ayrıntıda gösterilir.
6. Mevcut oturumun satırında Sonlandır bulunmaz. `Diğer oturumları kapat` yalnız mevcut satır cookie ile eşleştirilebiliyorsa gösterilir; cookie bulunmayan mevcut backend toplu iptal davranışı değiştirilmez. Tekil/toplu iptal onay penceresi kullanır. İptal sadece refresh yetkisini keser: mevcut access JWT'si süresi dolana kadar kullanılabilir (varsayılan 30 dakika). Anında erişim kesme ve uzaktan kasa belleği temizleme bu değişiklikte yoktur; UI bu sınırı açıklar.
7. Pano süresi ve maskeleme mevcut preferences endpoint'ine kısmi güncellemelerle kaydedilir. Başarısız istekte yerel tercih değiştirilmez; mevcut özel pano süresi seçenekte korunur. Kasa kilidi tercihi yalnız bu tarayıcıda saklanır. Auth cookie modeli, kripto algoritmaları ve saklama sözleşmeleri değişmez.

## Doğrulama

- Web: 365 test / 45 dosya. Şifre türetme çağrısı, yanlış/zayıf şifre, kurtarma kaydetme kapısı, kilit/açma, tercih hatası, güncel sayaç, mevcut oturum ve iptal onayı, profil/ekip geçişi kapsanır. TypeScript/üretim build ve değişen dosyaların ESLint kontrolü geçer.
- API: 375 test. Cookie ile yalnız doğru oturumun işaretlenmesi ve cookie yokken tahmin yapılmaması kapsanır.
- Yerel `.local-validation/design-local/settings-check.mjs` ayrı sentetik hesapta gerçek API ve paylaşılan WebCrypto kullanır: şifre değişimi sonrası aynı kaydı çözme, eski şifrenin reddi, kurtarma yenileme/eski anahtarın reddi, tekil/toplu iptal ve mevcut oturumun korunması, access JWT geçiş süresi, Mailpit bağlantısı ve kurtarma anahtarıyla şifre sıfırlama sonrası aynı kayda erişim.
- Tarayıcı: demo hesapta kasa kilitle/aç, oturum sonlandırma ve gerçek sayaç, masaüstü/dar görünüm. Canlı ortam değiştirilmez.
