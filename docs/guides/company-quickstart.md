# Şirket hesabı, ekipler ve proje erişimi

Şirket hesabının sahibi yönetici olarak başlar. **Ekip & Erişim**, **Kullanıcılar** ve **Denetim Kaydı** şirket yöneticilerine açıktır. Üyeler kendilerine atanan projelerde verilen izinlerle çalışır.

## Ekip kurma ve davet

1. **Ekip & Erişim → Ekipler** ekranında bir ekip oluşturun veya mevcut ekibi seçin.
2. Yeni bir kişi için **Ekibe davet et** ile alıcı adresini girin. Mevcut şirket kullanıcısını **Kişiler** ekranından da ekibe atayabilirsiniz.
3. Alıcı bağlantıyı davetin gönderildiği adresle açar. Yeni hesapta e-posta doğrulaması tamamlandığında ekip üyeliği kaydedilir.

Ekip daveti tek kullanımlıktır ve varsayılan olarak 72 saat geçerlidir. Aynı alıcıya gönderilen yeni davet önceki etkin bağlantının yerini alır. Doğrudan proje daveti için **Ekip & Erişim → Proje yönetimi → Davetler** bölümünü kullanın. [Davet sözleşmesi](../adr/022-email-bound-invites-and-bulk-export.md)

## Proje izinleri

**Ekip & Erişim → Proje erişimi** altında projeyi ve ekibi seçin. **Yerel**, **Geliştirme** ve **Üretim** için ayrı izin verilebilir.

| İzin | Üyenin yapabileceği işlem |
| --- | --- |
| Okuma | Ortam kayıtlarını listeleme ve açma |
| Düzenleme | Okuma, kayıt ekleme, güncelleme ve Çöp Kutusu’na taşıma |
| Dışa aktarma | Okuma izniyle birlikte web, CLI ve MCP üzerinden toplu kullanım |
| Proje bilgilerini düzenleme | Projenin adını, açıklamasını ve etiketlerini değiştirme |
| Projeyi Çöp Kutusu’na taşıma | Projeyi, içindeki kayıtlarla birlikte aktif listeden kaldırma |

Ekip ve doğrudan atamalardan gelen izinler birleşir. Bir izni tamamen kaldırmak için o izni veren her atamayı kaldırın. Yalnız proje işlemi izniyle üye proje bilgilerini görebilir. Kayıtları açmak için ortam izni, şifreli değerleri çözmek için kasa erişimi gerekir. Şirket yöneticileri kendi şirketlerindeki projeleri yönetebilir. [Ortam atamaları](../adr/021-team-project-environment-grants.md) · [Proje işlemleri](../adr/023-company-project-operation-permissions.md)

## Bekleyen kasa erişimi

1. Üye hesabında kasayı kurar.
2. Yönetici **Ekip & Erişim → Ekipler → Kasa erişimi bekleyenler** bölümünden ilgili üye ve projeyi bulur.
3. **Anahtarı paylaş** işlemi proje anahtarını yöneticinin tarayıcısında üyenin açık anahtarıyla sarar. Üye, ortam izinleri kapsamındaki kayıtları açabilir.

Yeni şirket projelerinde ilk kasa anahtarı mevcut yöneticiler için aynı işlemde hazırlanır. Eski bir şirket projesindeki yönetici anahtarı eksikse, projeyi açabilen kullanıcı **Ayarlar → Güvenlik** bölümündeki şirket kasa aktarımı işlemini kullanabilir. [Şirket kasası](../adr/020-company-roles-and-trash.md)

## Çöp Kutusu ve silme talepleri

Üye, izin verilen kaydı veya projeyi Çöp Kutusu’na taşır ve **Silme taleplerim** ekranından durumunu takip eder. Şirket yöneticisi **Çöp Kutusu** ekranında bekleyen öğeleri görür ve her öğe için **Geri yükle** veya **Kalıcı sil** işlemini seçer.

Proje taşındığında içindeki kayıtlar da aktif listelerden kalkar. Proje geri yüklenince onunla birlikte taşınan kayıtlar geri gelir. Daha önce ayrı silme talebi oluşturulan kayıtlar Çöp Kutusu’nda kalır. Kalıcı proje silme, içindeki kayıtları ve sürüm geçmişlerini de siler. [Çöp Kutusu sözleşmesi](../adr/020-company-roles-and-trash.md)
