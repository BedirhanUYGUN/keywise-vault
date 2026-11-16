# Keywise API kılavuzu

Doğrudan çalışan yerel API için taban adres `http://127.0.0.1:4000` olur. Nginx veya Vite vekili üzerinden adresin sonuna `/api` eklenir. Aşağıdaki yollar taban adrese göredir. Şemaları geliştirme ortamında `/docs` ve `/openapi.json` üzerinden inceleyebilirsiniz. Production bu yolları kapatır.

## Kimlik doğrulama

Yeni hesaplarda istemci, normalize edilmiş e-posta ve giriş parolasından `deriveCredentialKeys` ile `kw2.` önekli bir `authKey` üretir. API, bu değeri kayıt ve girişte `password` alanından alır. İstemci kasa anahtarını ayrı türetir. Mevcut web ve CLI türetme işlevlerini kullanın. [Kasa ve kimlik sözleşmesi](../adr/009-single-password-vault-and-recovery-key.md)

```json
{
  "email": "ali@example.com",
  "password": "<istemcide-turetilen-kw2-authKey>"
}
```

| Uç | Davranış |
| --- | --- |
| `POST /auth/register` | Giriş alanlarına ek olarak `firstName`, `lastName` ve `purpose` alır. Normal kayıt için `purpose: "personal"` kullanılır. Şirket oluşturmak için `purpose: "organization"`, `organizationMode: "create"` ve `organizationName` gönderilir. Davetli kayıt `organizationMode: "join"` ve `inviteCode` alır. Başarı kodu 201’dir. |
| `POST /auth/verify-email` | `token` alır. Alıcıya bağlı davetlerde gerektiğinde `409 INVITE_PASSWORD_REQUIRED` döner. Aynı token ile `authKey` gönderilince doğrulama ve bekleyen üyelik tamamlanır. |
| `POST /auth/resend-verification` | `email` alır ve doğrulama bağlantısı ister. |
| `POST /auth/login` | Başarıda `accessToken`, `refreshToken`, `tokenType`, `expiresAt` döndürür ve HttpOnly çerezleri ayarlar. Doğrulanmamış hesap 403 ve `email_not_verified` kodu alır. |
| `POST /auth/bootstrap` | Tarayıcı oturumunu kontrol eder. Geçerli çerez varsa `authenticated` ve `user`, yenileme gerekirse `tokens` döndürür. |
| `POST /auth/refresh`, `POST /auth/logout` | Web çerezlerini kullanır. CLI, refresh token’ı uygun istekte `refreshToken` alanıyla gönderebilir. |

Web, HttpOnly çerezlerle çalışır. Terminal ve programatik istemciler korumalı API uçlarında `Authorization: Bearer <accessToken>` kullanabilir. Üretilen anahtarları ve token’ları loglamayın.

## Kasa, parola ve oturum

- `GET/PUT /me/vault-profile` açık anahtar, şifreli özel anahtar ve türetme parametrelerini taşır.
- `POST /me/credentials` yeni modelde parolayı ve kasa profilini aynı işlemde değiştirir. `currentPassword` ve `newPassword` türetilmiş anahtarlar, `vaultProfile` yeniden sarılmış kasa profilidir. `PATCH /me/password` eski hesap akışı içindir ve zkn-v2 hesaplarda 409 döner.
- Parola sıfırlama `POST /auth/forgot-password` ile başlar. `POST /auth/reset-password/prepare` token’ı tüketmeden kasa için gereken şifreli veriyi döndürür. `POST /auth/reset-password` türetilmiş `newPassword` ile, kasa korunacaksa kurtarma anahtarıyla yeniden sarılmış `vaultProfile` alır. `discardVault: true` kasa kimliğini kaybetmeyi açıkça onaylayan ayrı yoldur.
- `GET /me/sessions` oturumları listeler. `DELETE /me/sessions` mevcut refresh çerezi varsa diğer oturumları, çerez yoksa bütün oturumları sonlandırır. `DELETE /me/sessions/{session_id}` belirtilen oturumu sonlandırır. Verilmiş access JWT kendi süresi bitene kadar kullanılabilir.
- `GET /me`, `GET /me/activity`, `GET /me/quota`, `PATCH /me/profile` ve `PATCH /me/preferences` hesap ve kullanım bilgilerine erişir.
- `GET /me/capabilities` desteği bildirir. Güncel alanlar `secretContext`, `secretContextFilters`, `secretIdSearch` ve `environmentExportPermissions` değerleridir.

## Proje ve kayıt

| Uç | Davranış |
| --- | --- |
| `GET /projects` | Erişilebilen projeler ve etkin `readEnvironments`, `editEnvironments`, `exportEnvironments`, `canEditProject`, `canTrashProject` bilgileri. |
| `GET /projects/{project_id}/secrets?env=dev&limit=20&offset=0` | Sayfalı kayıt listesi. `provider`, `tag` ve `type` filtreleri kullanılabilir. Şirket hesaplarının normal liste ve arama cevapları şifreli değer içermez. |
| `POST /projects/{project_id}/secrets` | İstemcide şifrelenen `encryptedValue` ile kayıt oluşturur. |
| `PATCH /secrets/{secret_id}` | Kayıt alanlarını günceller. Yeni `encryptedValue` sürüm oluşturur. |
| `GET /secrets/{secret_id}/reveal` | Okuma yetkisiyle şifreli değeri alır. Çözme istemcide yapılır. Eski sunucu şifrelemeli kayıtlar için istemcide yükseltme akışı kullanılır. |
| `GET /secrets/{secret_id}/versions`, `POST /secrets/{secret_id}/versions/{version}/restore` | Sürüm geçmişi ve sürüm geri yükleme. |
| `GET /search?q=...` | Erişilebilen projeler ve ortamların açık kayıt bilgilerini arar. |
| `DELETE /secrets/{secret_id}` | Şirket hesabında ortam düzenleme izniyle Çöp Kutusu’na taşır. Bireysel projede silmeyi proje yöneticisi yapar. |

