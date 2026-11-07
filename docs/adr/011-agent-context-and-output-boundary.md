# ADR-011: Agent için aranabilir kayıt bağlamı ve komut çıktısı sınırı

## Durum

Kabul edildi. Uygulama kodu ve migration bu değişiklikle birlikte gelir; bu kayıt dağıtım veya cihaz kurulumu yapıldığını ifade etmez.

## Tarih

2026-10-24

## Bağlam

Kullanıcı yeni bir token üretip panoya kopyaladıktan sonra agent'a “değeri sohbete göstermeden Keywise'a kaydet” diyebilmelidir. Aynı sağlayıcının birkaç token'ı olduğunda ad, proje ve ortam tek başına seçim yapmaya yetmez. Kullanım amacı, sağlayıcıdaki yetkiler ve hedef kaynak görünür olmalıdır. Sunucu kayıtları da IP/ad ile bulunabilmeli; üzerinde hangi projelerin bulunduğu görülebilmelidir.

Mevcut MCP komut çalıştırma araçları `stdout/stderr` döndürüyordu. Secret'ı doğrudan döndüren bir araç bulunmaması yeterli değildi: çalıştırılan komut secret'ı yazdırınca aynı değer MCP yanıtına girebiliyordu. Bu nedenle “agent hiçbir koşulda göremez” sözü mevcut yetkilerle doğrulanamazdı.

## Karar

### Kayıt bağlamı açık metadata olarak tutulur

Secret kaydına aşağıdaki isteğe bağlı `context` alanı eklenir:

```json
{
  "description": "Üretim ortamındaki DNS kayıtlarını günceller.",
  "permissions": ["Zone:DNS:Edit"],
  "resource": "example.com bölgesi",
  "serverName": "A sunucusu",
  "host": "203.0.113.10",
  "hostedProjects": [
    { "name": "Mağaza", "path": "/srv/store", "url": "https://store.example.com" }
  ]
}
```

Bu alan kasanın şifreli değerinden ayrıdır. Arama ve listeleme için **bilerek şifrelenmeden saklanır**; yetkili API istemcileri ve MCP üzerinden model tarafından okunabilir. Parola, API token, özel anahtar, bağlantı dizesindeki parola veya başka gizli içerik bu alana yazılmaz. Alan adlarının izinli olması, serbest metne yanlışlıkla yazılan bir sırrı otomatik tanıyıp gizlemez.

`permissions` ve `resource`, doğru kaydı seçmeye yarayan kullanıcı beyanıdır. Keywise bunlarla Cloudflare veya başka bir sağlayıcının yetkisini uygulamaz ve doğrulamaz. Gerçek yetki sağlayıcı tarafında tanımlanır.

Mevcut `notes` ve `sourceRef` alanları ayrı kalır. `sourceRef` bir runbook/dosya işaretçisidir; dosyanın içeriğini yüklemez. Sunucu ve proje bağlamı, mevcut dokümanlar incelendikten sonra kullanıcı/agent tarafından girilen envanterdir. Sunucuya otomatik bağlanıp canlı proje keşfi yapılmaz.

### Seçim metadata ile yapılır, gizli değer yerelde kullanılır

- Listeleme ve arama; sorgu, proje, ortam, sağlayıcı, kayıt türü, host, izin ve kaynak filtrelerini destekler.
- `keywise_list_servers`, SSH kayıtlarını açık bağlamları ve kayıtlı proje sayılarıyla listeler. Host/IP filtresi kasadaki açık `context.host` alanını kullanır. Eski şifreli SSH host alanı kendiliğinden metadata'ya taşınmaz.
- `keywise_update_context`, mevcut kaydın yalnız bağlamını değiştirir. Verilen nesne önceki `context` nesnesinin tamamının yerini alır; `{}` bağlamı temizler. Token değerini değiştirmez.
- Panodan kayıt araçları `context` kabul eder; secret değeri araç argümanına konmaz. Pano Keywise sürecinde okunur, şifrelenir ve kayıt sonucu yalnız metadata olarak döner.
- Belirsiz eşleşmede rastgele kayıt seçilmez. Listeden dönen kesin kayıt kimliği kullanılarak işlem daraltılır.
- Belirli bir token kullanımı için `keywise_run_with_key`, yalnız seçilen kaydı/alanı çözer ve bir env değişkenine enjekte eder. `query` kesin kimlik veya benzersiz addır; proje/ortamla daraltılır. `env_name` varsayılan olarak kaydın anahtar adıdır ve geçerli env adı olmalıdır; çok alanlı kayıtta `field` zorunludur. Dosya kayıtları bu yolla çalıştırılmaz. Projenin diğer kayıtları listelenip çözülmez. Projenin tüm ortamını isteyen kullanım için mevcut `keywise_run` kalır.

### API özellikleri açık sözleşmeyle doğrulanır

