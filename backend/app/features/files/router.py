from fastapi import APIRouter, Query
from fastapi.responses import FileResponse
from .proxy_service import get_media_info_service, get_preview_file

router = APIRouter(prefix="/api/files", tags=["files"])


@router.get("/preview")
def stream_preview_proxy(path: str = Query(...), auto_build: bool = Query(True)):
    return FileResponse(get_preview_file(path, auto_build=auto_build), media_type="video/mp4")


@router.get("/media-info")
def read_media_info(path: str = Query(...)) -> dict:
    return get_media_info_service(path)
