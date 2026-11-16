# ADR-023 — Şirket projelerinde proje işlemi izinleri

**Durum**: Kabul edildi

**Tarih**: 2026-11-16

## Karar

Şirket yöneticisi üyeye proje adını, açıklamasını ve etiketlerini düzenleme (`canEditProject`) ve projeyi Çöp Kutusu’na taşıma (`canTrashProject`) izinlerini ayrı ayrı verebilir. Şirket yöneticisi kendi şirketindeki tüm projelerde her iki işlemi yapabilir. Geri yükleme ve kalıcı silme yöneticiye aittir.

Doğrudan atamada izinler `project_members` üzerinde, ekip atamasında `team_project_permissions` üzerinde tutulur. Kullanıcı, doğrudan atamasının ve üyesi olduğu ekiplerin verdiği her izni kullanabilir. Ekip atamasında yalnız proje işlemi alan üye proje bilgilerini görebilir. Kayıt okuma, yazma, dışa aktarma ve kasa anahtarı paylaşımı ortam yetkileriyle denetlenir. Proje işlemi izni üyelik listesini veya proje atamalarını yönetme hakkı vermez.

Yönetici ekip izinlerini `PUT /teams/{team_id}/projects/{project_id}` isteğinin `projectPermissions` alanıyla, doğrudan üye izinlerini `PUT /projects/manage/{project_id}/members/{user_id}/project-permissions` isteğiyle günceller. `GET /projects` etkin proje izinlerini döndürür. Ekip isteğinde `projectPermissions` gönderilmezse kayıtlı proje işlemi izinleri korunur.

## Geçiş

`20261116_0027` geçişi, aynı şirketteki doğrudan `admin` ve `member` proje atamalarının önceki iki yetkisini korur. Yeni üye atamalarında iki izin de kapalıdır. Projeyi oluşturan şirket üyesine iki izin başlangıçta verilir.