Oturum gerektiren `GET /me/capabilities`, `{ "secretContext": true, "secretContextFilters": true, "secretIdSearch": true }` sözleşmesini sunar. İstemci özellik desteğini sürüm tahminiyle belirlemez. Yalnız bu sorgunun `404` yanıtı eski API kabul edilir; kimlik doğrulama, ağ ve diğer sunucu/protokol hataları eski sürüm gibi ele alınmaz ve işlem başarısız olur. Özellik gerektiren işlem için taze sorgu yapılır; sonuç önbelleğe alınmaz.

Kullanıcının açıkça verdiği `context` desteklenmiyorsa kayıt veya güncelleme, HTTP `426` API yükseltme mesajıyla durur; açıklama ve izinler atılarak sessizce kayıt yapılmaz. Desteklenmeyen bağlam filtreleri de kaldırılıp daha geniş bir arama yapılmaz. Yeni kayıt eklemede boş `{}` bağlamı gönderilmez; böylece bu eklemeler eski API'yle çalışabilir. Kullanıcı/çağıran `context` vermemişse otomatik üretilmiş host bağlamı eski API'ye gönderilmeyebilir: web'de SSH host'u ve sunucu adı, CLI/MCP'de SSH ve database host'u ile yalnız SSH sunucu adı. Bu istisna açıkça verilmiş metadata için geçerli değildir. Bağlamı temizleyen açık `{}` güncellemesi de destek doğrulamasına tabidir. Mutasyon sonucu belirsiz olduğunda istemci kendiliğinden ikinci kayıt isteği yapmaz.

API kesin kimlik aramasını desteklemiyorsa UUID seçimi, erişilebilir kayıt metadata'sı sayfalanarak ve `id` tam eşitliği kontrol edilerek çözülür. UUID'nin metin aramasında bulunmaması başka bir kaydın seçilmesine yol açmaz; bu geri dönüş için gizli değerler çözülmez.

### Açık URL ve dışa aktarma aynı yetki sınırını korur

`login` kaydındaki URL'nin modele açık izdüşümü yalnız HTTP(S) origin'idir: şema, host ve varsa port. Kullanıcı bilgisi, yol, sorgu ve fragment döndürülmez; geçersiz veya HTTP(S) dışı adresler açık URL olarak sunulmaz. Ayrıştırmadan önce açık `http(s)://` authority biçimi aranır; ters bölü ve kontrol karakteri içeren girdi reddedilir. Kısaltılmış/bozuk adresin URL ayrıştırıcısı tarafından onarılması onu açık host'a dönüştürmez. Tam ham URL, kullanıcının özel kullanımına yönelik şifreli payload içinde korunur. Bu kural `context` içindeki serbest metni otomatik temizleyen bir mekanizma değildir.

Hesap dışa aktarımı `GET /me/export`, her kaydın proje/ortamı için hem `can_read_env` hem `can_export_env` koşulunu uygular. Kayıt değerinin şifreli olması bu kontrolleri kaldırmaz; salt proje üyeliği dışa aktarma yetkisi değildir.

### Web formunun klavye ve etiket davranışı

Hızlı ekleme paletinde Enter kısayolu yalnız ana değer girişinden kaydeder. Diğer düğme, `summary`, seçim kutusu ve metin alanları kendi klavye davranışını korur; IME metin onayı kayıt veya kopyalama başlatmaz. Bağlam formu `useId` ile her örneğe ayrı, yeniden render sırasında sabit kalan alan ve yardım kimlikleri üretir. Aynı anda açık proje formu ve palet, birbirinin etiket/yardım hedefini kullanmaz.

### Genel MCP komutları ham çıktı döndürmez

`agentExecution.ts` MCP için ayrı yanıt sınırıdır:

- `runForAgent`, komutu `discardOutput: true` ile çalıştırır; yalnız `exitCode`, `injected` ve `skipped` döner.
- `sshForAgent`, uzak komutu aynı çıktı tercihiyle çalıştırır; yalnız `target`, `auth` ve `exitCode` döner.
- `secrets.ts` içindeki `runWithSelectedSecret`, tek kayıt kullanımında `stdio: "ignore"` ile çalışır; yalnız `exitCode` ve `injected` döner. MCP katmanındaki aynı sabit hata dönüştürmesini kullanır; değer döndüren bir yardımcı export edilmez.
- Alt süreç `stdout/stderr` akışları yakalanıp maskelenmek yerine atılır. Böylece tanınmayan biçimde yazdırılmış bir secret da genel komut çıktısıyla MCP yanıtına girmez.
- Çalıştırma hataları ham exception metni veya `cause` taşımayan sabit mesajlara çevrilir.
- Başarısız komutun çıkış kodu korunur; ayrıntılı hata incelemesi kullanıcının kendi terminalinde yapılır.

CLI'nin kullanıcının terminalindeki etkileşimli çıktısı korunur. `kw get --stdout` gibi kullanıcının açıkça değer istediği CLI yolları MCP araçlarına bağlanmaz.

### Güven sınırı açıkça belirtilir

Bu karar MCP'nin normal yanıtında secret içeriği döndürmesini engeller. Aynı işletim sistemi kullanıcısı altında genel kabuk, dosya okuma veya pano erişimi olan bir agent'a karşı mutlak gizlilik sağlamaz:

