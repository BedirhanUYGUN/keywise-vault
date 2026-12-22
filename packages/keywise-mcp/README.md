# @keywise/mcp — `kw` CLI ve Keywise MCP sunucusu

Keywise kayıtlarını terminalden, Claude Code'dan ve Codex gibi stdio MCP istemcilerinden kullanır. Yeni secret panodan Keywise sürecine alınır; araç argümanına veya normal MCP yanıtına yazılmaz. Agent, hangi kaydı kullanacağını açıklama, izin, kaynak ve sunucu envanteri üzerinden seçer.

Uçtan uca örnekler: [Agent hızlı başlangıç](../../docs/guides/agent-quickstart.md). Mimari ve güven sınırı: [ADR-011](../../docs/adr/011-agent-context-and-output-boundary.md).

## MCP yanıt sözleşmesi

| Araç | İşlem | Modele dönen bilgi |
|---|---|---|
| `keywise_status` | Hesabı ve projeleri kontrol eder | Hesap, proje metadata'sı |
| `keywise_list_keys` | Sorgu/proje/ortam/sağlayıcı/tür/host/izin/kaynak ile filtreler | Kesin kimlik, anahtar adı, proje/ortam, sağlayıcı, tür, açık `context` |
| `keywise_list_servers` | Kayıtlı SSH envanterini ad/IP ile bulur | Sunucu metadata'sı, kayıtlı projeler ve sayıları |
| `keywise_describe_key` | Kaydın tipini ve bağlantı alanlarını açıklar | Bağlam, şemada açık alanlar (host/port/user…), gizli alanların yalnız adları |
| `keywise_update_context` | Mevcut kaydın bağlamını değiştirir | Kayıt metadata'sı; gizli değer değişmez |
| `keywise_add_key_from_clipboard` | Panodan yeni secret ekler | Kayıt metadata'sı |
| `keywise_add_structured_key_from_clipboard` | SSH/database/login ekler; gizli alan panodan gelir | Ad, tür, alan adları |
| `keywise_add_file_secret` | Yerel dosyayı şifreli kayıt olarak ekler | Ad, dosya adı ve boyut |
| `keywise_run` | Proje/ortam anahtarlarını env'e enjekte ederek komut çalıştırır | Yalnız çıkış kodu, enjekte edilen/atlanan anahtar adları |
| `keywise_run_with_key` | Yalnız seçilen tek kayıt/alanı bir env değişkeniyle komuta verir | Yalnız çıkış kodu ve enjekte edilen değişken adı |
| `keywise_ssh_run` | Özel anahtarla SSH komutu çalıştırır | Yalnız hedef, doğrulama yöntemi ve çıkış kodu |
| `keywise_copy_to_clipboard` | Tek değer veya seçilen alanı kullanıcı panosuna kopyalar | Ad ve alan adı |
| `keywise_write_env` | Ortamı `.env` dosyasına yazar | Anahtar adları, dosya yolu ve `.gitignore` uyarısı |
| `keywise_write_secret_file` | Dosya kaydını diske yazar | Yol, dosya adı ve boyut |

Genel MCP komutları `stdout/stderr` döndürmez. Çıktı maskelenmek yerine atılır; ham çalıştırma hataları sabit mesajlara çevrilir. Başarısız komutun çıkış kodu korunur. Ayrıntılı çıktıyı kullanıcı kendi terminalinde inceler. `get_value` veya `reveal` gibi değer döndüren bir MCP aracı eklenmemelidir. Bu sözleşme `test/mcp-tools.test.ts` ve `test/agent-execution.test.ts` ile korunur.

Bu sözleşme işletim sistemi izolasyonu sağlamaz. Aynı kullanıcıyla genel kabuk, dosya veya pano erişimi olan agent başka yollardan secret okuyabilir. Dışa aktarılan `.env`/dosyalar başka araçlarla okunabilir; serbest komutlar env değerlerini diske veya ağa gönderebilir. OS sandbox, ayrı kullanıcı ve ağ izin listesi bu sürümde kurulmaz.

`login` kaydının açık URL alanı yalnız HTTP(S) origin'ini (şema, host ve varsa port) içerir. Kullanıcı bilgisi, yol, sorgu ve fragment açıklama yanıtına girmez; tam URL şifreli kayıtta kullanıcının özel kullanımı için kalır. Geçersiz veya HTTP(S) dışı URL açık alan olarak sunulmaz.

## Kurulum ve giriş

Güncel API için `0021` migration'ı dağıtımın migration adımında uygulanmalıdır. Aşağıdaki tarif mevcut cihaza kurulum yapıldığı anlamına gelmez.

İstemci oturumlu `GET /me/capabilities` ile `secretContext`, `secretContextFilters`, `secretIdSearch` ve `environmentExportPermissions` desteğini kontrol eder. `404` eski API olarak ele alınır. Diğer hatalar işlemi durdurur. Desteklenmeyen bağlam ve filtreler yükseltme mesajı verir. Eski API kesin UUID araması sunmuyorsa erişilebilir kayıt bilgileri tam kimlik eşitliğiyle taranır.

