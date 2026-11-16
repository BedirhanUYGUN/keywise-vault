# Keywise

Keywise, bireyler ve ekipler için API anahtarlarını, token'ları, ortam değişkenlerini, bağlantı bilgilerini ve kimlik dosyalarını uçtan uca şifreli saklayan bir web uygulamasıdır. [Canlı uygulama](https://app.keywise.bedirhanuygun.com/) · [Tanıtım sitesi](https://keywise.bedirhanuygun.com/)

- **Bireysel hesap** ile kayıtları proje ve ortamlarına göre düzenleyebilir, arayabilir, kopyalayabilir ve dışa aktarabilirsiniz.
- **Şirket hesabı** ile e-posta adresine bağlı davet gönderebilir ve projelere ekip ya da kişi bazında erişim verebilirsiniz. Ortam izinleri okuma, düzenleme ve dışa aktarmayı belirler. Proje bilgilerini düzenleme ve projeyi Çöp Kutusu’na taşıma ayrı izinlerdir. Şirket yöneticileri bekleyen kasa anahtarlarını paylaşır, Çöp Kutusu’ndan geri yükler veya kalıcı siler. [Şirket kullanımı](docs/guides/company-quickstart.md)
- **CLI ve MCP** ile kayıtları hedef dosyaya, panoya veya komutun ortamına aktarabilirsiniz. MCP yanıtı açık bağlam ile işlem durumunu taşır. [CLI ve MCP kılavuzu](packages/keywise-mcp/README.md)

## Kayıtlar ve şifreleme

- **Tek değerli kayıtlar** API anahtarı, token, parola veya ortam değişkeni saklar.
- **Çok alanlı kayıtlar** SSH, veritabanı ve giriş bilgilerini saklar. Bağlantı için gerekli açık alanlar kayıt türüne göre değişir. Giriş URL’sinin açık kısmı HTTP(S) origin’idir. Tam adres şifreli içerikte tutulur.
- **Dosya kayıtları** `.json`, `.pem`, `.jks` ve `.env` gibi dosyaları en fazla 512 KB boyutta saklar. Kullanım sırasında içeriği hedef dosyaya yazabilirsiniz.
- **Açık bağlam** ad, sağlayıcı, açıklama, izin ve sunucu envanteri gibi aranabilir bilgiler için kullanılır. Kimlik bilgilerini şifreli alanlara girin. `source_ref` ile bir işletim kılavuzunun ilgili bölümüne bağlantı verebilirsiniz.

Yeni hesaplarda giriş parolasından türetilen `kw2.` anahtarı sunucuya gider. Kasa anahtarı istemcide türetilir ve kayıtlar istemcide şifrelenir. Web oturumları HttpOnly çerezlerle, refresh token’lar veritabanında hash’li olarak tutulur. Parola sıfırlarken mevcut kasa kimliğini korumak için kurtarma anahtarı gerekir. Yönetim uçları ve erişim modeli API kılavuzunda yer alır. [Kasa ve kurtarma](docs/adr/009-single-password-vault-and-recovery-key.md) · [API kılavuzu](docs/guides/api-quickstart.md)

## Docker ile yerel kurulum

`.env.docker.example` dosyasını repo kökünde `.env` olarak kopyalayın. `POSTGRES_PASSWORD` alanını doldurun ve `JWT_SECRET_KEY` ile `SECRET_ENCRYPTION_KEY` için ayrı değerler üretin.

```bash
python -c "import secrets; print(secrets.token_urlsafe(32))"
python -c "import secrets; print(secrets.token_urlsafe(64))"
python -c "import base64, os; print(base64.urlsafe_b64encode(os.urandom(32)).decode())"
docker compose up --build
```

İlk iki komut sırasıyla PostgreSQL parolası ve JWT anahtarı için, üçüncüsü şifreleme anahtarı içindir. Compose, PostgreSQL 17 hazır olduğunda Alembic geçişlerini çalıştırır. Web varsayılan olarak `http://localhost:8080` adresinde açılır. Hazırlık durumunu `http://localhost:8080/api/health/ready` üzerinden kontrol edebilirsiniz. Nginx, `/api` isteklerini API servisine iletir.

Örnek hesapları **Kayıt ol** akışından oluşturun. Yerelde e-posta doğrulamasını ve ekip davetini denemek için bir test posta kutusuyla API’yi doğrudan çalıştırabilirsiniz. [Yerel API ve posta kurulumu](apps/api_py/README.md)

## Yerel geliştirme

Geliştirme için Node.js 22.12 veya daha yeni bir 22.x sürümü, Python 3.11 ve PostgreSQL kullanın. Yalnız veritabanını başlatmak için repo kökünde `docker compose up -d db` çalıştırabilirsiniz.

- Repo kökünde `npm ci` çalıştırın. API ortamını ve veritabanı geçişlerini kurup API’yi başlatın. [API kurulumu](apps/api_py/README.md)
- Ayrı bir terminalde repo kökünden `npm run dev:web` çalıştırın. Web varsayılan olarak `http://127.0.0.1:5173` adresinde, API `http://127.0.0.1:4000` adresinde çalışır. `VITE_API_BASE_URL=/api` ayarıyla Vite üzerinden aynı origin’i kullanabilirsiniz. [Web geliştirme](apps/web/README.md)
- CLI/MCP için `npm run build:crypto` ve `npm run build -w packages/keywise-mcp` çalıştırın. `npm link -w packages/keywise-mcp` ile `kw` komutunu isteğe bağlı olarak terminale ekleyebilirsiniz. [İstemci kurulumu](docs/guides/agent-quickstart.md)

```bash
npm run lint -w apps/web
npm run typecheck
npm test -w apps/web
npm run build:web
npm run typecheck -w packages/keywise-mcp
npm test -w packages/keywise-mcp
```

API testleri `apps/api_py` dizininde `python -m pytest` ile çalışır. Yayın sırasında hangi kontrollerin tamamlanması gerektiği yayın kılavuzunda yer alır. [Yayın kontrol listesi](docs/runbooks/release-checklist.md)

## Depo yapısı

| Dizin | İçerik |
| --- | --- |
| `apps/api_py` | FastAPI, SQLAlchemy ve Alembic |
| `apps/web` | React 19, Vite 7 ve TypeScript |
| `apps/landing` | Cloudflare Pages’te yayınlanan statik tanıtım sitesi |
| `packages/crypto` | Paylaşılan kasa şifrelemesi ve kayıt şemaları |
| `packages/keywise-mcp` | `kw` CLI ve stdio MCP sunucusu |
| `deploy/vps` | Docker Compose ile VPS kurulumu, yayın, güvenlik ve yedek |
| `docs` | Kullanım kılavuzları, mimari kararlar ve işletim belgeleri |

[Dokümantasyon dizini](docs/README.md) · [VPS işletim kılavuzu](docs/runbooks/self-host-vps.md) · [MIT lisansı](LICENSE)
