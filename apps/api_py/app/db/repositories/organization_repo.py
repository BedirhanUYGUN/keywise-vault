"""Organizasyon (kiraci) yardimcilari.

Kiraci siniri tek bir yerden kurulur: her kullanici bir organizasyona aittir,
her proje sahibinin organizasyonunu devralir. Sorgu filtrelerini de burada
tutuyoruz ki "org sinirini asma" kurali dagilmasin.
"""

import re
import uuid
from typing import Optional

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.db.models import AccountTypeEnum, Organization, User


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (value or "").lower()).strip("-")
    return slug[:80] or "org"


def _unique_slug(db: Session, taban: str) -> str:
    slug = _slugify(taban)
    n = 2
    while db.scalar(select(Organization.id).where(Organization.slug == slug)):
        slug = f"{_slugify(taban)}-{n}"[:100]
        n += 1
    return slug


def ensure_organization_for_user(db: Session, user: User) -> Organization:
    """Kullanicinin organizasyonunu dondurur; yoksa tek kisilik olanini acar.

    Bireysel hesap da bir organizasyondur — boylece bireysel/kurumsal icin
    ayri kod yolu olmaz, yalnizca uye sayisi degisir.
    """
    if user.organization_id:
        org = db.get(Organization, user.organization_id)
        if org:
            return org

    yerel = (user.email or "").split("@")[0]
    org = Organization(
        name=user.display_name or yerel or "Organizasyon",
        slug=_unique_slug(db, yerel or user.display_name or "org"),
        owner_user_id=user.id,
    )
    db.add(org)
    db.flush()

    user.organization_id = org.id
    db.add(user)
    db.flush()
    return org


def get_organization_id(db: Session, user_id: str) -> Optional[uuid.UUID]:
    """Kullanicinin organizasyon kimligi (yoksa None)."""
    try:
        uid = uuid.UUID(str(user_id))
    except ValueError:
        return None
    return db.scalar(select(User.organization_id).where(User.id == uid))


def is_organization_owner(db: Session, user_id: str, organization_id) -> bool:
    """Kullanici bu organizasyonun sahibi mi.

    Org sahipligi yalnizca org ayarlari, uye yonetimi ve proje acma/silme icin
    anlamlidir; bir projenin ICINDE ne yapilabildigi proje rolunden gelir.
    """
    if organization_id is None:
        return False
    try:
        uid = uuid.UUID(str(user_id))
    except ValueError:
        return False
    owner = db.scalar(select(Organization.owner_user_id).where(Organization.id == organization_id))
    return owner is not None and owner == uid


def organization_id_for_project(db: Session, project_slug: str):
    """Projenin ait oldugu organizasyon kimligi (bulunamazsa None)."""
    from app.db.models import Project
    from app.db.repositories.domain_repo import resolve_project_id

    project_id = resolve_project_id(db, project_slug)
    if project_id is None:
        return None
    return db.scalar(select(Project.organization_id).where(Project.id == project_id))


def company_admin_organization(db: Session, user_id):
    """Return the one company in which this active user has administrator access."""
    return db.scalar(company_admin_organization_query(user_id))


def company_admin_organization_query(user_id):
    return (
        select(User.organization_id)
        .join(Organization, Organization.id == User.organization_id)
        .where(
            User.id == uuid.UUID(str(user_id)),
            User.account_type == AccountTypeEnum.company,
            User.is_active.is_(True),
            or_(User.company_admin.is_(True), Organization.owner_user_id == User.id),
        )
        .correlate_except(User, Organization)
    )
