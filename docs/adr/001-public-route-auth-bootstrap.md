# ADR-001: Public Route'lari Bloklamayan Auth Bootstrap

## Durum
Kabul edildi

## Tarih
2026-05-24

## Baglam
Web uygulamasi acilisinda `AuthProvider`, login ve kayit gibi public route'lari
bile oturum kontrolu bitene kadar full-screen spinner arkasinda bekletiyordu.
Cookie tabanli web oturumunda JS token okuyamadigi icin uygulama once `/me`,
401 durumunda da `/auth/refresh` deniyordu. Backend gec cevap verdiginde login
sayfasi da 10-15 saniye gec gorunebiliyordu.

## Karar
Auth acilis kontrolu `POST /auth/bootstrap` endpoint'i ile tek istege indirildi.
`AuthProvider` artik public route render'ini engellemez; `initializing` bilgisini
context uzerinden paylasir. Sadece protected route guard'lari oturum kontrolu
suruyorsa spinner gosterir. Login sayfasi hemen acilir; mevcut oturum arkada
dogrulanirsa ana sayfaya yonlendirilir.

## Alternatifler

### Mevcut `/me` + `/auth/refresh` zincirini korumak
- **Aciklama**: Frontend baslangicta once `/me`, sonra gerekirse `/auth/refresh` cagirmaya devam eder.
- **Avantajlar**: Backend degisikligi gerektirmez.
- **Dezavantajlar**: Public route'lar bloklanir ve anonymous kullanici icin gereksiz iki istek olusur.
- **Neden secilmedi**: Kullanici deneyimindeki ana gecikme bu zincirden kaynaklaniyordu.

### Sadece frontend'de public route'lari serbest birakmak
- **Aciklama**: Login hemen render edilir, ancak auth kontrolu eski endpoint zinciriyle surer.
- **Avantajlar**: Daha kucuk degisikliktir.
- **Dezavantajlar**: Startup istek sayisi ve refresh yarismasi riski devam eder.
- **Neden secilmedi**: Planlanan tam cozum tek bootstrap endpoint'i ile daha net ve daha hizli bir akistir.

## Sonuclar
- Login, register ve reset password ekranlari oturum kontrolu beklemeden render edilir.
- Protected route'lar auth sonucu netlesmeden icerik gostermez.
- Anonymous kullanici icin bootstrap 401 dondurmez; stale cookie'leri temizleyip anonymous cevap verir.
- Refresh token yenileme bootstrap icinde tek yerde yapilir; frontend StrictMode icin single-flight kullanir.

## Ilgili Dosyalar
- `apps/api_py/app/api/routes/auth.py` — bootstrap endpoint'i ve cookie davranisi
- `apps/web/src/core/api/client.ts` — `bootstrapSession` single-flight istemci cagrisi
- `apps/web/src/core/auth/AuthContext.tsx` — public route'lari bloklamayan auth state
- `apps/web/src/core/auth/RouteGuards.tsx` — protected route initialization spinner'i
