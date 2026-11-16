# ADR-022 — E-posta davetleri ve toplu dışa aktarma

Yeni e-posta davetleri alıcının e-posta adresine bağlanır. Adres daha önce fiilen doğrulanmamışsa, doğrulama bağlantısı ve Keywise şifresi birlikte gerekir. Yeni hesap oluşturulursa üyelik ve davet kullanımı bu doğrulama işleminde birlikte kaydedilir. Yanlış adresle yapılan işlem daveti tüketmez. Elle paylaşılan genel proje kodları e-posta adresine bağlı değildir.

`POST /teams/{team_id}/invites/email` yöneticinin bir üye adayını belirli bir ekibe davet etmesini sağlar. Oluşturulan bağlantı varsayılan olarak 72 saat geçerlidir ve bir kez kullanılabilir. Yeni bağlantı önceki bekleyen bağlantının yerini alır. Üye ekipten çıkarıldığında bekleyen davetleri de iptal edilir. Kayıt ve oturumu açık hesaplar mevcut davet kabul yolunu kullanır. Ekip daveti yalnız ekip üyeliği verir. Proje izinleri ekibin atamalarından gelir. Üye kasasını kurduktan sonra yönetici **Kasa erişimi bekleyenler** bölümünden ilgili proje anahtarını paylaşabilir.

`20261116_0026` geçişi davet hedefi ve alıcı alanlarını ekler. Eski, kullanılmamış tek kullanımlık davetler aynı işlemde kaydedilen denetim kaydıyla eşleştirilir. Eşleşen e-posta davetleri alıcısına bağlanır ve doğrulanmış genel kodlar kullanılabilir kalır. Türü belirlenemeyen tek kullanımlık bağlantılar devre dışı kalır ve yeniden gönderilebilir.

Web, `kw env pull`, `kw run` ve MCP’nin tüm ortamı kullanan işlemleri `forExport=true` ile aynı ortam iznini kontrol eder. Şirket hesapları için olağan liste ve arama cevapları şifreli değer taşımaz. Tekil kayıt açma mevcut okuma iznine tabidir. Eski bir API’ye bağlanan yeni CLI, dışa aktarma kontrolü desteklenmiyorsa işlemi yalnız hesabın bireysel olduğu açıkça doğrulandığında sürdürür.
