from fastapi import APIRouter
from pydantic import BaseModel
from backend.app.core.about import get_about_info
from backend.app.registry import LOADED_FEATURES
from .service import apply_git_update, get_health_info, get_update_status, schedule_full_restart

router = APIRouter(prefix="/api/system", tags=["system"])


class RestartRequest(BaseModel):
    reason: str = "user"


@router.get("/health")
def system_health() -> dict:
    return get_health_info(LOADED_FEATURES)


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