```bash
npm ci
npm run build:crypto
npm run build -w packages/keywise-mcp
npm link -w packages/keywise-mcp
```

Global link isteğe bağlıdır; repo kökünde `node packages/keywise-mcp/dist/cli.js` da kullanılabilir.

Giriş kullanıcının **kendi terminalinde** yapılır:

```bash
kw login --api https://keywise.example.com/api
kw whoami
kw projects
```

Şifre sohbet mesajına veya agent komutuna yazılmaz; terminaldeki gizli isteme girilir. ADR-009'a göre sunucuya türetilmiş authKey gider; kasa anahtarı yerelde kalır. Private key cihaz anahtarıyla sarılı olarak `%APPDATA%\keywise\session.json` (macOS/Linux: `~/.config/keywise/`) altında tutulur. Cihaz anahtarı için OS keychain kullanılır; keychain çalışmazsa uygulama `600` izin tercihiyle yerel dosyaya döner ve sabit bir uyarı verir. Bu fallback aynı kullanıcının dosya erişimine karşı izolasyon değildir. `kw logout` yerel oturumu kaldırır. Hesap `zkn-v2` olmalıdır; eski hesapta önce web'den geçiş tamamlanır. Geçerli yerel oturum varken her eklemede web'e girilmez.

## Panodan ekleme ve bağlam

```bash
kw add CF_EXAMPLE_DNS_READ=@clipboard -p infra -e prod --provider cloudflare
kw context CF_EXAMPLE_DNS_READ -p infra -e prod --file ./token-context.json
```

`token-context.json`:

```json
{
  "description": "example.com DNS kayıtlarını denetler",
  "permissions": ["Zone:DNS:Read"],
  "resource": "example.com"
}
```

`kw add`, `add-fields` ve `add-file` komutları bağlamı ekleme sırasında `--context <dosya>` ile de alır. MCP'nin panodan ekleme araçları aynı nesneyi `context` argümanında alır; token değeri için argüman yoktur.

Bağlam açık metadata'dır: şifrelenmeden saklanır ve modele gösterilir. Token, parola, özel anahtar ve kimlik bilgisi içeren URL koymayın. `permissions` sağlayıcıdaki yetkinin açıklamasıdır; Keywise bu yetkiyi uygulamaz veya doğrulamaz. `kw context` / `keywise_update_context` önceki nesnenin tamamını değiştirir; `{}` bağlamı temizler.

Sunucu bağlamı ayrıca `serverName`, `host` ve `hostedProjects: [{name, path?, url?}]` kabul eder. Envanter kullanıcı tarafından doldurulur; canlı sunucu keşfi değildir. IP filtresi için `context.host` gereklidir; eski kayıtlardaki şifreli SSH `host` alanı kendiliğinden arama metadata'sına taşınmaz. Yeni çok alanlı kayıtta verilen host açık bağlama da eklenir. Tam sunucu JSON örneği hızlı başlangıç kılavuzundadır.

## Arama ve kullanım

```bash
kw ls -p infra -e prod
kw search cloudflare -p infra -e prod --permission Zone:DNS:Read --resource example.com
kw search --type ssh --host 203.0.113.10
kw describe PROD_SSH -p infra -e prod
kw get CF_EXAMPLE_DNS_READ -p infra -e prod
kw env pull -p infra -e dev -o .env
kw run -p infra -e dev -- npm run dev
```

`search`, `--provider`, `--type`, `--host`, `--permission`, `--resource` ve `-p/-e` filtrelerini destekler. Birden çok kayıt eşleşirse sonuçtaki kesin kayıt kimliğini kullanın. Proje ve ortamı açık belirtmek farklı token'lar arasında yanlış seçimi önler.

`kw get` varsayılan olarak panoya kopyalar; pano 30 saniyelik hedefle otomatik temizlenir. Ayrı temizleyici süreç pano modülünü hemen yükler ve kopyalama anında belirlenen bitiş zamanına kadar bekler; modül yükleme süresi bu hedefe eklenmez. İşletim sistemi veya pano sağlayıcısı duraklarsa kesin süre garantisi verilemez. Temizleyici süreç başlatılamazsa kopya silinmeye çalışılır ve işlem hata bildirir. Kullanıcının kendi terminalindeki `kw get --stdout` bilinçli olarak değeri yazdırır; bu komut agent'a verilmemelidir. `kw run` terminal çıktısını korur; MCP `keywise_run` yalnız durum döndürür ve seçilen proje/ortamın tüm anahtarlarını enjekte eder.

Şirket hesabında `kw env pull`, `kw run`, `keywise_write_env` ve `keywise_run` seçilen ortam için okuma ve dışa aktarma izni ister. `kw get` ve `keywise_run_with_key` seçilen kaydın okuma iznini kullanır. API toplu dışa aktarma yetki kontrolünü desteklemiyorsa istemci toplu işlemi yalnız hesabın bireysel olduğunu doğrulayabildiğinde sürdürür. [Şirket izinleri](../../docs/guides/company-quickstart.md)