- `.env` veya dosya dışa aktarımı başka bir araçla okunabilir.
- Agent'ın pano okuma aracı varsa kullanıcı panosu ayrıca görülebilir.
- Serbest bir komut aldığı env değerlerini ağa gönderebilir, dosyaya yazabilir veya dolaylı kanallarla açığa çıkarabilir.
- Agent'ın çalıştırılan programı değiştirebilmesi de ayrı bir yetki sınırıdır.
- Tek kayıt aracı diğer Keywise kayıtlarını çözmez; alt süreç yine mevcut süreç ortamını devralır. Bu ortamda önceden bulunan credential'lar ayrıca temizlenmez.

Bu sürümde OS sandbox, ayrı kullanıcı kimliği, ağ izin listesi ve komuta özel yetki broker'ı uygulanmaz. Daha güçlü gizlilik için bu yetkilerin ayrı kimlik/süreç izinleriyle sınırlandığı bir mimari gerekir. Bu, sonraki çalışma olarak kalır; mevcut özelliklerin güvencesi gibi sunulmaz.

### SSH bağlantısı mevcut doğrulamayı korur

Otomatik SSH komutu için özel anahtar gerekir. Yalnız parola içeren kayıtlar kullanıcının terminalindeki etkileşimli akışla kullanılır. Host key/`known_hosts` kontrolü devre dışı bırakılmaz. İlk bağlantının host key doğrulamasını kullanıcı kendi terminalinden tamamlar; doğrulanamayan bağlantı agent için hata verir.

## Alternatifler

### Bağlamı şifreli payload içine koymak

API tarafında anahtar/IP/kullanım amacı araması için tüm kayıtların istemcide çözülmesi gerekirdi. Aranabilir ve bilerek açık tutulmuş dar bir metadata sözleşmesi seçildi; gizli değerlerin şifreli payload'da kalması zorunludur.

### Genel komut çıktısını maskelemek

Tam değer eşleşmesiyle redaksiyon; parçalara bölünmüş, dönüştürülmüş veya kodlanmış çıktıyı güvenilir biçimde engelleyemez. Genel MCP komutlarında tüm çıktıyı kapatmak seçildi. İleride belirli işlemler için açık alan listeli sonuç şemaları ayrıca tasarlanabilir.

### Hemen tam izolasyon kurmak

Ayrı kullanıcı, dosya izinleri ve ağ/komut kısıtları daha güçlü bir sınır sağlar; dağıtım ve kullanım modelinde ek mimari gerektirir. Bu değişiklik o modeli kurmaz ve bunun sağladığı güvenceyi üstlenmez.

## Sonuçlar ve geçiş

- Aynı sağlayıcının token'ları açıklama, izin ve kaynak üzerinden ayırt edilir; SSH kayıtları kayıtlı envanterle bulunur.
- API şemaları, serileştirme, arama, CLI/MCP ve web tipleri aynı `context` sözleşmesini taşır. Metadata güncellemesi mevcut proje yazma yetkisini kullanır.
- Genel MCP komutlarının çıktıya dayalı hata ayıklama kolaylığı azalır. Çıkış durumu modele, ayrıntılar kullanıcının terminaline kalır.
- `20261024_0021_secret_public_context.py` migration'ı API bu alanı kullanmadan önce dağıtımın migration adımında uygulanmalıdır. Mevcut kayıtlar boş bağlamla devam eder; mevcut credential içeriğinden otomatik metadata çıkarılmaz. Yeni çok alanlı kayıtta kullanıcı tarafından verilen host açık bağlama da eklenir.
- Yerel test ve derleme; gerçek hesapta giriş, canlı sunucu bağlantısı, migration'ın üretimde uygulanması veya MCP istemcisine kurulum anlamına gelmez.

## İlgili dosyalar

- `packages/keywise-mcp/src/agentExecution.ts` — izinli durum alanları ve sabit hata mesajları.
- `packages/keywise-mcp/src/{mcp,secrets,cli,api}.ts` — araçlar, arama, pano ve yerel kullanım.
- `packages/keywise-mcp/test/agent-execution.test.ts` — çıktı/hata sentinel'inin yanıt sınırını geçmediğini doğrular.
- `packages/keywise-mcp/src/secrets.ts` / ilgili testler — tek kayıt kullanımında yalnız seçilen değerin çözüldüğünü ve diğer kayıtların yüklenmediğini doğrular.
- `packages/crypto/src/types.ts` — ortak bağlam tipi.
- `apps/api_py/app/{schemas/secrets.py,services/secret_service.py,db/repositories/secret_repo.py}` — metadata sözleşmesi ve saklama.
- `apps/api_py/app/api/routes/me.py` / `services/account_service.py` — oturumlu özellik sözleşmesi ve hesap dışa aktarma yetkileri.
- `packages/crypto/src/secretFields.ts` — login URL'sinin açık HTTP(S) origin izdüşümü.
- `apps/web/src/core/palette/CommandPalette.tsx` / `features/projects/components/SecretContextFields.tsx` — klavye kapsamı ve form örneğine özel kimlikler.
- `docs/guides/agent-quickstart.md` — kullanıcı ve agent akışları.
