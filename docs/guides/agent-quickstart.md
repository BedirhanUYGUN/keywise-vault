# Agent ile Keywise: panodan kaydet, bağlamla bul, yerelde kullan

Bu kılavuz, gizli değeri sohbete veya araç argümanına yazmadan kayıt ekleme ve kullanma akışını anlatır. Token'ın kullanım amacı, izinleri, hedef kaynağı ve sunucu bilgileri modele açık bağlamdır; token'ın kendisi şifreli kayıtta kalır.

## Kurulum ve ilk giriş

Güncel API'nin `0021` migration'ını içermesi gerekir; dağıtımda API başlamadan önce migration adımı tamamlanmalıdır. Aşağıdaki komutlar kurulum tarifidir; bu belgenin eklenmesi cihazınıza veya çalışan sunucuya kurulum yapıldığı anlamına gelmez.

Repo kökünde:

```bash
npm ci
npm run build:crypto
npm run build -w packages/keywise-mcp
npm link -w packages/keywise-mcp
```

Son komut isteğe bağlıdır. Global `kw` yerine repo kökünden `node packages/keywise-mcp/dist/cli.js` çalıştırılabilir.

İlk girişi **kendi terminalinizde** yapın:

```bash
kw login --api https://keywise.example.com/api
kw whoami
kw projects
```

E-posta ve şifreyi etkileşimli isteme girin. Giriş şifresini agent'a vermeyin; sohbet mesajına, MCP argümanına veya agent'ın çalıştırdığı komuta yazmayın. Hesabın tek şifreli kasa modeline (`zkn-v2`) geçmiş olması gerekir; eski hesapta önce web'den geçiş tamamlanır. Oturum yerel cihazda tutulur; geçerli olduğu sürece her ekleme için web'e giriş gerekmez. `kw logout` yerel oturumu kaldırır.

MCP istemcinizin yapılandırmasında (Claude Code için `.mcp.json`) komut olarak `node packages/keywise-mcp/dist/cli.js mcp` tanımlayın. Başka bir projede `dist/cli.js` için mutlak dosya yolu verin. İstemciyi yeniden bağladıktan sonra `keywise_status` ile hesap ve proje erişimini kontrol edin. Giriş başarılı olmadan MCP araçları kullanılamaz.

Claude Code'da repo kaydı kullanılabilir. Başka stdio MCP istemcilerinde aynı `command` ve `args` değerlerini istemcinin sunucu ayarlarına ekleyin:

```json
{
  "command": "node",
  "args": ["C:/Projects/Keywise/packages/keywise-mcp/dist/cli.js", "mcp"]
}
```

Codex CLI için, örnek yolu kendi checkout yolunuzla değiştirerek:

```bash
codex mcp add keywise -- node "C:/Projects/Keywise/packages/keywise-mcp/dist/cli.js" mcp
```

İstemciye bağlantı kurmak giriş şifresini agent ile paylaşmayı gerektirmez. Bu komutlar kurulum talimatıdır; bu belge istemci ayarlarını değiştirmez.

## Eski API ile çalışma

Yeni özellikleri kullanmadan önce istemci oturumlu `GET /me/capabilities` sorgusuyla `secretContext`, `secretContextFilters` ve `secretIdSearch` desteğini kontrol eder. Yalnız `404` yanıtı eski API anlamına gelir. Oturum, bağlantı veya diğer sunucu hatalarında işlem durur; hata eski sürüm gibi kabul edilmez.

Eski API'de bağlamsız kayıt ekleme kullanılabilir. Açıkça açıklama/izin/envanter verdiğinizde veya desteklenmeyen filtre istediğinizde istemci API'yi yükseltmenizi ister. Metadata'nız silinerek kaydetmez ve filtrenizi kaldırarak daha geniş sonuç döndürmez. Açık bağlam girmediğiniz kaydın otomatik host bilgisi eski API'ye gönderilmeyebilir; bu, web'de SSH, CLI/MCP'de SSH ve veritabanı kayıtları için geçerlidir. Eski API kesin UUID aramasını desteklemiyorsa istemci erişilebilir kayıt metadata'sında kimliği tam eşitlikle bulur; bunun için gizli değerleri açmaz.

## Şirket hesabında ortam izni

Bir proje ortamının tamamını `.env` dosyasına yazmak veya bir komuta vermek için okuma ve dışa aktarma izni gerekir. `keywise_run_with_key`, seçilen tek kaydın okuma iznini kullanır. Bunlar Keywise proje izinleridir. Token’ın sağlayıcı tarafındaki kapsamı sağlayıcıdan yönetilir. [Şirket izinleri](company-quickstart.md)

## Aynı sağlayıcının token'larını ayırt etme

Her token'a kullanımını anlatan ayrı bir anahtar adı verin:

