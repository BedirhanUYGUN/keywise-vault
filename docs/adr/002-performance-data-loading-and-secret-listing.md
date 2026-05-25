# ADR 002: Performance, Data Loading and Secret Listing

Date: 2026-05-25

## Status
Accepted

## Context
The application felt slow in several places because startup, route loading and repeated data fetching were doing more work than necessary. Secret list responses also decrypted values only to build a masked preview, which is unnecessary work and creates avoidable exposure risk.

Recent measurement showed the current production data volume is small and PostgreSQL query time is low. Because of that, database indexes are not part of this change.

## Decisions
- Render free plan remains in use. Cold start latency is accepted.
- Database migration is removed from API container startup. The container only starts `uvicorn`.
- Production migration runs in GitHub Actions before the Render deploy hook is triggered.
- Render auto deploy is disabled; production deploy order is controlled by GitHub Actions.
- Protected frontend routes are split with `React.lazy` and `Suspense`.
- Project list data is centralized in `ProjectDataProvider` so layout and pages do not fetch the same project list independently.
- Secret list and global search use paginated responses with `limit=20` by default and `limit=100` max.
- Search input and filter changes use a 350ms debounce and stale search requests are cancelled with `AbortController`.
- List/detail metadata responses return a generic secret mask only: `********`.
- Decrypt remains limited to explicit reveal/export/service token export flows.
- No PostgreSQL index is added in this change.

## Consequences
- API startup becomes faster and less risky because app boot no longer depends on Alembic execution.
- Failed migrations stop deployment before a new Render deploy is triggered.
- First protected route bundles become smaller because heavy pages are lazy-loaded.
- Repeated `/projects` requests are reduced by sharing a single project cache.
- Secret list/search payloads are bounded to 20 records per page.
- Metadata responses no longer leak first/last characters derived from real secret values.

## Migration and Deploy Flow
Production deploy runs only on `push` to `main`.

The workflow reads these GitHub Secrets:
- `DATABASE_URL`
- `JWT_SECRET_KEY`
- `SECRET_ENCRYPTION_KEY`
- `CORS_ORIGINS`
- `RENDER_DEPLOY_HOOK_URL`

The order is:
1. Install backend dependencies.
2. Run `python apps/api_py/scripts/migrate.py`.
3. If migration succeeds, call the Render deploy hook.

## Index Re-evaluation Thresholds
Indexes will be reconsidered when real usage reaches either threshold:
- `secrets` table has 1000+ rows and DB time is 100ms+ for list/search.
- `audit_events` table has 10000+ rows and DB time is 100ms+ for audit listing.

At that point, run `EXPLAIN ANALYZE` and, if available, review `pg_stat_statements` before adding indexes.
