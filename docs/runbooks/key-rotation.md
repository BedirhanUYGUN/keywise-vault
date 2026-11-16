# Key Rotation Runbook

## Karar Durumu

Bu kılavuz mevcut tek anahtarlı yapı için planlı rotasyonu tarif eder. Anahtar sürümleme ve otomatik rotasyon tasarım notları son bölümde yer alır.

## JWT Secret

1. Yeni `JWT_SECRET_KEY` üret: en az 32 karakter, rastgele.
2. Kısa bakım penceresi aç.
3. Tüm aktif refresh token'ları revoke et.
4. Yeni env değerini deploy et.
5. Kullanıcıların tekrar login olmasını bekle.

## SECRET_ENCRYPTION_KEY

Yeni kayıtlar proje anahtarıyla istemcide şifrelenir. Sunucu anahtarını değiştirmeden önce eski sunucu şifrelemeli kayıtların durumunu kontrol edin.

Mevcut durumda güvenli prosedür:

1. Legacy backend-encrypted secret kalmadığını doğrula.
2. Backup al ve restore drill sonucunu kontrol et.
3. Yeni 32 byte base64 key üret.
4. `SECRET_ENCRYPTION_KEY` env değerini değiştir.
5. `/health/ready`, login, client-encrypted secret create/reveal smoke testlerini çalıştır.

Eski kayıtlar varsa Anahtarlar ekranındaki **Şimdi yükselt** işlemini veya toplu yükseltme akışını kullanın. Yükseltme tamamlanınca yetkili istemciyle kaydı açmayı doğrulayın. [İstemcide şifreleme](../adr/004-zero-knowledge-secret-architecture-and-backup.md)

## Otomatik Rotation Tasarim Notu

- JWT icin yeni token'lar aktif `kid` ile imzalanir; access token TTL boyunca
  eski public/secret key kabul edilir, sonra emekli edilir.
- Legacy `SECRET_ENCRYPTION_KEY` icin payload'a key version eklenir; decrypt
  coklu key ring ile denenir, yeni write sadece aktif key ile yapilir.
- Zero-knowledge project vault key rotation kullanici projeden cikarildiginda
  baslatilir: yeni project key uretilir, kalan aktif uyeler icin yeniden wrap
  edilir, eski wrapped key'ler revoke edilir.
- Rotation job idempotent olmalidir; yarida kalirsa ayni job tekrar
  calistiginda kalan kullanicilari tamamlamalidir.
