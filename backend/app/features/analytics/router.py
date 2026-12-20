from fastapi import APIRouter, Query
from .schemas import AnalyticsPrefsRequest, ClearCacheRequest, HeartbeatRequest
from .service import (
    clear_analytics_caches_service,
    delete_project_file_service,
    get_analytics_prefs,
    get_global_overview_service,
    get_project_analytics_service,
    get_telemetry_service,
    post_heartbeat_service,
    update_analytics_prefs,
)

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


@router.get("/overview")
def get_overview(force: bool = Query(default=False)):
    return get_global_overview_service(force_refresh=force)


@router.get("/project")
def get_project_analytics(path: str = Query(..., min_length=1)):
    return get_project_analytics_service(path)


@router.get("/telemetry")
def get_telemetry():
    return get_telemetry_service()


@router.post("/heartbeat")
def post_heartbeat(payload: HeartbeatRequest):
    return post_heartbeat_service(payload.project_path, payload.tool_id, payload.seconds)


@router.post("/clear-cache")
def post_clear_cache(payload: ClearCacheRequest):
    return clear_analytics_caches_service(list(payload.targets), project_path=payload.project_path)


@router.delete("/file")
def delete_file(path: str = Query(..., min_length=1)):
    return delete_project_file_service(path)


@router.get("/prefs")
def get_prefs():
    return get_analytics_prefs()


@router.put("/prefs")
def put_prefs(payload: AnalyticsPrefsRequest):
    return update_analytics_prefs(
        auto_clean_tmp_on_boot=payload.auto_clean_tmp_on_boot,
        preview_cache_cap_mb=payload.preview_cache_cap_mb,
    )
