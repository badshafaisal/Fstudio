from pathlib import Path
from fastapi import HTTPException
from backend.app.core.path_guard import get_projects_root, resolve_safe_path
from backend.app.shared.ffmpeg_client import ensure_preview_mp4, probe_media_info
from backend.app.shared.file_helpers import detect_media_kind


def get_preview_file(path: str, auto_build: bool = True) -> Path:
    base = get_projects_root()
    target = resolve_safe_path(path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Media file not found.")

    rel_posix = target.relative_to(base).as_posix()
    preview_file = ensure_preview_mp4(target, rel_posix, auto_build=auto_build)
    if preview_file is None:
        raise HTTPException(status_code=404, detail="No web preview proxy available for this file.")
    return preview_file


def get_media_info_service(path: str) -> dict:
    base = get_projects_root()
    target = resolve_safe_path(path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")
    info = probe_media_info(target)
    return {
        "path": target.relative_to(base).as_posix(),
        "name": target.name,
        "size": target.stat().st_size,
        "kind": detect_media_kind(target),
        **info,
    }
