from fastapi import APIRouter, Query
from fastapi.responses import FileResponse, JSONResponse
from .proxy_service import (
    get_media_info_service,
    get_preview_file,
    get_text_snippet_service,
    get_thumbnail_file,
)

router = APIRouter(prefix="/api/files", tags=["files"])


@router.get("/preview")
def stream_preview_proxy(path: str = Query(...), auto_build: bool = Query(True)):
    return FileResponse(get_preview_file(path, auto_build=auto_build), media_type="video/mp4")


@router.get("/thumb")
def stream_thumbnail(path: str = Query(...)):
    thumb_path, mime = get_thumbnail_file(path)
    return FileResponse(
        thumb_path,
        media_type=mime,
        headers={"Cache-Control": "public, max-age=86400"},
    )


@router.get("/snippet")
def read_text_snippet(path: str = Query(...)):
    return JSONResponse(
        get_text_snippet_service(path),
        headers={"Cache-Control": "private, max-age=20"},
    )


@router.get("/media-info")
def read_media_info(path: str = Query(...)) -> dict:
    return get_media_info_service(path)
