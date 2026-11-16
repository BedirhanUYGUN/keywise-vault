"""Plan kotalari.

**Su an hicbir sinir uygulanmiyor.** Odeme entegrasyonu yok; kimse kendi kendine
plan yukseltemedigi icin bir siniri devreye almak, urunun kendi davet akisini
kilitlemek olurdu. Sinirlar odeme yontemi eklendiginde `PLANS` icindeki iki
sayiyi doldurarak acilir; olcum, zorlama ve arayuz zaten yerinde.

Kota sinirlari **backend'de** uygulanir; arayuzde butonu gizlemek yeterli degil
cunku API dogrudan cagrilabilir (CLI, MCP, script).

Olculen iki kaynak var: organizasyondaki kullanici sayisi ve organizasyonun
sahip oldugu sir sayisi. Proje sayisi bilincli olarak olculmuyor — proje acmak
tek basina maliyet yaratmiyor ve kullaniciya anlatmasi zor bir ucuncu sinir
ekliyordu.
"""

from dataclasses import dataclass
from typing import Dict, Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import QuotaExceededAppError
from app.db.models import Organization, Project, Secret, User


# Sinirsiz'i 0 ile degil None ile ifade ediyoruz: "0 uye" ile "sinirsiz uye"
# karisirsa sessizce herkesi kilitleyen bir hata dogar.
@dataclass(frozen=True)
class PlanLimits:
    label: str
    max_members: Optional[int]
    max_secrets: Optional[int]


FREE_PLAN = "free"
TEAM_PLAN = "team"

# `None` = sinirsiz. Odeme gelene kadar iki plan da sinirsiz; ayrim ileride
# fiyatlandirma icin hazir dursun diye korunuyor.
PLANS: Dict[str, PlanLimits] = {
    FREE_PLAN: PlanLimits(label="Ücretsiz", max_members=None, max_secrets=None),
    TEAM_PLAN: PlanLimits(label="Ekip", max_members=None, max_secrets=None),
}


def limits_for(plan: Optional[str]) -> PlanLimits:
    """Bilinmeyen plan adi geldiginde ucretsiz plana duser (guvenli taraf)."""
    return PLANS.get((plan or FREE_PLAN).strip().lower(), PLANS[FREE_PLAN])


def count_members(db: Session, organization_id) -> int:
    if organization_id is None:
        return 0
    return (
        db.scalar(select(func.count(User.id)).where(User.organization_id == organization_id)) or 0
    )


def count_secrets(db: Session, organization_id) -> int:
    """Organizasyonun butun projelerindeki sir sayisi."""
    if organization_id is None:
        return 0
    return (
        db.scalar(
            select(func.count(Secret.id))
            .join(Project, Project.id == Secret.project_id)
            .where(Project.organization_id == organization_id)
            .execution_options(include_trashed=True)
        )
        or 0
    )


def plan_of(db: Session, organization_id) -> str:
    if organization_id is None:
        return FREE_PLAN
    return (
        db.scalar(select(Organization.plan).where(Organization.id == organization_id)) or FREE_PLAN
    )


class QuotaPolicy:
    """Kota kararlari tek noktada; her cagri DB uzerinden okur."""

    def __init__(self, db: Session):
        self.db = db

    def snapshot(self, organization_id) -> Dict:
        """Arayuzun gosterecegi kullanim ozeti."""
        plan = plan_of(self.db, organization_id)
        limits = limits_for(plan)
        return {
            "plan": plan,
            "planLabel": limits.label,
            "members": {
                "used": count_members(self.db, organization_id),
                "limit": limits.max_members,
            },
            "secrets": {
                "used": count_secrets(self.db, organization_id),
                "limit": limits.max_secrets,
            },
        }

    def assert_can_add_member(self, organization_id) -> None:
        limits = limits_for(plan_of(self.db, organization_id))
        if limits.max_members is None:
            return
        if count_members(self.db, organization_id) >= limits.max_members:
            raise QuotaExceededAppError(
                public_message=(
                    f"{limits.label} planında en fazla {limits.max_members} kullanıcı "
                    "olabilir. Ekip arkadaşı eklemek için planınızı yükseltin."
                )
            )

    def assert_can_add_secret(self, organization_id) -> None:
        limits = limits_for(plan_of(self.db, organization_id))
        if limits.max_secrets is None:
            return
        if count_secrets(self.db, organization_id) >= limits.max_secrets:
            raise QuotaExceededAppError(
                public_message=(
                    f"{limits.label} planında en fazla {limits.max_secrets} kayıt "
                    "saklanabilir. Yeni kayıt eklemek için planınızı yükseltin."
                )
            )
