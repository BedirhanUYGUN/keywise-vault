"""Secret-domain veri erisimi.

Sadece veri erisim katmanidir: `db.commit()` cagrisi yapilmaz; commit/rollback
hizmet veya route katmaninda (UnitOfWork siniri) yapilir. Repository
fonksiyonlari `db.flush()` ile veri tabanina yazimi tetikler ama transaction'i
kapatmaz.
"""

from datetime import datetime, timezone
import json
from typing import Any, Dict, List, Optional, cast

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.db.repositories.audit_repo import (
    get_secret_last_copied_at,
    get_secret_last_copied_map,
)
from app.db.repositories.domain_repo import (
    GENERIC_SECRET_MASK,
    LegacySecretMigrationRequired,
    _normalize_env,
    _to_uuid,
    resolve_environment_id,
    resolve_project_id,
    resolve_project_slug,
)
from app.db.repositories.membership_repo import (
    get_project_member_role,
    has_environment_export_access,
    has_environment_read_access,
    has_project_access,
)
from app.db.models import (
    Environment,
    EnvironmentAccess,
    EnvironmentEnum,
    Project,
    ProjectMember,
    RoleEnum,
    Secret,
    SecretNote,
    SecretTag,
    SecretVersion,
    User,
)


def mask_value(value: str) -> str:
    return GENERIC_SECRET_MASK


def _is_client_encrypted(secret: Secret) -> bool:
    return secret.encryption_mode == "client"