Belirli bir token için `keywise_run_with_key` tercih edilir: `query` kesin kayıt kimliği veya benzersiz addır; `project`/`env` seçimi daraltır. `command`, `args` ve isteğe bağlı `cwd` çalıştırmayı tanımlar. `env_name` komutun beklediği değişken adını belirler (varsayılan kaydın `keyName` alanı; geçerli env adı zorunludur). Çok alanlı kayıtta tek alan `field` ile seçilir; dosya kaydı desteklenmez. Diğer Keywise kayıtları çözülmez. Mevcut süreç ortamı yine devralınır; OS/ağ izolasyonu sağlanmaz.

Örnek istek: “`infra/prod` içindeki Cloudflare DNS okuma kaydını izin/kaynakla bul, kesin kimliğini seç ve `keywise_run_with_key` ile mevcut DNS denetim komutuma `CLOUDFLARE_API_TOKEN` adıyla ver. Değeri dosyaya/panoya çıkarma; yalnız çıkış durumunu bildir.”

### SSH, bağlantı ve dosya kayıtları

```bash
kw add-fields PROD_SSH -t ssh -p infra -e prod --context ./server-context.json
kw ssh PROD_SSH -p infra -e prod
kw ssh PROD_SSH -p infra -e prod -- docker ps
kw get PROD_SSH -p infra -e prod -f host
kw dsn ANALYTICS_DB -p infra -e prod
kw add-file GCP_SERVICE_ACCOUNT --file ./sa.json -p infra -e prod
kw get GCP_SERVICE_ACCOUNT -p infra -e prod --out ./sa.json
```

SSH için özel anahtar geçici dosyaya yazılır, işlem sonunda silinir. Otomatik SSH komutunda özel anahtar gerekir. Yalnız parola olan kayıt kullanıcının etkileşimli terminalinde panoya kopyalama akışını kullanır. Host key/`known_hosts` doğrulaması korunur; ilk bağlantı kendi terminalinizden doğrulanmalıdır. Kayıtlı bir `knownHosts` alanı tek başına doğrulama dosyasını kurmaz.

Dosya kayıtları en fazla 512 KB'dır; dosya çıkışı `600` izin tercihiyle yazılır. `.env` aktarımı çok alanlı kayıtları `KEY_ALAN` şeklinde açar. Her ekleme komutundaki `--source` (MCP: `source_ref`) runbook/dosya işaretçisi tutar; dosyanın içeriğini yüklemez.

## MCP istemcisine bağlama

Claude Code için proje kökünde `.mcp.json` dosyası oluşturup şu stdio kaydını ekleyin:

```json
{
  "mcpServers": {
    "keywise": {
      "command": "node",
      "args": ["packages/keywise-mcp/dist/cli.js", "mcp"]
    }
  }
}
```

Başka dizin veya istemcide dosyanın mutlak yolunu kullanın. İstemcinizin stdio yapılandırmasında `command: node` ve `args: ["C:/.../packages/keywise-mcp/dist/cli.js", "mcp"]` eşdeğerini tanımlayın.

Codex CLI için kurulum komutu (örnek yolu kendi checkout yolunuzla değiştirin):

```bash
codex mcp add keywise -- node "C:/Projects/Keywise/packages/keywise-mcp/dist/cli.js" mcp
```

Bu komutun belgelenmesi istemci ayarlarının değiştirildiği anlamına gelmez. İstemciyi yeniden bağladıktan sonra `keywise_status` ile doğrulayın.

Örnek istek: “Panomdaki token'ı `infra/prod` altında `CF_EXAMPLE_DNS_READ` olarak kaydet; açıklama, izin ve kaynağı ekle. Pano değerini başka araçla okuma veya sohbete yazma.”

## Diğer notlar

- İlk kasa oluşturma güncel API'nin `projectVaultKeyInitialization` desteğini gerektirir; eski API'de mevcut anahtarlar okunur, yeni kurulum yazmadan durur. Ekleme çağrıları aynı süreçte tek ilk kurulum işlemini paylaşır. Başka istemci önce kaydettiyse 409 sonrası kalıcı anahtar alınır; salt okuma yeni anahtar oluşturmaz. Paylaşım bekleyen üyeye yeni kasa kurulmaz ([ADR-012](../../docs/adr/012-project-key-initialization-and-command-launch.md)).
- Windows komut başlatıcısı boşluklu mutlak executable yollarını ve `.cmd`/`.bat`/npm shim çözümlemesini `cross-spawn` ile destekler. Komut ve argümanları ayrı verin; kabuk ifadeleri gerekiyorsa bir kabuk programını açıkça seçin. MCP'nin çıktı atma sözleşmesi korunur.

- Kullanım okumaları `/audit/copy` üzerinden kaydedilir; yalnız metadata açıklaması kullanım kopyası sayılmaz.
- `.env` hedefinin `.gitignore` kapsamı kontrol edilir; uyarı erişim izolasyonu sağlamaz.
- Eski backend formatındaki kayıtlar CLI'dan açılamaz; web'de yeniden kaydedilmelidir.
- `~/.claude/secrets` gibi yerel runbook klasörleri otomatik içe aktarılmaz. Gizli değer içeren dosyaları agent'ın genel okuma araçlarıyla açtırmak bu akışın gizliliğini bozar.