| Anahtar | Açıklama | İzin | Kaynak |
|---|---|---|---|
| `CF_EXAMPLE_DNS_READ` | DNS denetimi | `Zone:DNS:Read` | `example.com` |
| `CF_EXAMPLE_DNS_EDIT` | Deploy sırasında DNS güncelleme | `Zone:DNS:Edit` | `example.com` |
| `CF_WORKERS_DEPLOY` | Worker yayınlama | `Workers:Edit` | `Workers hesabı` |

İzinler seçim için nottur; gerçek token yetkisini Cloudflare tarafında tanımlayın. Aynı anahtar adı farklı projelerde/ortamlarda bulunabilir; kullanırken proje ve ortamı belirtin. Birden fazla kayıt eşleşirse listeden dönen kesin kayıt kimliğiyle devam edin.

Token'ı sağlayıcıdan kopyaladıktan sonra agent'a şu talimat verilebilir:

> Panomda yeni Cloudflare token'ı var. Pano içeriğini okuyan başka bir araç kullanmadan `keywise_add_key_from_clipboard` ile `CF_EXAMPLE_DNS_READ` olarak `infra` projesinin `prod` ortamına kaydet. Sağlayıcı Cloudflare. Açıklama “example.com DNS denetimi”, izin `Zone:DNS:Read`, kaynak `example.com` olsun. Değeri sohbete veya komut argümanına koyma.

Araç çağrısının açık kısmı aşağıdaki gibidir. Token için `value` veya `token` argümanı yoktur:

```json
{
  "key_name": "CF_EXAMPLE_DNS_READ",
  "project": "infra",
  "env": "prod",
  "provider": "cloudflare",
  "context": {
    "description": "example.com DNS denetimi",
    "permissions": ["Zone:DNS:Read"],
    "resource": "example.com"
  }
}
```

Keywise pano değerini kendi sürecinde okur ve şifreler. MCP yanıtı kayıt bilgisi verir. Kullanıcı isterse aynı eklemeyi kendi terminalinden yapabilir:

```bash
kw add CF_EXAMPLE_DNS_READ=@clipboard -p infra -e prod --provider cloudflare
```

Bağlam bir JSON dosyasında hazırlanmışsa aynı eklemeye `--context ./token-context.json` eklenebilir. `add-fields` ve `add-file` da bu seçeneği destekler.

Web'de Ctrl+K ile yapıştırılan değer, kısa veya tanınmayan bir parola olsa da ekleme moduna geçer. Enter yalnız ana değer kutusundayken kaydeder; kullanım amacı bölümünü klavyeyle açmak veya metin düzenlerken IME onayı vermek kayıt başlatmaz. Birden çok form açıkken alan etiketleri ilgili formdaki girişe bağlı kalır.

## Mevcut kayda açıklama ve envanter ekleme

`keywise_update_context` yalnız bağlamı günceller; gizli değer okunmaz ve değiştirilmez. `context`, önceki nesnenin tamamının yerini alır. Korumak istediğiniz alanları da gönderin; `{}` tüm bağlamı temizler.

CLI için `server-context.json` adlı bir dosya oluşturun:

```json
{
  "description": "Üretim uygulamaları; bakım penceresi pazar sabahı.",
  "serverName": "A sunucusu",
  "host": "203.0.113.10",
  "permissions": ["ssh:deploy"],
  "resource": "Üretim sunucusu",
  "hostedProjects": [
    {
      "name": "Mağaza",
      "path": "/srv/store",
      "url": "https://store.example.com"
    },
    {
      "name": "API",
      "path": "/srv/api",
      "url": "https://api.example.com"
    }
  ]
}
```

```bash
kw context PROD_SSH -p infra -e prod --file ./server-context.json
kw describe PROD_SSH -p infra -e prod
```

Bu dosya yalnız metadata içermelidir. Parola, özel anahtar, token ve kimlik bilgisi içeren URL koymayın. `context` şifrelenmeden saklanır, aramada ve modele gösterilir.

`~/.claude/secrets` gibi sunucuları tuttuğunuz yerel klasör otomatik yüklenmez. Agent'a yalnız gizli olmayan sunucu adı, host, proje adı/dizini ve runbook işaretçisini verin; credential içeren dosyaları genel okuma araçlarıyla modele göndermek gizliliği bozar. Ham notların modele açılmadan içe aktarılması ayrı bir akıştır. Envanteri ayrıca doğrulayın. Proje sayısı bu listeyi yansıtır; canlı sunucuda keşfedilmiş proje sayısı değildir.

## Arama ve sunucu bulma

Örnek talimatlar:

> Keywise'ta Cloudflare kayıtlarını, `prod` ortamını ve `Zone:DNS:Read` iznini filtrele. Açıklama ve kaynağı göster; token değerini alma. Birden fazla eşleşme varsa kimlikleriyle listele.

