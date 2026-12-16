from pathlib import Path
from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from backend.app.core.config import settings
from backend.app.core.job_queue import job_queue
from .model_downloader import (
    MANAGER_JOB_NAMESPACE,
    delete_model_entry,
    start_import_external_model,
    start_install_catalog_model,
    start_migrate_legacy_models,
)
from .model_scanner import open_folder_in_os, scan_all_models, set_models_root_dir
from .module_catalog import list_modules_overview, refresh_remote_catalog
from .module_installer import (
    install_module_from_upload,
    request_clean_restart,
    start_install_module,
    start_uninstall_module,
    start_update_all_modules,
    toggle_module,
)
from .schemas import (
    ClearCacheRequest,
    DeleteModelRequest,
    ImportExternalModelRequest,
    InstallCatalogModelRequest,
    InstallModuleRequest,
    OpenFolderRequest,
    SetModelsDirRequest,
    ToggleModuleRequest,
    UninstallModuleRequest,
    UpdateAllModulesRequest,
)
from .storage_service import clear_caches, get_storage_summary

router = APIRouter(prefix="/api/manager", tags=["manager"])


# ── Modules (Install Tools) ────────────────────────────────────────────────────

@router.get("/modules")
def manager_list_modules() -> dict:
    return list_modules_overview()


@router.post("/modules/install")
def manager_install_module(payload: InstallModuleRequest, request: Request) -> dict:
    return start_install_module(request.app, payload)


@router.post("/modules/install-upload")
async def manager_install_module_upload(request: Request, file: UploadFile = File(...)) -> dict:
    data = await file.read()
    return install_module_from_upload(request.app, file.filename or "module.zip", data)


@router.post("/modules/uninstall")
def manager_uninstall_module(payload: UninstallModuleRequest, request: Request) -> dict:
    return start_uninstall_module(request.app, payload)


@router.post("/modules/update-all")
def manager_update_all_modules(payload: UpdateAllModulesRequest, request: Request) -> dict:
    return start_update_all_modules(request.app, force=payload.force)


@router.post("/modules/toggle")
def manager_toggle_module(payload: ToggleModuleRequest, request: Request) -> dict:
    return toggle_module(request.app, payload.module_id, payload.enabled)


@router.post("/modules/refresh-catalog")
def manager_refresh_catalog() -> dict:
    try:
        return refresh_remote_catalog()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not fetch remote catalog: {exc}") from exc


@router.get("/modules/{module_id}/asset/{asset_path:path}")
def manager_module_asset(module_id: str, asset_path: str) -> FileResponse:
    """Serve prebuilt frontend assets for an installed module (for future --prod ESM loading)."""
    base = (settings.resolved_modules_dir / module_id / "frontend").resolve()
    if settings.resolved_modules_dir.resolve() not in base.parents or not base.is_dir():
        raise HTTPException(status_code=404, detail="Module frontend not found.")
    target = (base / asset_path).resolve()
    if base not in target.parents or not target.is_file():
        raise HTTPException(status_code=404, detail="Asset not found.")
    media_type = "application/javascript" if target.suffix in {".js", ".mjs"} else None
    return FileResponse(str(target), media_type=media_type)


# ── Models (ComfyUI-style models/) ─────────────────────────────────────────────

@router.get("/models")
def manager_list_models() -> dict:
    return scan_all_models()


@router.post("/models/install")
def manager_install_model(payload: InstallCatalogModelRequest) -> dict:
    return start_install_catalog_model(payload.model_id, hf_token=payload.hf_token, proxy=payload.proxy)


@router.post("/models/import")
def manager_import_model(payload: ImportExternalModelRequest) -> dict:
    return start_import_external_model(payload)


@router.post("/models/delete")
def manager_delete_model(payload: DeleteModelRequest) -> dict:
    return delete_model_entry(payload.category, payload.folder_name)


@router.post("/models/migrate-legacy")
def manager_migrate_legacy() -> dict:
    return start_migrate_legacy_models()


@router.post("/models/directory")
def manager_set_models_dir(payload: SetModelsDirRequest) -> dict:
    return set_models_root_dir(payload.path)


# ── Storage, Folders & Jobs ────────────────────────────────────────────────────

@router.get("/storage")
def manager_storage_summary() -> dict:
    return get_storage_summary()


@router.post("/storage/clear")
def manager_clear_storage(payload: ClearCacheRequest) -> dict:
    return clear_caches(list(payload.targets))


@router.post("/open-folder")
def manager_open_folder(payload: OpenFolderRequest) -> dict:
    return open_folder_in_os(payload.scope, payload.category, payload.folder_name)


@router.get("/jobs")
def manager_list_jobs() -> dict:
    return {"jobs": job_queue.list(namespace=MANAGER_JOB_NAMESPACE)}


@router.post("/jobs/cancel/{job_id}")
def manager_cancel_job(job_id: str) -> dict:
    job = job_queue.cancel(job_id, namespace=MANAGER_JOB_NAMESPACE)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return job


@router.delete("/jobs/clear")
def manager_clear_jobs() -> dict:
    return {"removed": job_queue.clear_finished(namespace=MANAGER_JOB_NAMESPACE)}


@router.post("/restart")
def manager_restart() -> dict:
    return request_clean_restart()
