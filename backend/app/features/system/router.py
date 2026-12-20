from fastapi import APIRouter
from pydantic import BaseModel
from backend.app.core.about import get_about_info
from backend.app.registry import LOADED_FEATURES
from .service import (
    apply_git_update,
    cancel_global_job_service,
    clear_global_finished_jobs_service,
    get_active_project_service,
    get_health_info,
    get_update_status,
    list_all_jobs_service,
    schedule_full_restart,
    set_active_project_service,
)

router = APIRouter(prefix="/api/system", tags=["system"])


class RestartRequest(BaseModel):
    reason: str = "user"


class ActiveProjectRequest(BaseModel):
    project_path: str = ""


@router.get("/health")
def system_health() -> dict:
    return get_health_info(LOADED_FEATURES)


@router.get("/active-project")
def system_get_active_project() -> dict:
    return get_active_project_service()


@router.put("/active-project")
def system_set_active_project(payload: ActiveProjectRequest) -> dict:
    return set_active_project_service(payload.project_path)


@router.get("/about")
def system_about() -> dict:
    return get_about_info()


@router.get("/update-status")
def system_update_status() -> dict:
    return get_update_status()


@router.post("/update")
def system_update() -> dict:
    return apply_git_update()


@router.post("/restart")
def system_restart(payload: RestartRequest | None = None) -> dict:
    return schedule_full_restart(payload.reason if payload else "user")


@router.get("/jobs")
def system_list_jobs() -> dict:
    return list_all_jobs_service()


@router.post("/jobs/{job_id}/cancel")
def system_cancel_job(job_id: str) -> dict:
    return cancel_global_job_service(job_id)


@router.delete("/jobs/clear")
def system_clear_finished_jobs() -> dict:
    return clear_global_finished_jobs_service()