> `keywise_list_servers` ile `203.0.113.10` host'unu ara. Sunucu adını, bağlı Keywise projesini ve kayıtlı sunucu projelerini listele. Kimlik bilgilerini panoya veya dosyaya çıkarma.

`keywise_list_keys` içindeki `provider`, `type`, `host`, `permission` ve `resource` filtreleri kaydın açık bağlamını kullanır. SSH kaydının şifreli `host` alanını önceden doldurmuş olmak açık host filtresi için yeterli değildir; `context.host` da eklenmelidir.

CLI üzerinden:

```bash
kw search cloudflare -p infra -e prod
kw search --provider cloudflare --permission Zone:DNS:Read --resource example.com
kw search 203.0.113.10 -p infra
kw search --type ssh --host 203.0.113.10
```

## Token kullanma ve SSH

Agent'a doğru kaydı metadata üzerinden seçtirin; belirli bir token kullanımı için `keywise_run_with_key` seçin:

> `infra/prod` içindeki Cloudflare token'larını izin ve kaynakla filtrele. DNS okuma kaydının kesin kimliğini kullanarak `keywise_run_with_key` ile mevcut DNS denetim komutuma `CLOUDFLARE_API_TOKEN` olarak ver. Değeri sohbete, panoya veya dosyaya çıkarma; yalnız çıkış durumunu bildir.

Örnek araç argümanları (kayıt kimliğini arama sonucundan alın; komutu kendi mevcut komutunuzla değiştirin):

```json
{
  "query": "<listeden-donen-kesin-kayit-kimligi>",
  "project": "infra",
  "env": "prod",
  "command": "npm",
  "args": ["run", "check:dns"],
  "env_name": "CLOUDFLARE_API_TOKEN"
}
```

Bu araç yalnız seçilen kaydı çözer; projenin diğer Keywise anahtarlarını açmaz. `env_name` verilmezse kaydın anahtar adı kullanılır; ad geçerli env değişkeni biçiminde olmalıdır. Çok alanlı kayıtta tek alanı `field` ile seçin; dosya kaydı bu araçla kullanılamaz. Mevcut süreç ortamı devralınır; bu işlem çevredeki tüm değişkenleri temizleyen bir sandbox değildir.

Bir uygulamanın bütün ortamı gerektiğinde `keywise_run` seçilen proje/ortamın tüm anahtarlarını alt sürece verir. Bu iki araç ve SSH aracı `stdout/stderr` döndürmez. Çıkış kodu ve kullanım metadata'sı döner; komutun ayrıntılı çıktısını kullanıcı kendi terminalinde inceler.

> A sunucusunun kesin kayıt kimliğini kullanarak `keywise_ssh_run` ile `docker ps` çalıştır. Yalnız tamamlanma durumunu bildir.

Otomatik SSH için kayıtta özel anahtar bulunmalıdır. `keywise_add_structured_key_from_clipboard`, `type: "ssh"`, açık `fields` içinde host/user/port ve `secret_field: "privateKey"` ile anahtarı panodan alabilir. Parola veya özel anahtarı `fields` içine yazmayın. Yalnız parola varsa kendi terminalinizde `kw ssh PROD_SSH` kullanın.

Host key doğrulaması korunur. Sunucuya ilk bağlantıyı ve `known_hosts` doğrulamasını kendi terminalinizde yapın; kontrolü kapatan SSH seçenekleri kullanmayın.

`login` kayıtlarını açıklayan araçlar URL'nin yalnız HTTP(S) origin'ini, örneğin `https://example.com:8443`, gösterir. URL'deki kullanıcı bilgisi, yol, sorgu ve fragment modele gönderilmez. Tam URL şifreli kayıtta, kullanıcının özel kullanımı için korunur; HTTP(S) dışı veya geçersiz URL açık bağlantı alanına eklenmez.

Hesap verilerini `/me/export` ile dışa aktarırken ilgili proje/ortam için hem okuma hem dışa aktarma yetkisi gerekir. Yalnız proje üyesi olmak yeterli değildir; verinin şifreli döndürülmesi bu yetki kontrolünü değiştirmez.

## Gizliliğin sınırı

Bu akış Keywise MCP yanıtına gizli değer taşımamayı amaçlar. “Agent her durumda göremez” güvencesi vermez: agent aynı kullanıcıyla kabuk, dosya veya pano okuyabiliyorsa bunlar ayrı erişim yollarıdır. `.env`/dosya dışa aktarımı başka araçlarla okunabilir; serbest bir komut env değerlerini diske veya ağa gönderebilir. Çıktıyı kapatmak bu erişimleri izole etmez.

Bu sürümde işletim sistemi sandbox'ı, ayrı kullanıcı kimliği veya ağ izin listesi kurulmaz. Daha güçlü izolasyon, bu yetkilerin ayrıca sınırlandırılmasını gerektirir. Mimari karar ve devam kapsamı: [ADR-011](../adr/011-agent-context-and-output-boundary.md).
