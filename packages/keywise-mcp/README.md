# @keywise/mcp — `kw` CLI + Keywise MCP sunucusu

Keywise'taki anahtarlari **degerlerini gostermeden** kullanir. Iki yuz:

- **CLI (`kw`)**: terminalden `.env` yaz, komut calistir, anahtar kopyala.
- **MCP (`kw mcp`)**: Claude Code'a baglanir; Claude "TBR dev anahtarlarini .env'e yaz" gibi
  isleri yapar ama **secret degerini asla gormez**.

## Sifir-gorunurluk kurali

MCP araclarinin hicbiri deger dondurmez. Degerler Keywise -> bu surec -> hedef (dosya / process
env / pano) akar. Modele donen tek sey: adlar, sayilar, yollar, durum. `get_value` benzeri bir arac
**yoktur ve eklenmemelidir**; `src/mcp.ts` basindaki not ve `test/mcp-tools.test.ts` bunu korur.

| Arac | Ne yapar | Modele ne doner |
|---|---|---|
| `keywise_status` | Hesap + projeler | e-posta, proje adlari |
| `keywise_list_keys` | Anahtar adlarini listeler/filtreler (arama alan adlarini da kapsar) | ad, proje/ortam, saglayici, tip |
| `keywise_write_env` | Ortamin tum anahtarlarini `.env`'e yazar | yazilan adlar, dosya yolu, .gitignore uyarisi |
| `keywise_run` | Komutu anahtarlar env'e enjekte edilmis calistirir | komut ciktisi (secret degil) |
| `keywise_copy_to_clipboard` | Tek anahtari (cok alanlida `field` ile tek alani) panoya kopyalar (30 sn) | ad, alan adi |
| `keywise_describe_key` | Baglanti bilgilerini verir (host/port/user…), gizli alanlarin yalnizca adini | tip, gizli olmayan alan degerleri, gizli alan adlari |
| `keywise_ssh_run` | SSH kaydiyla uzak sunucuda komut calistirir (ozel anahtar sart) | komutun ciktisi |
| `keywise_add_key_from_clipboard` | Panodaki degeri yeni anahtar olarak kaydeder | ad, saglayici |
| `keywise_add_structured_key_from_clipboard` | Cok alanli kayit acar; gizli alan panodan gelir | ad, tip, alan adlari |
| `keywise_add_file_secret` | Yerel dosyayi sir olarak kaydeder | ad, dosya adi, boyut |
| `keywise_write_secret_file` | Dosya sirrini diske yazar (600) | yol, dosya adi, boyut |

Not: `keywise_run` komutun **kendi** ciktisini dondurur; komut secret yazdiriyorsa o cikti modele
gider. Bu, komutun sorumlulugudur.

## Kurulum

```bash
npm install                          # repo kokunde (workspace)
npm run build -w packages/crypto
npm run build -w packages/keywise-mcp
npm link -w packages/keywise-mcp     # istege bagli: global `kw`
```

## Giris (bir kez)

```bash
kw login                 # e-posta + sifre terminalde sorulur; sifre SOHBETE YAZILMAZ
kw whoami
```

Sifreden web'dekiyle ayni turetme yapilir (ADR-009): sunucuya authKey gider, vault anahtari
private key'i acar; private key rastgele cihaz anahtariyla sarilip `%APPDATA%\keywise\session.json`'a
(macOS/Linux: `~/.config/keywise/`) yazilir, cihaz anahtari OS keychain'de durur. `kw logout` siler.
Hesabin vault'u zkn-v2'ye gecmis olmali (web'de bir kez giris yap).

## CLI

```bash
kw projects
kw ls -p tbr -e dev
kw get stripe                       # panoya kopyalar (30 sn sonra temizler)
kw get STRIPE_SECRET_KEY --stdout   # yalnizca pipe icin; terminal gecmisine dusebilir
kw describe PROD_SSH                # kayitta hangi alanlar var (deger yok)
kw get PROD_SSH -f host             # cok alanli kayitta tek alan
kw add STRIPE_SECRET_KEY=sk_live_… -p tbr -e dev
kw add OPENAI_API_KEY=@clipboard    # degeri panodan al
kw env pull -p tbr -e dev -o .env
kw run -p tbr -e dev -- npm run dev
```

### Cok alanli kayitlar (ssh / database / login)

```bash
kw describe PROD_SSH                # baglanti bilgileri (parola gosterilmez)
kw ssh PROD_SSH                     # etkilesimli oturum (senin terminalin icin)
kw ssh PROD_SSH -- docker ps        # uzak komut (ozel anahtar varsa otomatik)
kw dsn ANALYTICS_DB                 # baglanti dizesini panoya kopyalar
kw dsn ANALYTICS_DB -s mysql        # postgres|mysql|mariadb|mssql|mongodb
```

### Dosya sirlari (.json / .pem / .jks / .env)

```bash
kw add-file GCP_SERVICE_ACCOUNT --file ./sa.json     # yukle (en fazla 512 KB)
kw get GCP_SERVICE_ACCOUNT --out ./sa.json           # diske yaz (izin 600)
kw add-fields PROD_SSH -t ssh                        # alanlari terminalde sorar
kw add-file GCP_SA --file ./sa.json --source secrets/keywise.md#gcp
```

Her kaydetme komutunda `--source` (MCP'de `source_ref`) "bu anahtar nerede kullaniliyor"
isaretcisini tutar: `secrets/tbr-project.md#deploy` gibi. `kw describe` bunu geri gosterir;
runbook'un kendisi Keywise'a tasinmaz.

`kw ssh` ozel anahtari gecici bir dosyaya `600` izniyle yazip is bitince siler; yalnizca parola
varsa parolayi **panoya** verir (argv/env'e konmaz) ve ssh kendi istemiyle sorar.

**Keywise baglantiyi kurmaz, baglanti icin gerekeni verir.** Claude once `keywise_describe_key`
ile *nereye* baglanacagini ogrenir (host/port/user — bunlar gizli degil), sonra gizli kismi
gormeden kullanir: uzak komut icin `keywise_ssh_run`, ortam degiskeni icin `keywise_run`,
kullanicinin yapistirmasi icin `keywise_copy_to_clipboard`. Yalnizca parola olan kayitlarda
otomatik komut calistirilamaz (ssh parolayi argv'den almaz); ozel anahtar gerekir.

`kw env pull` cok alanli kayitlari `KEY_ALAN` seklinde acar: `PROD_SSH_HOST`, `PROD_SSH_USER`,
`PROD_SSH_PRIVATE_KEY` …

`-p/-e` verilmezse son kullanilan proje/ortam (config.json) kullanilir.

## Claude Code'a baglama

Repo kokundeki `.mcp.json` hazir:

```json
{ "mcpServers": { "keywise": { "command": "node", "args": ["packages/keywise-mcp/dist/cli.js", "mcp"] } } }
```

Baska projelerden de kullanmak icin `~/.claude.json` (user scope) altina ayni girdiyi mutlak yolla ekle.
Sonra Claude'a: *"TBR projesinin dev anahtarlarini bu klasordeki .env'e yaz"*.

## Guvenlik notlari

- Her reveal Keywise audit'ine duser (`/audit/copy`).
- `.env` yazilirken hedefin `.gitignore`'da olup olmadigi kontrol edilir; degilse uyarir.
- Eski (backend) formattaki kayitlar CLI'dan acilamaz; web'de Duzenle ile yeniden kaydedince gecer.