`GET /projects/manage` yönetilebilen projeleri listeler. `POST /projects/manage` proje oluşturur. `PATCH /projects/manage/{project_id}` proje bilgilerini düzenler. `DELETE /projects/manage/{project_id}` şirket projesini Çöp Kutusu’na taşır. İstemcide yönetim işlemleri için proje özetindeki `managementId` UUID’sini kullanın.

## Şirket, ekip ve davet

- `GET /teams` yöneticinin şirket dizinini döndürür. `POST /teams` ekip oluşturur. `PATCH /teams/{team_id}` ve `DELETE /teams/{team_id}` ekip adını günceller ve ekibi kaldırır. `PUT /teams/{team_id}/members` ekip üyelerini, `PUT /teams/people/{user_id}/teams` kişinin ekiplerini belirler.
- `POST /teams/{team_id}/invites/email` bir alıcıya ekip daveti gönderir. `POST /organizations/{project_id}/invites/email` doğrudan proje daveti gönderir. E-posta davetleri alıcıya bağlıdır ve tek kullanımlıktır. Genel proje kodları `/organizations/{project_id}/invites` altında yönetilir. Oturum açmış alıcı `POST /organizations/invites/accept` ile kodu kullanır.
- `PUT /teams/{team_id}/projects/{project_id}` ortam atamalarının tamamını alır. `projectPermissions` gönderildiğinde proje işlemi izinlerini de ayarlar. Alan atlanırsa mevcut proje işlemi izinleri korunur.
- `POST /projects/manage/{project_id}/members` ve `PATCH/DELETE /projects/manage/{project_id}/members/{user_id}` doğrudan üyeliği ve kayıt erişimini yönetir. `POST /projects/manage/{project_id}/access` ortam bazında okuma ve dışa aktarmayı, `PUT /projects/manage/{project_id}/members/{user_id}/project-permissions` proje işlemlerini yönetir.
- `GET /teams/{team_id}/vault-access` bekleyen üye kasa erişimlerini yöneticiye listeler. `GET /projects/manage/{project_id}/vault-key` kullanıcının sarılmış anahtarını, `GET /projects/manage/{project_id}/vault-initialization` ilk kasa kurulumu için yönetici alıcılarını verir. `PUT /projects/manage/{project_id}/vault-keys/{target_user_id}` istemcide alıcıya sarılmış zarfı kaydeder. Şirket projesinde ilk anahtar yönetici zarflarıyla aynı işlemde kaydedilir.

Aşağıdaki örnek, `PUT /teams/{team_id}/projects/{project_id}` ile geliştirme ortamına ve proje bilgilerine düzenleme izni verir.

```json
{
  "environments": [
    { "environment": "dev", "level": "edit", "canExport": true }
  ],
  "projectPermissions": {
    "canEditProject": true,
    "canTrashProject": false
  }
}
```

`GET /trash` üyeye kendi taleplerini, yöneticiye bekleyen şirket taleplerini döndürür. Yönetici `POST /trash/{entry_id}/restore` ile geri yükler, `DELETE /trash/{entry_id}` ile kalıcı siler. [Şirket kullanımı](company-quickstart.md)

## İçe ve dışa aktarma

Web, dosyayı istemcide ayrıştırır ve kayıtları şifreleyerek yazar. Eski sunucu tarafı `/imports/preview` ve `/imports/commit` uçları ile düz metin `/exports/{project_id}`, `/exports/{project_id}/all` ve servis tokenı dışa aktarma uçları 410 döner.

Şirket hesabında web, CLI ve MCP `GET /projects/{project_id}/secrets?env=dev&forExport=true` ile toplu kullanım için şifreli değerleri alır. İstekte tek bir ortam belirtilir. API hem o ortamı okuma hem dışa aktarma iznini kontrol eder. Çözme ve çıktı biçimlendirme istemcide yapılır. `GET /me/export` da şirket kayıtlarında aynı ortam izinlerini uygular.

## Denetim ve yanıtlar

`POST /audit/copy` web veya CLI kopyalama olayını kaydeder. `GET /audit` şirket yöneticisine şirket kayıtlarını sunar. `action`, `projectId`, `userEmail`, `from` ve `to` filtreleri kullanılabilir. Kendi etkinlikleriniz için `GET /me/activity` kullanın.

Hata yanıtını HTTP durumuyla birlikte değerlendirin. 401 oturum gerektirir. 403 yetki eksikliğini, 404 bulunamayan kaynağı, 409 çakışmayı, 410 kapanmış eski işlemi, 422 geçersiz girişi ve 429 hız sınırını bildirir. Tanımlı iş hatalarında yanıt, `detail` ile birlikte bir hata kodu taşıyabilir.
