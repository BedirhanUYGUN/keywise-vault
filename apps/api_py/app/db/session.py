from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker, with_loader_criteria

from app.core.config import get_settings
from app.db.models import Project, Secret


@event.listens_for(Session, "do_orm_execute")
def hide_trashed_resources(state):
    if not state.is_select or state.execution_options.get("include_trashed"):
        return
    projects = Project.__table__
    state.statement = state.statement.options(
        with_loader_criteria(Project, Project.trashed_at.is_(None), include_aliases=True),
        with_loader_criteria(
            Secret,
            lambda secret: secret.trashed_at.is_(None) & (
                select(projects.c.id)
                .where(projects.c.id == secret.project_id, projects.c.trashed_at.is_(None))
                .correlate_except(projects)
                .exists()
            ),
            include_aliases=True,
        ),
    )


settings = get_settings()

_engine_kwargs: dict = {"future": True}

if settings.DATABASE_URL.startswith("sqlite"):
    _engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    _engine_kwargs.update(
        pool_size=settings.DB_POOL_SIZE,
        max_overflow=settings.DB_MAX_OVERFLOW,
        pool_timeout=settings.DB_POOL_TIMEOUT,
        pool_recycle=settings.DB_POOL_RECYCLE,
        pool_pre_ping=settings.DB_POOL_PRE_PING,
    )

engine = create_engine(settings.DATABASE_URL, **_engine_kwargs)
SessionLocal = sessionmaker(
    bind=engine, autoflush=False, autocommit=False, expire_on_commit=False, class_=Session
)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
