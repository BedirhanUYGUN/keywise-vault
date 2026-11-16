# ADR-021 — Ekipler ve ortam bazında proje erişimi

Bir şirket yöneticisi, şirket içindeki kişileri ekiplere alır ve ekibi bir projeye atar. Ekip üyeliği kişinin Üye veya Yönetici şirket rolünü değiştirmez. Üye birden fazla ekipte olabilir. Kişiler ekranı erişimin doğrudan mı, ekipten mi geldiğini gösterir.

Her proje ortamında ayrı karar verilir: erişim yok, okuyabilir veya düzenleyebilir. Düzenleme okumayı da kapsar. Dışa aktarma, erişim verilen bir ortamda ayrıca açılır. Doğrudan izinler ve tüm ekip izinleri birleşir: bir kaynağın kaldırılması, başka bir kaynakla verilmiş izni iptal etmez. Yalnızca ekip üzerinden düzenleme izni verilmesi, proje ayarlarını veya proje erişim listesini değiştirme yetkisi vermez. Şirket yöneticisinin kendi şirketindeki tüm projelere erişimi korunur.

`ProjectAccessPolicy` ve `membership_repo.environment_permission` proje ve ortam yetkisini sunucuda denetler. Liste, arama, kayıt işlemleri ve dışa aktarma aynı kapsamı gözetir. Kullanıcının bir ortama erişim sağlayan son ataması kaldırıldığında o ortam artık listelenmez ve API’den açılamaz. Bu işlem istemciye daha önce teslim edilmiş bir değeri geri alamaz veya proje anahtarını döndürmez.

Ekip ataması ile kasa anahtarı paylaşımı ayrı adımlardır. **Ekipler → Kasa erişimi bekleyenler** bölümü, hangi üyenin hangi proje için beklediğini gösterir. Üye kasasını kurduğunda yönetici aynı satırdan **Anahtarı paylaş** işlemini yapabilir. Web anahtarı üyenin açık anahtarıyla istemcide sarar ve yalnızca şifreli zarfı gönderir. Sunucu üyenin güncel açık anahtarını doğrular. Proje anahtarı tüm projeye aittir; kapsam dışındaki ortamların şifreli kayıtları da API tarafından verilmez.

`GET /teams` şirket dizinini döndürür. `POST /teams` ekip oluşturur. `PUT /teams/{id}/members` ekip üyelerini, `PUT /teams/{id}/projects/{projectId}` proje ve ortam izinlerini günceller. Proje işlemi izinleri [ADR-023](023-company-project-operation-permissions.md) içinde tanımlanır. Bu uçlar şirket yöneticisine açıktır. `20261116_0025` geçişi `teams`, `team_members` ve `team_grants` tablolarını ekler ve mevcut doğrudan atamaları korur.

`GET /teams/{id}/vault-access` bekleyen üye ve proje çiftlerini listeler. `PATCH /teams/{id}` ekip adını değiştirir ve `DELETE /teams/{id}` ekibi kaldırır. `PUT /teams/people/{id}/teams` bir kişinin ekip üyeliklerini birlikte günceller. Ekipten çıkarılan kişinin o ekipte bekleyen davetleri iptal edilir. Ekip kaldırıldığında ona bağlı izinler ve davetler kalkar. Başka ekiplerden veya doğrudan gelen erişimler devam eder.
