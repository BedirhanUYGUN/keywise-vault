from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_db_session, require_roles
from app.core.crypto import encrypt_secret_value
from app.db.models import Secret, SecretNote, SecretTag, SecretVersion
from app.db.repositories.domain_repo import (
    add_audit_event,
    has_environment_read_access,
    mask_value,
    resolve_environment_id,
    resolve_project_id,
)
from app.schemas.imports import (
    ImportCommitOut,
    ImportCommitRequest,
    ImportPreviewOut,
    ImportPreviewRequest,
)
from app.services.import_parser import parse_txt_import


router = APIRouter(prefix="/imports", tags=["imports"])


def _key_to_name(key: str) -> str:
    return " ".join(part.capitalize() for part in key.lower().split("_"))


@router.post("/preview", response_model=ImportPreviewOut)
def preview_import(
    payload: ImportPreviewRequest,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    parsed = parse_txt_import(payload.content)

    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=None,
        action="import_preview",
        target_type="import",
        metadata={
            "totalPairs": len(parsed.pairs),
            "skipped": parsed.skipped,
        },
    )
    db.commit()

    return {
        "heading": parsed.project_heading,
        "totalPairs": len(parsed.pairs),
        "skipped": parsed.skipped,
        "preview": [
            {"key": item.key, "value": mask_value(item.value)}
            for item in parsed.pairs[:50]
        ],
    }


@router.post("/commit", response_model=ImportCommitOut)
def commit_import(
    payload: ImportCommitRequest,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    if not has_environment_read_access(
        db, str(user.id), payload.projectId, payload.environment
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    parsed = parse_txt_import(payload.content)
    inserted = 0
    updated = 0
    skipped = parsed.skipped

    # Pre-resolve project & environment IDs once (instead of per-pair)
    project_id = resolve_project_id(db, payload.projectId)
    if not project_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    env_id = resolve_environment_id(db, project_id, payload.environment)
    if not env_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Environment not found")

    user_uuid = user.id

    # Batch fetch all existing secrets for this environment (1 query)
    existing_secrets = {
        s.key_name: s
        for s in db.execute(
            select(Secret).where(Secret.environment_id == env_id)
        ).scalars()
    }

    new_secrets = []
    for pair in parsed.pairs:
        existing = existing_secrets.get(pair.key)
        if existing is None:
            new_secrets.append(
                Secret(
                    project_id=project_id,
                    environment_id=env_id,
                    name=_key_to_name(pair.key),
                    provider=payload.provider,
                    type=payload.type,
                    key_name=pair.key,
                    value_encrypted=encrypt_secret_value(pair.value),
                    key_version=1,
                    created_by=user_uuid,
                    updated_by=user_uuid,
                )
            )
            inserted += 1
            continue

        if payload.conflictStrategy == "skip":
            skipped += 1
            continue

        # Update existing: save version history, then update value
        db.add(
            SecretVersion(
                secret_id=existing.id,
                version=existing.key_version,
                value_encrypted=existing.value_encrypted,
                created_by=user_uuid,
            )
        )
        existing.key_version += 1
        existing.value_encrypted = encrypt_secret_value(pair.value)
        existing.provider = payload.provider
        existing.type = payload.type
        existing.updated_by = user_uuid
        existing.updated_at = datetime.now(timezone.utc)
        updated += 1

    # Bulk insert new secrets
    if new_secrets:
        db.add_all(new_secrets)
        db.flush()

        # Bulk add tags and notes for new secrets
        new_tags = []
        new_notes = []
        for secret in new_secrets:
            for t in payload.tags:
                new_tags.append(SecretTag(secret_id=secret.id, tag=t))
            new_notes.append(
                SecretNote(
                    secret_id=secret.id,
                    content="Imported from TXT",
                    updated_by=user_uuid,
                )
            )
        db.add_all(new_tags + new_notes)

    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=payload.projectId,
        action="secret_updated",
        target_type="import",
        metadata={
            "secretName": f"Import {payload.environment.value.upper()}",
            "inserted": inserted,
            "updated": updated,
            "skipped": skipped,
            "conflictStrategy": payload.conflictStrategy,
        },
    )
    db.commit()

    return {
        "projectId": payload.projectId,
        "environment": payload.environment,
        "inserted": inserted,
        "updated": updated,
        "skipped": skipped,
        "total": len(parsed.pairs),
    }
