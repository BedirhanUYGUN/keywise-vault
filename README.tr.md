<div align="center">

<img src="docs/images/logo.png" alt="Keywise logosu" width="88">

# Keywise

**API anahtarları, token'lar ve sunucu bilgileri için kendi sunucunda çalışan, uçtan uca şifreli kasa.**<br>
Web uygulaması, CLI ve yapay zekâ agent'larının bir sırrı *görmeden kullanmasını* sağlayan MCP sunucusu.

[![CI](https://github.com/BedirhanUYGUN/keywise-vault/actions/workflows/ci.yml/badge.svg)](https://github.com/BedirhanUYGUN/keywise-vault/actions/workflows/ci.yml)
[![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-4f46e5.svg)](LICENSE)

[Canlı uygulama](https://app.keywise.bedirhanuygun.com/) · [Tanıtım sitesi](https://keywise.bedirhanuygun.com/) · [Güvenlik modeli](SECURITY.md) · [English](README.md)

</div>

![Keywise anahtar listesi](docs/images/keys.png)

> Ekran görüntülerindeki tüm veriler sahtedir.

## Neden

API anahtarları `.env` dosyalarına, sohbet mesajlarına ve notlara dağılıyor. Kod yazan agent'larla birlikte modelin bağlamına da girmeye başladı. Keywise hepsini tek yerde tutar ve iki kurala uyar:

1. **Sunucu hiçbir sırrı açık hâliyle görmez.** Kayıtlar gönderilmeden önce tarayıcıda veya CLI'da şifrelenir.
2. **Agent bir anahtarı okumadan kullanabilir.** MCP araçları değeri bir komuta, dosyaya veya panoya aktarır; modele yalnız sonucu döndürür.

## Neler yapar

- **Kayıtlar**: tek değerler, çok alanlı kayıtlar (SSH, veritabanı, giriş) ve `.pem`, `.json`, `.jks` gibi 512 KB'a kadar dosyalar
- **Düzen**: projeler, `local` / `dev` / `prod` ortamları, sağlayıcı tanıma, sürüm geçmişi, `.env` içe ve dışa aktarma
- **Ekipler**: şirketler, ekipler, e-postaya bağlı davetler, ortam bazında okuma / düzenleme / dışa aktarma izinleri, denetim kaydı ve Çöp Kutusu
- **CLI**: `kw run`, `kw env pull`, `kw ssh`, `kw dsn`
- **MCP sunucusu**: Claude Code, Codex ve diğer stdio MCP istemcileriyle çalışır

| <kbd>Ctrl</kbd>+<kbd>K</kbd> ile ara veya yapıştır | Ekipler, ortam izinleri ve bekleyen anahtar paylaşımları |
| --- | --- |
| ![Komut paleti](docs/images/command-palette.png) | ![Ekip erişimi](docs/images/teams.png) |
| **Projeler** | **Kasa kilidi, kurtarma anahtarı ve pano süresi** |
| ![Projeler](docs/images/projects.png) | ![Güvenlik ayarları](docs/images/security-settings.png) |

<p align="center">
  <img src="docs/images/mobile-keys.png" alt="Mobilde anahtar listesi" width="260">
  &nbsp;&nbsp;
  <img src="docs/images/mobile-security.png" alt="Mobilde güvenlik ayarları" width="260">
</p>

## Şifreleme nasıl çalışır

Tek paroladan iki bağımsız anahtar üretilir. Biri kim olduğunu kanıtlar, diğeri kasanı açar. Cihazından yalnız ilki çıkar.

```mermaid
flowchart TB
  subgraph device["Senin cihazın (tarayıcı veya CLI)"]
    direction TB
    PW["Parola + e-posta"] -->|"PBKDF2-SHA-256, 600.000 tur"| MK["Ana anahtar"]
    MK -->|"HKDF: giriş"| AK["authKey"]
    MK -->|"HKDF: kasa"| VK["vaultKey"]
    VK -->|"AES-256-GCM"| PRIV["Özel anahtar (ECDH P-256)"]
    REC["Kurtarma anahtarı, 160 bit rastgele"] -->|"HKDF + AES-256-GCM"| PRIV
    PRIV -->|"ECDH + AES-256-GCM"| PK["Proje anahtarı"]
    PK -->|"AES-256-GCM, her seferinde yeni nonce"| SEC["Gizli değer"]
  end
  subgraph server["Sunucu"]
    direction TB
    H["authKey'in Argon2 özeti"]
    C["Şifreli özel anahtar, proje anahtarları ve değerler"]
  end
  AK ==>|"girişte gönderilir"| H
  PRIV -.->|"yalnız şifreli hâli"| C
  PK -.->|"yalnız şifreli hâli"| C
  SEC -.->|"yalnız şifreli hâli"| C
```

| Adım | Algoritma | Amacı |
| --- | --- | --- |
| Parola güçlendirme | PBKDF2-SHA-256, 600.000 tur | Parola tahminini pahalı hâle getirir |
| Anahtar ayırma | Ayrı etiketlerle HKDF-SHA-256 | `authKey` bilgisinden `vaultKey` üretilemez |
| Gizli değerler | AES-256-GCM, rastgele 96 bit nonce | Gizlilik ve değişiklik tespiti |
| Paylaşım | ECDH P-256 + AES-256-GCM | Proje anahtarı her üye için kendi açık anahtarıyla sarılır |
| Giriş doğrulama | `authKey` üzerinde Argon2 | Veritabanı sızarsa giriş bilgisi açığa çıkmaz |
| Oturumlar | HttpOnly çerez, özeti saklanan ve her kullanımda yenilenen refresh token | JavaScript token'ı okuyamaz; eski token tekrar kullanılırsa o oturumun tamamı kapanır |
| Kurtarma | 160 bit rastgele anahtar, bir kez gösterilir | Kasayı kaybetmeden parola sıfırlama |

Veritabanında bir sır için duran kayıt şöyledir:

```json
{
  "key_name": "STRIPE_SECRET_KEY",
  "encryption_mode": "client",
  "encrypted_payload": {
    "scheme": "zkn-v1",
    "algorithm": "AES-256-GCM",
    "nonce": "Qbjqwl8Hs9DEEXPc",
    "ciphertext": "QAnBSwXrpX0mv1G7gMU8HgWV8TB1E6q2tPZrNLhXi835vj7bIw"
  }
}
```

**Sınırları bil.** Ad, sağlayıcı, açıklama, izin ve sunucu adresi aranabilir olduğu için *şifrelenmez*. Keywise bağımsız bir güvenlik denetiminden geçmedi. Kötü niyetli bir sunucunun neler yapabileceği dahil tehdit modelinin tamamı [SECURITY.md](SECURITY.md) dosyasında (İngilizce).

## Agent anahtarı kullanır, okumaz

```mermaid
sequenceDiagram
  participant A as Yapay zekâ agent'ı
  participant M as Keywise MCP (senin bilgisayarın)
  participant S as Keywise sunucusu
  participant C as Komutun
  A->>M: "npm run deploy" komutunu CF_DNS_READ ile çalıştır
  M->>S: kaydı iste
  S-->>M: şifreli metin
  M->>M: yerelde çöz
  M->>C: anahtarı ortam değişkeni olarak verip başlat
  C-->>M: çıkış kodu (çıktı atılır)
  M-->>A: çıkış kodu 0, aktarılan: CF_DNS_READ
```

Hiçbir MCP aracı değer döndürmez ve bunu testler denetler. Ancak bu bir sandbox değildir: aynı kullanıcıyla genel kabuk erişimi olan bir agent sırlara başka yollardan ulaşabilir. Ayrıntı: [ADR-011](docs/adr/011-agent-context-and-output-boundary.md).

```bash
kw login --api http://localhost:8080/api
kw run -p storefront -e dev -- npm run dev      # ortamı bir komuta aktar
kw env pull -p storefront -e dev -o .env        # .env dosyası yaz
kw ssh PROD_SSH -p infrastructure -e prod       # kayıtlı SSH bilgisiyle bağlan
```

## Yerelde çalıştırma

Docker gerekir.

```bash
git clone https://github.com/BedirhanUYGUN/keywise-vault.git
cd keywise-vault
cp .env.docker.example .env
```

`.env` içindeki üç değeri doldur:

```bash
python -c "import secrets; print(secrets.token_hex(24))"                                    # POSTGRES_PASSWORD
python -c "import secrets; print(secrets.token_urlsafe(64))"                                # JWT_SECRET_KEY
python -c "import base64, os; print(base64.urlsafe_b64encode(os.urandom(32)).decode())"     # SECRET_ENCRYPTION_KEY
```

```bash
docker compose up --build
```

<http://localhost:8080> adresini açıp kayıt ol. Doğrulama e-postası birlikte gelen test posta kutusuna düşer: <http://localhost:8025>.

Bu kurulum yerel kullanım içindir. İnternete açmak için önüne HTTPS koy, `APP_ENV=production` ve `COOKIE_SECURE=true` ayarla, gerçek bir e-posta sağlayıcısı tanımla.

## Mimari

```mermaid
flowchart LR
  W["Web uygulaması<br>React 19, TypeScript"] --> N["Nginx"]
  K["kw CLI ve MCP sunucusu<br>Node.js"] --> N
  N --> R["FastAPI uçları"]
  R --> SV["Servisler"]
  SV --> P["Yetki politikası"]
  SV --> RP["Repository katmanı"]
  RP --> DB[("PostgreSQL 17")]
  CR["@keywise/crypto<br>WebCrypto"] -.-> W
  CR -.-> K
```

Web ve CLI aynı şifreleme paketini kullanır, yani incelenecek tek bir uygulama vardır. Yetki kuralları uçlara dağılmaz, tek bir politika sınıfında durur.

| Dizin | İçerik |
| --- | --- |
| `apps/web` | React 19, Vite, Tailwind |
| `apps/api_py` | FastAPI, SQLAlchemy, Alembic |
| `apps/landing` | Statik tanıtım sitesi |
| `packages/crypto` | Ortak şifreleme ve kayıt şemaları |
| `packages/keywise-mcp` | `kw` CLI ve MCP sunucusu |
| `docs` | Kılavuzlar ve mimari kararlar |

## Geliştirme

Node.js 22.12+, Python 3.11 ve PostgreSQL 17. Kurulum: [API](apps/api_py/README.md) · [web](apps/web/README.md) · [CLI ve MCP](packages/keywise-mcp/README.md) · [tüm belgeler](docs/README.md)

```bash
npm ci && npm run build:crypto
npm run typecheck && npm test -w apps/web
npm test -w packages/keywise-mcp
cd apps/api_py && python -m pytest
```

CI'da 950'den fazla otomatik testle birlikte bağımlılık denetimi, sır taraması ve imaj derlemesi çalışır.

## Güvenlik

Bulduğun açıkları lütfen [SECURITY.md](SECURITY.md) dosyasında anlatıldığı gibi özel olarak bildir.

## Lisans

[MIT](LICENSE) © 2026 Bedirhan Uygun
