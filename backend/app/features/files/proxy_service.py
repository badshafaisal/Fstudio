from pathlib import Path
from fastapi import HTTPException
from backend.app.core.path_guard import resolve_safe_path, to_project_rel
from backend.app.shared.ffmpeg_client import ensure_preview_mp4, probe_media_info
from backend.app.shared.file_helpers import detect_media_kind
from backend.app.shared.thumb_service import ensure_media_thumbnail


def get_preview_file(path: str, auto_build: bool = True) -> Path:
    target = resolve_safe_path(path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Media file not found.")

    rel_posix = to_project_rel(target)
    preview_file = ensure_preview_mp4(target, rel_posix, auto_build=auto_build)
    if preview_file is None:
        raise HTTPException(status_code=404, detail="No web preview proxy available for this file.")
    return preview_file


def get_thumbnail_file(path: str) -> tuple[Path, str]:
    target = resolve_safe_path(path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Media file not found.")

    rel_posix = to_project_rel(target)
    result = ensure_media_thumbnail(target, cache_key=f"project::{rel_posix}", preview_key=rel_posix)
    if result is None:
        raise HTTPException(status_code=404, detail="Thumbnail not available for this file.")
    return result


def get_text_snippet_service(path: str) -> dict:
    """Return a fast first-few-lines preview for .txt/.md/.srt/.json cards in Media Bin."""
    target = resolve_safe_path(path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")
    try:
        with target.open("rb") as fh:
            raw = fh.read(2048)
    except OSError as exc:
        raise HTTPException(status_code=400, detail=f"Could not read file: {exc}") from exc

    rel_posix = to_project_rel(target)
    if b"\x00" in raw:
        return {"path": rel_posix, "lines": [], "snippet": "", "words": 0}
    text = raw.decode("utf-8-sig", errors="replace")
    clean_lines = [ln.strip() for ln in text.splitlines() if ln.strip()][:5]
    snippet = "\n".join(clean_lines)[:260]
    words = len(text.split()) if text.strip() else 0
    return {
        "path": rel_posix,
        "lines": clean_lines,
        "snippet": snippet,
        "words": words,
    }


def get_media_info_service(path: str) -> dict:
    target = resolve_safe_path(path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")
    info = probe_media_info(target)
    return {
        "path": to_project_rel(target),
        "name": target.name,
        "size": target.stat().st_size,
        "kind": detect_media_kind(target),
        **info,
    }
