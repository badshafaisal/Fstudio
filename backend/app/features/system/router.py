from fastapi import APIRouter
from backend.app.registry import LOADED_FEATURES
from .service import apply_git_update, get_health_info, get_update_status

router = APIRouter(prefix="/api/system", tags=["system"])


@router.get("/health")
def system_health() -> dict:
    return get_health_info(LOADED_FEATURES)


@router.get("/update-status")
def system_update_status() -> dict:
    return get_update_status()


@router.post("/update")
def system_update() -> dict:
    return apply_git_update()
