# ADR-007: Service Layer + Policy Object + Repository Split

- **Tarih**: 2026-05-26
- **Durum**: Kabul edildi ve uygulandi (Faz 2.4-2.13 + Faz 3.1-3.2 + 3.7-3.8 tamam; Faz 3.3 kismi)
- **Karar veren**: Bedirhan (proje sahibi)
- **Iliskili belge**: `docs/planning/oop-refactor-execution-plan.md` (refactor tamamlandiktan sonra silindi; git gecmisinde mevcut)

## Baglam

`oop-refactor-execution-plan.md` belgesinde belirtilen olcumler 2026-05-26 itibariyle calisan kodda dogrulandi:

- `apps/api_py/app/db/repositories/domain_repo.py` — 1582 satir, 58 fonksiyon, 6 domain karisik (Project + Secret + Member + Invite + ServiceToken + Environment).
- `db.commit()` cagrilari 40 farkli yere dagilmis; mutasyon ve audit yazimi farkli transaction'lara dusebiliyor.
- `project_manage.py` icinde 6 farkli yerde `if user.role.value != "admin" and not can_manage_project(...)` pattern'i tekrarlaniyor.
- Secret/Project/Vault domain'leri icin servis katmani eksik; route'lar fat controller.
- `EmailVerificationToken` ve `PasswordResetToken` modelleri birebir 27 satirlik sablonu tekrarliyor.
- Email provider, export format gibi runtime davranis seciminde polymorphic abstraction yok.

## Karar

Asagidaki OOP / design pattern'ler kabul edilip kademeli olarak uygulandi:

### 1. Repository Pattern (split)
`domain_repo.py` su 6 dosyaya ayrildi (audit_repo, users_repo, vault_repo zaten ayriydi):

| Yeni dosya | Sorumluluk |
|---|---|
| `secret_repo.py` | Secret CRUD + reveal + version + export |
| `project_repo.py` | Project CRUD + tags + managed list |
| `membership_repo.py` | ProjectMember + EnvironmentAccess yetki helper'lari |
| `invite_repo.py` | ProjectInvite CRUD/rotate |
| `service_token_repo.py` | ServiceToken CRUD/validate |
| `domain_repo.py` | Cross-domain helper'lar (`_to_uuid`, `_normalize_env`, `resolve_*`, `LegacySecretMigrationRequired`, `GENERIC_SECRET_MASK`) — 65 satir |

### 2. Unit of Work (Transaction Boundary)
Tum repository'lerde `db.commit()` cagrisi yasak; commit/rollback service veya route sinirinda yapilir. Tek dokumentate edilmis istisna: `service_token_repo.validate_service_token_for_project` last-used metadata (caller her zaman HTTPException ile dondugu icin).

### 3. Service Layer (Use-Case Object)
| Service | Use-case'ler |
|---|---|
| `SecretService` | list_for_project, create, update, delete, reveal, list_versions, restore_version |
| `ProjectService` | list_visible, create, update, delete, add_member, remove_member, update_member_role, set_environment_access |
| `VaultService` | get_user_profile, upsert_user_profile, get_project_vault_key, upsert_project_vault_key, list_member_statuses |

Service'ler `db.commit()` cagirir; route HTTP adapter olur (yalniz dependency injection, schema validation, response mapping).

### 4. Exception Hierarchy
Service'ler `HTTPException` firlatmaz; `app.core.errors.AppError` ailesinden uygun sinifi firlatir (`ForbiddenAppError`, `NotFoundAppError`, `ValidationAppError`, `ConflictAppError`). FastAPI exception handler bunlari standardize HTTP yanitlarina cevirir (mevcut `app/main.py:117`).

### 5. Policy Object
`ProjectAccessPolicy` (apps/api_py/app/services/policies/project_access_policy.py) tum yetki kararlarini tek noktada toplar:

