from fastapi import APIRouter

from app.api.routes import (
    audit,
    auth,
    client_errors,
    dashboard,
    exports,
    imports,
    me,
    organizations,
    project_manage,
    projects,
    search,
    service_access,
    secrets,
    users,
)


api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(me.router)
api_router.include_router(users.router)
api_router.include_router(project_manage.router)
api_router.include_router(organizations.router)
api_router.include_router(projects.router)
api_router.include_router(secrets.router)
api_router.include_router(search.router)
api_router.include_router(service_access.router)
api_router.include_router(imports.router)
api_router.include_router(exports.router)
api_router.include_router(audit.router)
api_router.include_router(client_errors.router)
api_router.include_router(dashboard.router)
