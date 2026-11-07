# ADR-014: JWT kütüphanesinin PyJWT'ye taşınması

## Durum ve tarih

Kabul edildi — 8 Kasım 2026, yayın öncesi bağımlılık kontrolü kapsamında.

## Bağlam

Yayın adayının CI kontrolünde `python-jose` 3.5.0 için `PYSEC-2026-4298` bildirildi. Önceden dolaylı `ecdsa` bağımlılığına tanımlanan audit istisnası da bu paketi kodda tuttuğu sürece gereksiz bir bağımlılık yüzeyi bırakıyordu. JWT kütüphanesi yalnız `app/core/security.py` içinde kullanılıyor; HTTP ve servis katmanları bu modülün `create_*_token`, `decode_token` ve `hash_token` fonksiyonlarını çağırıyor.

## Kararlar

1. `python-jose[cryptography]` yerine `PyJWT>=2.15.1,<3` kullanılır. Alt sınır resmî PyPI'de yayımlanmış 2.15.1 sürümüdür; büyük sürüm geçişi ayrı inceleme gerektirir. AES-256-GCM için gereken doğrudan `cryptography` bağımlılığı korunur.
2. Değişiklik JWT facade'ının import ve istisna sınırında kalır. Algoritma, gelen token'ın başlığından alınmaz: hem imza üretimi hem doğrulama sunucudaki `JWT_ALGORITHM` ayarını kullanır; decoder açıkça `algorithms=[settings.JWT_ALGORITHM]` gönderir.
3. Dört amaç (`access`, `refresh`, `email_verification`, `password_reset`) ve mevcut `sub`, `email`, `type`, `exp`, `jti` claim'leri, süreler ve her üretimde benzersiz `jti` korunur. Yeni zorunlu claim, issuer veya audience politikası eklenmez. Amaç kontrolleri mevcut servis/route sınırında kalır.
4. Geçersiz JWT için `InvalidTokenError` yakalanır ve mevcut `None` sonucu korunur. Ayar çözümleme hataları ve uyumsuz anahtar yapılandırması token doğrulama hatası olarak yeniden sınıflandırılmaz. Eski kütüphanede yapılandırma anahtarı hatası `JWKError`, PyJWT'de `InvalidKeyError` ile dışarı çıkar; genel `PyJWTError` yakalaması bu ayrımı değiştirirdi.
5. Mevcut token metni decode sırasında normalize edilmez veya yeniden üretilmez. Refresh, parola sıfırlama ve e-posta doğrulama kayıtları, kullanıcıdan gelen orijinal metnin SHA-256 hash'i ile bulunmaya devam eder. İmzaya eklenen base64 padding'i aynı claim'leri açsa da hash'i farklıdır. JWT anahtarı veya veritabanı şeması değişmez; mevcut HS256 oturumları geçiş sırasında zorunlu olarak sonlandırılmaz.
6. CI'daki eski `ecdsa` audit istisnası kaldırılır. `pip-audit` istisnasız çalışır; uygulama bağımlılıkları temiz ortamda kurularak eski JWT paketinin ve `ecdsa` dolaylı bağımlılığının kalmadığı ayrıca denetlenir.

## Doğrulama

`tests/test_jwt_compatibility.py`, iki kütüphaneden de bağımsız standart HMAC ile eski HS256 wire biçimini üretir. Dört token türünün claim/süre uyumu, benzersiz `jti`, eski refresh hash kaydının HTTP üzerinden rotasyonu ve replay iptali, `/me` amaç kontrolü, bozuk imza/süre/algoritma/payload sınıfları ve padding/raw hash davranışı kontrol edilir. Eski kütüphanede uyumluluk kontrolleri geçerken bağımlılık regresyonu başarısız olmalıdır; yeni kütüphanede bunların tamamı ve mevcut API test paketi geçmelidir. Temiz ortam audit sonucu, yayın kapısında ayrıca doğrulanır.

Bu taşıma tüm olası imzalı üçüncü taraf claim biçimleri için eşdeğer parser davranışı iddia etmez. Uygulamanın üretmediği `iat`, `aud`, özel header'lar veya yanlış tipli claim'ler için yeni kütüphanenin doğrulaması kapatılmaz. Uygulamanın mevcut yetki, cookie, Argon2, `kw2.` ve vault şifreleme sözleşmeleri değiştirilmez.

## Kaynaklar

- [Resmî PyJWT 2.15.1 yayını](https://pypi.org/project/PyJWT/2.15.1/)
- [Resmî PyJWT API ve algoritma allowlist uyarısı](https://pyjwt.readthedocs.io/en/stable/api.html)
