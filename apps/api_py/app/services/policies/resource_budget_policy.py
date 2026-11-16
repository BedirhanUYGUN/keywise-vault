"""Transaction-scoped resource admission; never decrypts or loads payload rows.

The singleton row serializes growth across tenants and processes. Fresh SQL
aggregates avoid drift on cascades, history pruning and failed transactions.
Limits measure logical stored UTF-8 bytes, not PostgreSQL/filesystem overhead.
"""

from datetime import UTC, datetime, timedelta

from sqlalchemy import LargeBinary, Text, cast, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import (
    NotFoundAppError,
    ResourceStorageLimitAppError,
    ResourceWriteRateAppError,
)
from app.db.models import Organization, Project, Secret, SecretNote, SecretTag, SecretVersion
from app.db.models.organization import ResourceAdmission


class ResourceBudgetPolicy:
    def __init__(self, db: Session):
        self.db = db

    def _bytes(self, column):
        if self.db.get_bind().dialect.name == "postgresql":
            return func.coalesce(func.octet_length(column), 0)
        return func.coalesce(func.length(cast(column, LargeBinary)), 0)

    def usage(self, organization_id=None) -> tuple[int, int]:
        """Count current records and stored logical bytes through SQL aggregates."""
        current = sum(
            self._bytes(column)
            for column in (
                Secret.value_encrypted,
                Secret.encrypted_payload,
                Secret.name,
                Secret.provider,
                Secret.type,
                Secret.key_name,
                Secret.source_ref,
                cast(Secret.context, Text),
                Secret.search_document,
                Secret.search_host,
                Secret.search_permissions,
                Secret.search_resource,
            )
        )
        query = select(func.count(Secret.id), func.coalesce(func.sum(current), 0)).join(
            Project, Project.id == Secret.project_id
        )
        if organization_id is not None:
            query = query.where(Project.organization_id == organization_id)
        count, amount = self.db.execute(query.execution_options(include_trashed=True)).one()
        for model, columns in (
            (SecretVersion, (SecretVersion.value_encrypted, SecretVersion.encrypted_payload)),
            (SecretTag, (SecretTag.tag,)),
            (SecretNote, (SecretNote.content,)),
        ):
            query = (
                select(func.coalesce(func.sum(sum(self._bytes(c) for c in columns)), 0))
                .select_from(model)
                .join(Secret, Secret.id == model.secret_id)
                .join(Project, Project.id == Secret.project_id)
            )
            if organization_id is not None:
                query = query.where(Project.organization_id == organization_id)
            amount += self.db.scalar(query.execution_options(include_trashed=True)) or 0
        return int(count), int(amount)

    def lock(self, organization_id):
        """Hold locks in one order, including unthrottled delete/cascade paths."""
        dialect = self.db.get_bind().dialect.name
        if dialect == "postgresql":
            from sqlalchemy.dialects.postgresql import insert
        elif dialect == "sqlite":
            from sqlalchemy.dialects.sqlite import insert
        else:
            raise RuntimeError("Unsupported resource-admission database")
        self.db.execute(insert(ResourceAdmission).values(id=1).on_conflict_do_nothing())
        self.db.execute(
            select(ResourceAdmission.id).where(ResourceAdmission.id == 1).with_for_update()
        ).one()
        organization = self.db.scalar(
            select(Organization)
            .where(Organization.id == organization_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if organization is None:
            raise NotFoundAppError()
        return organization

    def begin(self, organization_id) -> tuple[tuple[int, int], tuple[int, int]]:
        """Hold global then organization locks until the service commits/rolls back."""
        organization = self.lock(organization_id)
        now = datetime.now(UTC)
        previous = organization.secret_write_window_at
        if previous is not None and previous.tzinfo is None:
            previous = previous.replace(tzinfo=UTC)
        if previous is None or now - previous >= timedelta(minutes=1):
            organization.secret_write_window_at = now
            organization.secret_write_window_count = 0
        if organization.secret_write_window_count >= get_settings().RESOURCE_WRITES_PER_MINUTE:
            raise ResourceWriteRateAppError()
        organization.secret_write_window_count += 1
        self.db.flush()
        return self.usage(organization_id), self.usage()

    def finish(self, organization_id, before) -> None:
        self.db.flush()
        local, total = self.usage(organization_id), self.usage()
        settings = get_settings()
        limits = (
            (local[0], before[0][0], settings.RESOURCE_MAX_SECRETS_PER_ORG),
            (local[1], before[0][1], settings.RESOURCE_MAX_BYTES_PER_ORG),
            (total[1], before[1][1], settings.RESOURCE_MAX_TOTAL_BYTES),
        )
        # A tenant above a newly lowered budget may still reduce stored usage.
        if any(after > maximum and after > previous for after, previous, maximum in limits):
            raise ResourceStorageLimitAppError()
