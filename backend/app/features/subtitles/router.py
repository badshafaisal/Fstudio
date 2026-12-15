from fastapi import APIRouter, Query
from .presets_repo import delete_preset, list_presets, save_preset
from .schemas import (
    ExportSubtitlesRequest,
    SaveDraftRequest,
    SubtitlePresetCreate,
    TranscribeRequest,
)
from .service import (
    cancel_subtitle_job,
    clear_finished_subtitle_jobs,
    get_subtitles_status,
    list_subtitle_jobs,
    load_draft_service,
    save_draft_service,
    start_export_service,
    start_transcribe_service,
)

router = APIRouter(prefix="/api/subtitles", tags=["subtitles"])


@router.get("/status")
def subtitle_status() -> dict:
    return get_subtitles_status()


@router.post("/transcribe")
def start_transcribe(payload: TranscribeRequest) -> dict:
    return start_transcribe_service(payload)


@router.post("/export")
def start_export(payload: ExportSubtitlesRequest) -> dict:
    return start_export_service(payload)


@router.get("/draft")
def get_draft(path: str = Query(...)) -> dict:
    return load_draft_service(path)


@router.put("/draft")
def put_draft(payload: SaveDraftRequest) -> dict:
    return save_draft_service(payload)


@router.get("/presets")
def get_presets() -> dict:
    return {"presets": list_presets()}


@router.post("/presets")
def create_or_update_preset(payload: SubtitlePresetCreate) -> dict:
    return save_preset(payload)


@router.delete("/presets/{preset_id}")
def remove_preset(preset_id: int) -> dict:
    return delete_preset(preset_id)


@router.get("/jobs")
def get_jobs() -> dict:
    return {"jobs": list_subtitle_jobs()}


@router.post("/cancel/{job_id}")
def cancel_job(job_id: str) -> dict:
    return cancel_subtitle_job(job_id)


@router.delete("/jobs/clear")
def clear_jobs() -> dict:
    return clear_finished_subtitle_jobs()
