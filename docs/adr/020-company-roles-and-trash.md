# ADR-020 — Şirket rolleri ve Çöp Kutusu

## Şirket rolü

Şirket hesaplarının `companyRole` değeri `member` (Üye) veya `admin` (Yönetici) olur. Organizasyon sahibi başlangıç yöneticisidir ve Kullanıcılar ekranından aynı şirketteki başka bir üyeye yönetici rolü verebilir. Eski proje üyelikleri proje erişimini belirler. Kayıtlı `viewer` izni ekranda “Okuyabilir”, eski `member` ve `admin` izinleri “Düzenleyebilir” olarak gösterilir.

Yöneticinin kendi şirketinin tüm aktif projelerine ve ortamlarına erişimi vardır. Web ve CLI ilk proje kasa anahtarını oluştururken aynı anahtarı tüm etkin yöneticiler için cihazda sarar. API, ilk anahtarı ve yönetici zarflarını tek işlemde kaydeder. Yönetici kasası kurulmamışsa ilk kurulum devam etmez.

Şirket sahibi yeni yönetici atarken, erişimi eksik projelerin anahtarlarını kendi kasasından açıp adayın açık anahtarıyla sarar. Rol ve zarflar tek işlemde kaydedilir. Plan, Çöp Kutusu’ndaki projeleri de kapsar. API, uygulama sırasında alıcı anahtarlarını ve proje listesini yeniden doğrular.

Eski kasalar için anahtarı olan hesap, **Ayarlar → Güvenlik → Şirket kasa erişimi** bölümünden tek seferlik aktarım yapabilir. İstemci doğrudan kendi proje anahtarı zarflarını kullanır. Aktarım kayıt değerlerini açmayı gerektirmez. Sunucuya yalnız şifreli zarflar gider. Mevcut anahtarı açabilen bir hesap, eski kasaları aktarmanın önkoşuludur.

## Silme akışı

- Şirkette kullanıcı, düzenleme izni olan ortamdaki kaydı Çöp Kutusu’na taşıyabilir. Projenin tamamını taşımak için [ADR-023](023-company-project-operation-permissions.md) kapsamındaki proje izni gerekir. Üye kendi taleplerini ve sonuçlarını görür. Yönetici şirketin bekleyen taleplerini görür.
- Taşınan kayıt ve projeler aktif API sorgularından, aramadan ve dışa aktarma akışından çıkar. Çöp Kutusu’ndaki veriler normal saklama kotasına dahildir. Kayıt anahtarı ve proje bağlantı adı kalıcı silmeye kadar rezerve kalır.
- Bir proje geri yüklendiğinde onunla birlikte taşınan kayıtlar da geri gelir. Ayrı talebi olan kayıtlar Çöp Kutusu’nda kalır. Proje kalıcı olarak silindiğinde veritabanı proje kayıtlarını ve sürümlerini de siler.
- Sunucu geri yükleme ve kalıcı silme için şirket yöneticisini doğrular. Talep durumu ve verinin değişikliği aynı işlemde kaydedilir. Talep ve denetim kaydı sadece işlem metadatası taşır.
- Çöp Kutusu öğeleri manuel onaya kadar bekler. Bireysel hesapların silme davranışı mevcut uçları kullanmaya devam eder.

`GET /trash` yönetici kuyruğunu veya üyenin kendi taleplerini getirir. `POST /trash/{id}/restore` geri yükler. `DELETE /trash/{id}` kalıcı olarak siler. Veritabanı geçişi `20261115_0024` ile uygulanır.
