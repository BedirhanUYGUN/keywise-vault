# ADR-008: Bireysel / Company Hesap Ayrimi

`accountType` güncel oturumda `GET /me` ve `POST /auth/bootstrap` ile okunur. Şirket yönetim ekranları ayrıca `companyRole` kontrolü yapar. [Şirket rolleri](020-company-roles-and-trash.md)

## Durum

Kabul edildi - 2026-06-07 (Faz 1 uygulandi)

## Baglam

Kayit ekraninda `purpose` secimi (Personel / Organizasyon) zaten vardi, fakat
bu secim kalici degildi: yalnizca ilk kurulumda ne yaratilacagini
(workspace mi, organizasyon + davet mi) belirliyor, sonrasinda hicbir yere
yazilmiyordu. Uygulama icinde tek ayrim global `role` (admin/member/viewer)
idi ve menuyu bu belirliyordu.

Sonuc: bireysel (tek kisilik) kullanan birine de "Ekip & Erisim" sayfasi,
rol rozetleri ("MEMBER", "Duzenleme aktif"), davet kodlari, ortam erisim
kisitlamalari gibi yalnizca ekip baglaminda anlamli ogeler gosteriliyordu.
Bedirhan'in geri bildirimi: bireysel kullanici company yuku gormemeli.

Ek olarak "organizasyon" gercek bir varlik degildi; perde arkasinda her
organizasyon yalnizca bir projeydi (davetler proje daveti, uyelik proje
uyeligi). Yani Bireysel/Company ayrimini tasiyacak kalici bir alan yoktu.

## Karar

Kayit amacini kalici bir hesap tipine cevir ve uygulamayi bu tipe gore
sekillendir. Uc fazli yaklasim:

**Faz 1 (bu ADR'de uygulandi):**

1. `users` tablosuna `account_type` kolonu: enum `personal` | `company`,
   NOT NULL, server_default `'personal'`. Migration mevcut tum kullanicilari
   bireysel sayar (2026-06 karari).
2. Kayit amaci kalici yazilir: `purpose=personal` -> `personal`;
   `organization` (create veya join) -> `company`. Admin'in Kullanicilar
   sayfasindan actigi hesaplar `company` sayilir.
3. Hesap profili `accountType` döndürür.
4. Web: bireysel hesapta "Ekip & Erisim", "Kullanicilar", "Denetim Kaydi"
   nav + route seviyesinde gizli (`navItems.visibleNavItemsFor` +
   `RequireCompanyAccount` guard); rol rozetleri gizli, footer'da "Bireysel"
   yazar. Yeni "Gecmisim" sayfasi (`/activity`) her hesapta gorunur ve
   kullanicinin kendi islem gecmisini `/me/activity` uzerinden listeler.

**Faz 2 (planlandi, BACKLOG):** Bireysel UX cilasi — vault dilini
sadelestirme (anahtar paylasimi kavramini bireyselden gizleme),
"Company'ye yukselt" akisi.

**Faz 3 (planlandi, BACKLOG):** Company tarafini gercek organizasyon
modeline tasima (proje != organizasyon; org seviyesinde uyelik/denetim).

## Alternatifler

### Alternatif 1: Sadece role'e dayanmaya devam et
- **Aciklama**: Yeni kolon eklemeden mevcut admin/member/viewer ile idare et.
- **Neden secilmedi**: Rol, proje icindeki yetkiyi anlatir; hesabin bireysel
  mi kurumsal mi oldugunu anlatamaz. Bireysel bir kullanici da kendi
  projesinde admin'dir — bu iki kavram ortogonal.

### Alternatif 2: Tip bilgisini preferences JSONB icinde tut
- **Aciklama**: `users.preferences` icine `accountType` alani koy.
- **Neden secilmedi**: Kayit/yetki akisinda kritik bir ayrim; sorgulanabilir,
  NOT NULL ve indekslenebilir birinci sinif kolon olmali, kullanici tercihi
  degil.

## Sonuclar

- Bireysel kullanici sade bir arayuz gorur; company ogeleri tamamen gizli.
- Ayrim hem nav (gorunum) hem route guard (erisim) seviyesinde uygulanir;
  bireysel kullanici company sayfasina URL ile de giremez.
- `accountType` eski oturum payload'larinda bulunmayabilir; yoklugu bilincli
  olarak "personal" sayilir (geriye uyumlu, guvenli varsayilan).
- Trade-off: "organizasyon" hala proje ile eslesik; gercek org modeli Faz 3'e
  birakildi. Faz 1 yalnizca gorunum/erisim katmanini ayirir, veri modelini
  degil.

## Ilgili Dosyalar

- `apps/api_py/app/db/models/enums.py` — `AccountTypeEnum`
- `apps/api_py/app/db/models/user.py` — `account_type` kolonu
- `apps/api_py/alembic/versions/20260606_0013_user_account_type.py` — migration
- `apps/api_py/app/services/registration_service.py` — purpose -> account_type
- `apps/api_py/app/db/repositories/users_repo.py` — admin'in actigi hesap company
- `apps/api_py/app/api/deps.py` — `user_profile_response` accountType doner
- `apps/web/src/core/types.ts` — `AccountType`, `User.accountType`
- `apps/web/src/core/layout/navItems.ts` — `isCompanyAccount`, `visibleNavItemsFor`
- `apps/web/src/core/auth/RouteGuards.tsx` — `RequireCompanyAccount`
- `apps/web/src/features/activity/ActivityPage.tsx` — Gecmisim sayfasi
