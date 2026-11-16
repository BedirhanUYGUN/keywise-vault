# ADR-010: Organizasyon kiraci modeli ve tek yetki kaynagi

- **Durum**: Kabul edildi (2026-09-07)
- **Baglam**: SaaS hazirlik analizi (`docs/plans/2026-09-06-saas-hazirlik-analizi.html`)
- **Uygulama plani**: `docs/plans/2026-09-06-faz1-kiraci-ve-rol-modeli.html`

Organizasyon sınırı ve tek sahip modeli geçerlidir. Şirket rolleri ve ekip atamaları sonraki kararlarda eklendi. [Şirket rolleri](020-company-roles-and-trash.md) · [Ekip atamaları](021-team-project-environment-grants.md) · [Proje işlemleri](023-company-project-operation-permissions.md)

## Sorun

Ayni anda iki yetki sistemi calisiyordu:

1. `users.role` — kullaniciya ait **global** rol (admin / member / viewer)
2. `project_members.role` — projeye ait uyelik rolu

Global rol kiraci kavrami tanimadigi icin uc somut sonuc dogurdu:

- **Capraz kiraci sizintisi.** `GET /users` her kayitli kullaniciya veritabanindaki
  butun kullanicilari donduruyordu; `GET /audit` de benzer sekilde filtresizdi.
  Davranis `test_users.py` icinde "dogru" olarak sabitlenmisti.
- **Davetle katilan yazamiyordu.** Join akisi global rol `viewer` veriyordu; yazma
  uclari global rol istedigi icin proje rolunu `member` yapmak yetmiyordu ve
  global rolu degistirecek uc yalnizca global admin'e aciktı. Cikmaz sokak.
- **Faturalandirilacak varlik yoktu.** Kiraci kaydi olmadigi icin abonelik
  kurulamiyordu.

## Karar

**Iki kavram, tek yetki kaynagi:**

| Kavram | Ne cevaplar | Nerede |
|---|---|---|
| Organizasyon | Bu veri kimin? Faturayi kim oder? | `organizations` |
| Proje rolu | Bu kisi bu projede ne yapabilir? | `project_members.role` |

- Her kullanici ve her proje **tam olarak bir** organizasyona aittir.
- Bireysel hesap da bir organizasyondur (tek kisilik). Boylece bireysel ve
  kurumsal icin ayri kod yolu yazilmaz; yalnizca uye sayisi degisir.
- Organizasyonun **tek sahibi** vardir (`organizations.owner_user_id`). Sahiplik
  yalnizca org ayarlari, kullanici yonetimi, denetim kaydi ve proje acma/silme
  icin gecerlidir. Bir projenin **icinde** ne yapilabildigi proje rolunden gelir.
- `users.role` sutunu **kaldirildi**. `RoleEnum` proje uyelik rollerinde kalir.

## Bilincli olarak yapilmayanlar

Bunlarin her biri makul gorunur, her biri kapsamı ikiye katlar ve hicbiri bugun
gerekli degildir:

- Coklu organizasyon uyeligi. Bir kullanici bir org'dadir; danisman iki musteriye
  calisiyorsa iki hesap acar. Bu karar, her sorgudaki "hangi org baglamindayim"
  karmasasini bastan yok eder.
- Org icinde takim/grup; yetki projede verilir.
- Ozel rol / izin tanimlama. Uc sabit proje rolu yeterlidir.
- Birden cok org yoneticisi. Ikinci yonetici gerektiginde tek sutunla eklenir.
- Org'lar arasi proje tasima, org sahipligi devri arayuzu, SSO/SCIM.

## Sonuclar

- Rota katmanindaki global rol kapisi (`require_roles`, 20 cagri) kaldirildi;
  yetki karari zaten dogru calisan proje uyeligi katmanina birakildi.
- Global yoneticiye her projeyi acan **dort** kestirme kaldirildi. Bunlarin ikisi
  policy'de, ikisi repository katmanindaydi — yani policy'yi duzeltmek tek basina
  yetmiyordu. Ayrica `exports.py` icinde iki olu kontrol daha bulundu.
- `restore_secret_version` bir yazma islemi olmasina ragmen proje roluna bakmiyordu;
  global kapi kalkmadan once kontrol eklendi.
- Kullanici listesi ve denetim kaydi organizasyon kapsamina alindi.
- Oturum yanitina `organizationId`, `isOwner` ve her proje icin `role` eklendi;
  arayuz gating'i bunlara dayanir.

## Sozlesme testi

`apps/api_py/tests/test_tenant_isolation.py` iki bagimsiz kiraci kurar ve birinin
oturumuyla digerinin butun kaynaklarini dener. Yazildiginda **alti** sizinti
gosterdi; ikisi plan asamasinda ongorulmemis, repository katmanina kopyalanmis
kestirmelerdi. Bu dosya yesil kalmalidir; yeni bir liste ucu eklenirse oraya bir
vaka eklenmelidir.

## Migration

- `20260906_0018_organizations` — tablo + `users.organization_id` +
  `projects.organization_id` ve mevcut verinin dagitimi. Backfill belirsizlikte
  **tahmin etmez, durur**: bir kullanici birden cok organizasyonun projesinde
  uyeyse migration hata verip geri alinir, karar insana birakilir.
- `20260907_0019_drop_user_global_role` — `users.role` dusuruldu.

Her ikisi de bos veritabaninda ve production'a benzer veriyle ayri bir Postgres
uzerinde calistirilarak dogrulandi.

## Ilgili

- ADR-008 (bireysel/company hesap ayrimi): `account_type` bu ADR'de yerinde
  birakildi; hesabin ekip gorunumune gecisi `POST /me/account-type/company` ile
  yapilir ve davetle katilan kullanici otomatik olarak ekip gorunumune gecer.
- ADR-009 (tek sifre modeli): kasa anahtari paylasimi zero-knowledge oldugu icin
  otomatiklestirilemez; proje ozeti artik "anahtar bekliyor" durumunu tasir ve
  arayuz bunu hem uyeye hem yoneticiye anlatir.