def _serialize_encrypted_payload(payload: Dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _deserialize_encrypted_payload(value: Optional[str]) -> Optional[Dict[str, Any]]:
    if not value:
        return None
    return cast(Dict[str, Any], json.loads(value))


def _to_secret_out(db: Session, secret: Secret, env_name: EnvironmentEnum) -> Dict:
    project_slug = resolve_project_slug(db, secret.project_id)
    tags = [
        item.tag
        for item in db.execute(
            select(SecretTag).where(SecretTag.secret_id == secret.id)
        ).scalars()
    ]
    note = (
        db.scalar(select(SecretNote.content).where(SecretNote.secret_id == secret.id))
        or ""
    )

    updated_by_name: Optional[str] = None
    if secret.updated_by:
        updated_by_name = db.scalar(
            select(User.display_name).where(User.id == secret.updated_by)
        )

    last_copied_at = get_secret_last_copied_at(db, secret.id)

    output = {
        "id": str(secret.id),
        "projectId": project_slug,
        "name": secret.name,
        "provider": secret.provider,
        "type": secret.type,
        "environment": env_name,
        "keyName": secret.key_name,
        "version": secret.key_version,
        "valueMasked": GENERIC_SECRET_MASK,
        "encryptionMode": secret.encryption_mode,
        "updatedAt": secret.updated_at,
        "tags": tags,
        "notes": note,
        "sourceRef": secret.source_ref,
        "context": secret.context or {},
        "updatedByName": updated_by_name,
        "lastCopiedAt": last_copied_at,
    }
    if _is_client_encrypted(secret):
        output["encryptedValue"] = _deserialize_encrypted_payload(
            secret.encrypted_payload
        )
    return output


def list_secrets(
    db: Session,
    user_id: str,
    *,
    project_slug: Optional[str] = None,
    env: Optional[EnvironmentEnum] = None,
    provider: Optional[str] = None,
    tag: Optional[str] = None,
    secret_type: Optional[str] = None,
    q: Optional[str] = None,
    host: Optional[str] = None,
    permission: Optional[str] = None,
    resource: Optional[str] = None,
    limit: int = 20,
    offset: int = 0,
) -> Dict:
    user_uuid = _to_uuid(user_id)

    query = (
        select(Secret, Environment.name, Project.slug)
        .join(Project, Project.id == Secret.project_id)
        .join(
            ProjectMember,
            and_(
                ProjectMember.project_id == Project.id,
                ProjectMember.user_id == user_uuid,
            ),
        )
        .join(Environment, Environment.id == Secret.environment_id)
    )

    if project_slug:
        query = query.where(Project.slug == project_slug)
    if env:
        query = query.where(Environment.name == env)
    normalized_provider = provider.strip().lower() if provider else ""
    normalized_type = secret_type.strip().lower() if secret_type else ""
    if normalized_provider:
        query = query.where(func.lower(Secret.provider) == normalized_provider)
    if normalized_type:
        query = query.where(func.lower(Secret.type) == normalized_type)
    if tag:
        query = query.where(
            select(SecretTag.id).where(
                SecretTag.secret_id == Secret.id,
                SecretTag.tag == tag,
            ).exists()
        )

    rows = db.execute(query.order_by(Secret.updated_at.desc())).all()

    if not rows:
        return {
            "items": [],
            "total": 0,
            "limit": limit,
            "offset": offset,
            "hasMore": False,
        }

    accessible_prod_env_ids = set(
        db.execute(
            select(EnvironmentAccess.environment_id).where(
                EnvironmentAccess.user_id == user_uuid,
                EnvironmentAccess.can_read.is_(True),
            )
        ).scalars()
    )

    filtered_rows = []
    normalized_host = host.strip().casefold() if host else ""
    normalized_permission = " ".join(permission.split()).casefold() if permission else ""
    normalized_resource = " ".join(resource.split()).casefold() if resource else ""
    for secret, env_name, slug in rows:
        if env_name == EnvironmentEnum.prod and secret.environment_id not in accessible_prod_env_ids:
            continue
        context = secret.context or {}
        if normalized_host and context.get("host", "").casefold() != normalized_host:
            continue
        if normalized_permission and normalized_permission not in {
            item.casefold() for item in context.get("permissions", [])
        }:
            continue
        if normalized_resource and normalized_resource not in context.get("resource", "").casefold():
            continue
        filtered_rows.append((secret, env_name, slug))

    # The existing access-aware pagination already materializes authorized rows.
    # Search only explicit public values, never serialized JSON keys or ciphertext.
    normalized_q = " ".join(q.split()).casefold() if q else ""
    if normalized_q and filtered_rows:
        search_tags: Dict = {}
        for secret_id, value in db.execute(
            select(SecretTag.secret_id, SecretTag.tag).where(
                SecretTag.secret_id.in_([secret.id for secret, _, _ in filtered_rows])
            )
        ):
            search_tags.setdefault(secret_id, []).append(value)
        filtered_rows = [
            row for row in filtered_rows
            if any(
                normalized_q in " ".join(value.split()).casefold()
                for value in [
                    str(row[0].id), row[0].name, row[0].provider, row[0].key_name,
                    *search_tags.get(row[0].id, []),
                    *_public_context_search_values(row[0].context or {}),
                ]
            )
        ]

    if not filtered_rows:
        return {
            "items": [],
            "total": 0,
            "limit": limit,
            "offset": offset,
            "hasMore": False,
        }

    total = len(filtered_rows)
    page_rows = filtered_rows[offset : offset + limit]
    if not page_rows:
        return {
            "items": [],
            "total": total,
            "limit": limit,
            "offset": offset,
            "hasMore": offset + limit < total,
        }

    secret_ids = [s.id for s, _, _ in page_rows]

    all_tags = db.execute(
        select(SecretTag.secret_id, SecretTag.tag).where(
            SecretTag.secret_id.in_(secret_ids)
        )
    ).all()
    tags_map: Dict = {}
    for sid, t in all_tags:
        tags_map.setdefault(sid, []).append(t)

    all_notes = db.execute(
        select(SecretNote.secret_id, SecretNote.content).where(
            SecretNote.secret_id.in_(secret_ids)
        )
    ).all()
    notes_map = {sid: content for sid, content in all_notes}

    updater_ids = {s.updated_by for s, _, _ in page_rows if s.updated_by}
    updater_map: Dict = {}
    if updater_ids:
        updater_rows = db.execute(
            select(User.id, User.display_name).where(User.id.in_(updater_ids))
        ).all()
        updater_map = {uid: name for uid, name in updater_rows}

    copied_map = get_secret_last_copied_map(db, secret_ids)

    output: List[Dict] = []
    for secret, env_name, slug in page_rows:
        output.append(
            {
                "id": str(secret.id),
                "projectId": slug,
                "name": secret.name,
                "provider": secret.provider,
                "type": secret.type,
                "environment": env_name,
                "keyName": secret.key_name,
                "version": secret.key_version,
                "valueMasked": GENERIC_SECRET_MASK,
                "encryptionMode": secret.encryption_mode,
                "encryptedValue": _deserialize_encrypted_payload(secret.encrypted_payload)
                if _is_client_encrypted(secret)
                else None,
                "updatedAt": secret.updated_at,
                "tags": tags_map.get(secret.id, []),
                "notes": notes_map.get(secret.id, ""),
                "sourceRef": secret.source_ref,
                "context": secret.context or {},
                "updatedByName": updater_map.get(secret.updated_by),
                "lastCopiedAt": copied_map.get(secret.id),
            }
        )
    return {
        "items": output,
        "total": total,
        "limit": limit,
        "offset": offset,
        "hasMore": offset + limit < total,
    }


def _public_context_search_values(context: Dict) -> List[str]:
    values = [context.get(key, "") for key in ("description", "resource", "serverName", "host")]
    values.extend(context.get("permissions", []))
    for project in context.get("hostedProjects", []):
        values.extend(project.get(key, "") for key in ("name", "path", "url"))
    return values


def get_secret_for_user(db: Session, user_id: str, secret_id: str) -> Optional[Secret]:
    secret = db.get(Secret, _to_uuid(secret_id))
    if not secret:
        return None

    slug = resolve_project_slug(db, secret.project_id)
    env_name = db.scalar(
        select(Environment.name).where(Environment.id == secret.environment_id)
    )
    if not env_name:
        return None

    if not has_project_access(db, user_id, slug):
        return None
    if env_name == EnvironmentEnum.prod and not has_environment_read_access(
        db, user_id, slug, EnvironmentEnum.prod
    ):
        return None

    return secret


def get_secret_value(db: Session, user_id: str, secret_id: str) -> Optional[Dict]:
    secret = get_secret_for_user(db, user_id, secret_id)
    if not secret:
        return None
    project_slug = resolve_project_slug(db, secret.project_id)
    if _is_client_encrypted(secret):
        return {
            "secretId": str(secret.id),
            "projectId": project_slug,
            "keyName": secret.key_name,
            "encryptionMode": "client",
            "encryptedValue": _deserialize_encrypted_payload(secret.encrypted_payload),
        }
    raise LegacySecretMigrationRequired(
        "Legacy secret migration required before reveal"
    )


def get_legacy_secret_value_for_upgrade(
    db: Session, user_id: str, secret_id: str
) -> Optional[Dict]:
    """Yalnizca `encryption_mode='backend'` kayitlar icin sunucu anahtariyla
    cozulmus degeri dondurur; client bunu proje anahtariyla yeniden sifreleyip
    PATCH eder (zero-knowledge'a tek seferlik yukseltme, BACKLOG maddesi).

    None: yok / erisim yok. ValueError: kayit zaten client modunda.
    """
    from app.core.crypto import decrypt_secret_value

    secret = get_secret_for_user(db, user_id, secret_id)
    if not secret:
        return None
    if _is_client_encrypted(secret):
        raise ValueError("Secret is already client-encrypted")
    return {
        "secretId": str(secret.id),
        "projectId": resolve_project_slug(db, secret.project_id),
        "keyName": secret.key_name,
        "value": decrypt_secret_value(bytes(secret.value_encrypted)),
        "encryptionMode": "backend",
    }


def list_secret_versions(db: Session, user_id: str, secret_id: str) -> Optional[List[Dict]]:
    secret = get_secret_for_user(db, user_id, secret_id)
    if not secret:
        return None

    history_rows = (
        db.execute(
            select(SecretVersion)
            .where(SecretVersion.secret_id == secret.id)
            .order_by(SecretVersion.version.desc())
        )
        .scalars()
        .all()
    )

    creator_ids = set()
    if secret.updated_by:
        creator_ids.add(secret.updated_by)
    creator_ids.update(v.created_by for v in history_rows if v.created_by)

    name_map: Dict = {}
    if creator_ids:
        name_rows = db.execute(
            select(User.id, User.display_name).where(User.id.in_(creator_ids))
        ).all()
        name_map = {uid: name for uid, name in name_rows}

    versions = [
        {
            "version": secret.key_version,
            "maskedValue": GENERIC_SECRET_MASK,
            "createdAt": secret.updated_at,
            "createdByName": name_map.get(secret.updated_by),
            "isCurrent": True,
        }
    ]

    for version_row in history_rows:
        versions.append(
            {
                "version": version_row.version,
                "maskedValue": GENERIC_SECRET_MASK,
                "createdAt": version_row.created_at,
                "createdByName": name_map.get(version_row.created_by),
                "isCurrent": False,
            }
        )

    return versions


def restore_secret_version(
    db: Session, user_id: str, secret_id: str, version: int
) -> Optional[Dict]:
    secret = get_secret_for_user(db, user_id, secret_id)
    if not secret:
        return None

    # Geri yukleme bir YAZMA islemidir; `get_secret_for_user` yalnizca uyelik
    # kontrolu yapar, proje rolune bakmaz. Rota katmanindaki global rol kapisi
    # kaldirildiginda bu kontrol olmazsa `viewer` surum geri yukleyebilirdi.
    project_slug = resolve_project_slug(db, secret.project_id)
    project_role = get_project_member_role(db, user_id, project_slug)
    if project_role not in (RoleEnum.admin, RoleEnum.member):
        raise PermissionError("Forbidden")

    if version == secret.key_version:
        raise ValueError("Current version is already active")

    version_row = db.scalar(
        select(SecretVersion).where(
            SecretVersion.secret_id == secret.id,
            SecretVersion.version == version,
        )
    )
    if not version_row:
        raise ValueError("Requested version not found")

    db.add(
        SecretVersion(
            secret_id=secret.id,
            version=secret.key_version,
            value_encrypted=secret.value_encrypted,
            encryption_mode=secret.encryption_mode,
            encrypted_payload=secret.encrypted_payload,
            created_by=_to_uuid(user_id),
        )
    )
    _prune_secret_versions(db, secret.id)
    secret.key_version += 1
    secret.value_encrypted = version_row.value_encrypted
    secret.encryption_mode = version_row.encryption_mode
    secret.encrypted_payload = version_row.encrypted_payload
    secret.updated_by = _to_uuid(user_id)
    secret.updated_at = datetime.now(timezone.utc)
    db.add(secret)
    db.flush()

    env_name = db.scalar(
        select(Environment.name).where(Environment.id == secret.environment_id)
    )
    env_for_output = env_name if env_name is not None else EnvironmentEnum.dev
    return _to_secret_out(db, secret, cast(EnvironmentEnum, env_for_output))


def create_secret(db: Session, user_id: str, project_slug: str, payload: Dict) -> Dict:
    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        raise ValueError("Project not found")

    env_id = resolve_environment_id(db, project_id, payload["environment"])
    if not env_id:
        raise ValueError("Environment not found")

    if not has_environment_read_access(db, user_id, project_slug, payload["environment"]):
        raise PermissionError("Forbidden")

    project_role = get_project_member_role(db, user_id, project_slug)
    if project_role not in (RoleEnum.admin, RoleEnum.member):
        raise PermissionError("Forbidden")

    now = datetime.now(timezone.utc)
    secret = Secret(
        project_id=project_id,
        environment_id=env_id,
        name=payload["name"],
        provider=payload["provider"],
        type=payload["type"],
        key_name=payload["keyName"],
        source_ref=payload.get("sourceRef") or None,
        context=payload.get("context") or {},
        value_encrypted=b"",
        encryption_mode="client",
        encrypted_payload=_serialize_encrypted_payload(payload["encryptedValue"]),
        key_version=1,
        created_by=_to_uuid(user_id),
        updated_by=_to_uuid(user_id),
        updated_at=now,
    )
    db.add(secret)
    db.flush()

    for item in payload.get("tags", []):
        db.add(SecretTag(secret_id=secret.id, tag=item))
    db.add(
        SecretNote(
            secret_id=secret.id,
            content=payload.get("notes", ""),
            updated_by=_to_uuid(user_id),
        )
    )
    db.flush()

    env_name = db.scalar(
        select(Environment.name).where(Environment.id == secret.environment_id)
    )
    env_for_output = (
        env_name
        if env_name is not None
        else _normalize_env(payload["environment"])
    )
    return _to_secret_out(db, secret, cast(EnvironmentEnum, env_for_output))


def update_secret(
    db: Session, user_id: str, secret_id: str, payload: Dict
) -> Optional[Dict]:
    secret = get_secret_for_user(db, user_id, secret_id)
    if not secret:
        return None

    slug = resolve_project_slug(db, secret.project_id)
    project_role = get_project_member_role(db, user_id, slug)
    if project_role not in (RoleEnum.admin, RoleEnum.member):
        raise PermissionError("Forbidden")

    if payload.get("name") is not None:
        secret.name = payload["name"]
    if payload.get("provider") is not None:
        secret.provider = payload["provider"]
    if payload.get("type") is not None:
        secret.type = payload["type"]
    if payload.get("keyName") is not None:
        secret.key_name = payload["keyName"]
    if payload.get("sourceRef") is not None:
        secret.source_ref = payload["sourceRef"].strip() or None
    if payload.get("context") is not None:
        secret.context = payload["context"]

    if payload.get("encryptedValue") is not None:
        db.add(
            SecretVersion(
                secret_id=secret.id,
                version=secret.key_version,
                value_encrypted=secret.value_encrypted,
                encryption_mode=secret.encryption_mode,
                encrypted_payload=secret.encrypted_payload,
                created_by=_to_uuid(user_id),
            )
        )
        _prune_secret_versions(db, secret.id)
        secret.key_version += 1
        secret.value_encrypted = b""
        secret.encryption_mode = "client"
        secret.encrypted_payload = _serialize_encrypted_payload(payload["encryptedValue"])

    secret.updated_by = _to_uuid(user_id)
    secret.updated_at = datetime.now(timezone.utc)

    if payload.get("tags") is not None:
        db.query(SecretTag).filter(SecretTag.secret_id == secret.id).delete()
        for item in payload["tags"]:
            db.add(SecretTag(secret_id=secret.id, tag=item))

    if payload.get("notes") is not None:
        note = db.scalar(select(SecretNote).where(SecretNote.secret_id == secret.id))
        if note:
            note.content = payload["notes"]
            note.updated_by = _to_uuid(user_id)
        else:
            db.add(
                SecretNote(
                    secret_id=secret.id,
                    content=payload["notes"],
                    updated_by=_to_uuid(user_id),
                )
            )

    db.add(secret)
    db.flush()

    env_name = db.scalar(
        select(Environment.name).where(Environment.id == secret.environment_id)
    )
    env_for_output = env_name if env_name is not None else EnvironmentEnum.dev
    return _to_secret_out(db, secret, cast(EnvironmentEnum, env_for_output))


# Surum saklama politikasi (Kapsam genisletme plani Adim 3): dosya sirlari
# 512 KB'a kadar buyuyebildigi icin sinirsiz surum gecmisi tabloyu sisirir.
# En yeni surumler her zaman korunur; budama en eskiden baslar.
MAX_SECRET_VERSIONS = 20
MAX_SECRET_VERSION_BYTES = 4 * 1024 * 1024
MIN_SECRET_VERSIONS_KEPT = 5


def _prune_secret_versions(db: Session, secret_id) -> int:
    """Sayi/boyut butcesini asan en eski surumleri siler; silinen sayiyi doner."""
    # Cagiran yeni surum satirini az once eklemis olabilir; oturum autoflush
    # kapali oldugundan once yazilir, aksi halde sayim bir eksik cikar.
    db.flush()
    rows = list(
        db.scalars(
            select(SecretVersion)
            .where(SecretVersion.secret_id == secret_id)
            .order_by(SecretVersion.version.desc())
        )
    )
    kept_bytes = 0
    removed = 0
    for index, row in enumerate(rows):
        kept_bytes += len(row.encrypted_payload or "") + len(row.value_encrypted or b"")
        too_many = index + 1 > MAX_SECRET_VERSIONS
        too_big = kept_bytes > MAX_SECRET_VERSION_BYTES and index + 1 > MIN_SECRET_VERSIONS_KEPT
        if too_many or too_big:
            db.delete(row)
            removed += 1
    if removed:
        db.flush()
    return removed


def delete_secret(db: Session, user_id: str, secret_id: str) -> Optional[Dict]:
    secret = get_secret_for_user(db, user_id, secret_id)
    if not secret:
        return None
    project_slug = resolve_project_slug(db, secret.project_id)
    project_role = get_project_member_role(db, user_id, project_slug)
    if project_role != RoleEnum.admin:
        raise PermissionError("Forbidden")
    secret_name = secret.name
    secret_identifier = str(secret.id)
    db.delete(secret)
    db.flush()
    return {"projectId": project_slug, "name": secret_name, "id": secret_identifier}


def find_secret_by_key(
    db: Session,
    user_id: str,
    project_slug: str,
    environment: EnvironmentEnum,
    key_name: str,
) -> Optional[Secret]:
    if not has_environment_read_access(db, user_id, project_slug, environment):
        return None

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return None
    env_id = resolve_environment_id(db, project_id, environment)
    if not env_id:
        return None

    return db.scalar(
        select(Secret).where(
            Secret.environment_id == env_id, Secret.key_name == key_name
        )
    )


def export_secrets(
    db: Session,
    user_id: str,
    project_slug: str,
    environment: EnvironmentEnum,
    tag: Optional[str] = None,
) -> List[Dict]:
    if not has_environment_read_access(db, user_id, project_slug, environment):
        return []

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return []
    env_id = resolve_environment_id(db, project_id, environment)
    if not env_id:
        return []

    _ = tag
    raise LegacySecretMigrationRequired(
        "Plaintext export must be produced by the client after zero-knowledge migration"
    )


def export_secrets_all_envs(
    db: Session,
    user_id: str,
    project_slug: str,
    tag: Optional[str] = None,
) -> Dict[str, List[Dict]]:
    """Tum ortamlar icin secret'lari export eder."""
    output: Dict[str, List[Dict]] = {}
    for env in EnvironmentEnum:
        if not has_environment_read_access(db, user_id, project_slug, env):
            continue
        if not has_environment_export_access(db, user_id, project_slug, env):
            continue
        rows = export_secrets(db, user_id, project_slug, env, tag=tag)
        if rows:
            output[env.value] = rows
    return output
