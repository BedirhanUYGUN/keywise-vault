"""Periodic cleanup of audit_events and refresh_tokens.

Run from cron, a scheduled GitHub Action, or `docker compose run --rm api
python scripts/cleanup_audit_and_tokens.py`. Honors APP_ENV / DATABASE_URL
from the standard settings.

What it does:
    * deletes audit_events older than AUDIT_RETENTION_DAYS (default 365)
    * deletes refresh_tokens that are expired OR have been revoked

Both deletes run in a single transaction. The script prints counts so cron
mail / job logs surface the work that happened.

Refuses to run with --dry-run actually mutating anything; pass nothing for
the real cleanup. Use --dry-run for a "what would I delete" estimate.
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from app.db.session import SessionLocal
from app.db.models import AuditEvent, RefreshToken


def _retention_days() -> int:
    raw = os.environ.get("AUDIT_RETENTION_DAYS", "365")
    try:
        value = int(raw)
    except ValueError as exc:
        raise SystemExit(f"AUDIT_RETENTION_DAYS must be an integer, got {raw!r}") from exc
    if value < 1:
        raise SystemExit("AUDIT_RETENTION_DAYS must be >= 1")
    return value


def run(*, dry_run: bool) -> None:
    cutoff = datetime.now(timezone.utc) - timedelta(days=_retention_days())
    with SessionLocal() as db:
        audit_count = db.scalar(
            select(func.count()).select_from(AuditEvent).where(AuditEvent.created_at < cutoff)
        ) or 0
        now = datetime.now(timezone.utc)
        token_count = db.scalar(
            select(func.count())
            .select_from(RefreshToken)
            .where(
                (RefreshToken.expires_at < now)
                | (RefreshToken.revoked_at.is_not(None))
            )
        ) or 0

        print(
            f"audit_events older than {cutoff.isoformat()}: {audit_count} candidate rows",
            flush=True,
        )
        print(
            f"refresh_tokens expired or revoked: {token_count} candidate rows",
            flush=True,
        )

        if dry_run:
            print("--dry-run set; no rows deleted.", flush=True)
            return

        if audit_count:
            db.execute(AuditEvent.__table__.delete().where(AuditEvent.created_at < cutoff))
        if token_count:
            db.execute(
                RefreshToken.__table__.delete().where(
                    (RefreshToken.expires_at < now)
                    | (RefreshToken.revoked_at.is_not(None))
                )
            )
        db.commit()
        print(
            f"Deleted {audit_count} audit_events and {token_count} refresh_tokens.",
            flush=True,
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Only print counts; do not delete anything.",
    )
    args = parser.parse_args()
    run(dry_run=args.dry_run)
    return 0


if __name__ == "__main__":
    sys.exit(main())