- `can_manage(actor, project_id)` / `assert_can_manage(...)`
- `can_access_project(user_id, project_slug)` / `assert_can_access_project(...)`
- `can_read_env(user_id, project_slug, env)` / `assert_can_read_env(...)`
- `can_export_env(user_id, project_slug, env)` / `assert_can_export_env(...)`

### 6. Strategy Pattern
- `app/services/email/` — `EmailProvider` (abstract) + `ResendEmailProvider` + `SmtpEmailProvider` + `factory.get_email_provider()` + `is_email_configured()`.
- `app/services/export/` — **Kaldirildi (2026-06-09 hata taramasi).** Plaintext export 410 Gone'a alindiktan sonra hicbir cagiran kalmadigi (erisilemez) ve formatter'lar sessiz veri-kaybi tuzaklari (`pair.get("value", "")`) icerdigi icin `ExportFormatter`/`EnvFormatter`/`JsonFormatter` silindi. Export tamamen client-side (`secretTransfer.ts`). `routes/exports.py` 410 kontrat stub'i olarak kalir.

### 7. Mixin (DRY)
`OneTimeTokenMixin` (apps/api_py/app/db/models/one_time_token_mixin.py) `id`, `token_hash`, `user_id`, `expires_at`, `used_at`, `created_at` alanlarini paylasilir hale getirdi; `EmailVerificationToken` ve `PasswordResetToken` 27 satirdan 6 satira indi.

### 8. Frontend HTTP Altyapisi (Faz 3.1)
`apps/web/src/core/api/http.ts`: `request`, `ApiError`, `buildUrl`, refresh retry, `AUTH_UNAUTHORIZED_EVENT`, `refreshSession`.

### 9. Frontend Domain API Bolme (Faz 3.2)
`core/api/{auth,meApi,vaultApi,projectsApi,secretsApi,auditApi,usersApi,organizationsApi,dashboardApi,errorReporting}.ts` ayri ayri olusturuldu; `client.ts` salt re-export aggregator (110 satir).

### 10. Type Guards (Faz 3.7)
`apps/web/src/core/typeGuards.ts`: `isRole`, `isEnvironment`, `isAuditAction`, `parseEnvironment`, `parseRole`.

### 11. Polling Abstraction (Faz 3.8)
`apps/web/src/core/hooks/usePolling.ts`: visibility-aware periyodik polling hook'u. `LiveDashboard` benimsedi.

## Sonuc / Metrikler

- `domain_repo.py`: 1582 -> 65 satir
- Repository dosyalarinda `db.commit()` cagrisi yok (tek istisna documente edildi)
- Pytest: 140 -> 149 test yesil
- Vitest: 73 -> 86 test yesil; typecheck temiz
- `apps/web/src/core/api/client.ts`: 877 -> 110 satir (re-export aggregator)
- 11 yeni backend modul + 13 yeni frontend modul + 4 yeni hook/typeguard dosyasi

## Eksik Kalan / Gelecek Cocuklar

Plan'in `Faz 3.3 — ProjectsPage hooklara bolme` icinde sadece `useSecretsList` cikartildi; geri kalan `useSecretMutations` ve `useSecretReveal` ileride ayrilacak. `Faz 3.4 — modal componente bolme`, `Faz 3.5 — TeamAccessPage`, `Faz 3.6 — SettingsPage` parcalama islemleri henuz baslamadi; UoW + service layer + policy object + repository split tamamlandigi icin bu sayfa bolme isleri bagimsiz ve dusuk riskli olarak yapilabilir.

## Iliskili Belgeler
- `docs/planning/oop-refactor-execution-plan.md` (silindi; ilerleme notlari git gecmisinde mevcut)
- `docs/BACKLOG.md` (eksik kalan Faz 3.3-3.6 maddeleri buraya tasindi)
- `docs/module-map.md` (yeni modul snapshot'i)
- `docs/project-map.md` (katman haritasi guncel hali)
