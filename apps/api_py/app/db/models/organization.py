import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Organization(Base):
    """Kiraci siniri: verinin kime ait oldugu ve (ileride) faturanin kime kesildigi.

    Her kullanici ve her proje tam olarak bir organizasyona aittir; hicbir sorgu
    bu siniri asamaz. Bireysel hesap da bir organizasyondur (tek kisilik), boylece
    bireysel ve kurumsal icin ayri kod yolu yazilmaz.

    Tek sahip (`owner_user_id`) bilincli bir sadelestirmedir: ikinci bir yonetici
    gerektiginde tek sutunla eklenir. Org sahibi yalnizca org ayarlarindan,
    uye davetinden ve proje acma/silmeden sorumludur; bir projenin ICINDE ne
    yapabildigi yine `project_members.role` ile belirlenir.
    """

    __tablename__ = "organizations"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    # users <-> organizations arasinda dairesel FK var; birini `use_alter` ile
    # kurup nullable birakmak zorundayiz (aksi halde tablo olusturma sirasi
    # cozulemez). Sahip silinirse org sahipsiz kalir, veri kaybolmaz.
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL", use_alter=True),
        nullable=True,
    )
    # Plan adi (`free` | `team`). Sinirlar kodda tanimli (`quota_policy`), veritabaninda
    # degil: plan basina limit tablosu tutmak, tek fiyat listesi olan bir urunde
    # gereksiz bir yonetim yuzeyi acardi.
    plan: Mapped[str] = mapped_column(
        String(30), nullable=False, default="free", server_default="free"
    )
    secret_write_window_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    secret_write_window_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class ResourceAdmission(Base):
    """Singleton transaction mutex; no secrets or usage counters are stored here."""

    __tablename__ = "resource_admission"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
