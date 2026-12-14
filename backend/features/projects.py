import shutil
from pathlib import Path
from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from backend.core.database import get_active_projects_dir

router = APIRouter(prefix="/api/projects", tags=["projects"])

VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".avi"}
AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"}
SUBTITLE_EXTS = {".srt", ".vtt", ".ass"}
TEXT_EXTS = {".txt", ".md", ".json", ".csv", ".log"}


class CreateItemRequest(BaseModel):
    path: str
    content: str = ""


class RenameItemRequest(BaseModel):
    old_path: str
    new_name: str


def _get_projects_root() -> Path:
    root = get_active_projects_dir().resolve()
    try:
        root.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot access projects directory '{root}': {exc}",
        ) from exc
    return root


def _resolve_safe_path(rel_path: str, allow_root: bool = False) -> Path:
    """Resolve a relative path strictly inside ./projects/ to prevent directory traversal."""
    base = _get_projects_root()
    cleaned = (rel_path or "").strip().strip("/\\")

    if not cleaned:
        if allow_root:
            return base
        raise HTTPException(status_code=400, detail="Path cannot be empty.")

    target = (base / cleaned).resolve()
    if target == base:
        if allow_root:
            return base
        raise HTTPException(status_code=400, detail="Operation on projects root is not allowed.")

    if base not in target.parents:
        raise HTTPException(status_code=400, detail="Access outside projects directory is blocked.")

    return target


def _detect_kind(file_path: Path) -> str:
    ext = file_path.suffix.lower()
    if ext in VIDEO_EXTS:
        return "video"
    if ext in AUDIO_EXTS:
        return "audio"
    if ext in IMAGE_EXTS:
        return "image"
    if ext in SUBTITLE_EXTS:
        return "subtitle"
    if ext in TEXT_EXTS:
        return "text"
    return "other"


def _build_tree(directory: Path, base: Path) -> list[dict]:
    """Recursively scan folders and files using POSIX-style relative paths."""
    items: list[dict] = []
    entries = sorted(
        directory.iterdir(),
        key=lambda p: (not p.is_dir(), p.name.lower()),
    )

    for entry in entries:
        if entry.name.startswith("."):
            continue

        rel_posix = entry.relative_to(base).as_posix()
        if entry.is_dir():
            stat = entry.stat()
            items.append(
                {
                    "name": entry.name,
                    "path": rel_posix,
                    "type": "folder",
                    "modified": int(stat.st_mtime),
                    "children": _build_tree(entry, base),
                }
            )
        elif entry.is_file():
            stat = entry.stat()
            items.append(
                {
                    "name": entry.name,
                    "path": rel_posix,
                    "type": "file",
                    "kind": _detect_kind(entry),
                    "size": stat.st_size,
                    "modified": int(stat.st_mtime),
                }
            )

    return items


@router.get("/tree")
def get_projects_tree() -> dict:
    base = _get_projects_root()
    return {
        "root": str(base),
        "root_name": base.name or str(base),
        "items": _build_tree(base, base),
    }


@router.post("/folder")
def create_folder(payload: CreateItemRequest) -> dict:
    base = _get_projects_root()
    target = _resolve_safe_path(payload.path)
    if target.exists():
        raise HTTPException(status_code=409, detail="A file or folder with that name already exists.")

    target.mkdir(parents=True, exist_ok=True)
    return {"status": "ok", "path": target.relative_to(base).as_posix()}


@router.post("/file")
def create_file(payload: CreateItemRequest) -> dict:
    base = _get_projects_root()
    target = _resolve_safe_path(payload.path)
    if target.exists():
        raise HTTPException(status_code=409, detail="File already exists.")

    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(payload.content, encoding="utf-8")
    return {"status": "ok", "path": target.relative_to(base).as_posix()}


@router.post("/upload")
def upload_files(
    folder: str = Form(""),
    files: list[UploadFile] = File(...),
) -> dict:
    base = _get_projects_root()
    target_dir = _resolve_safe_path(folder, allow_root=True)
    if not target_dir.is_dir():
        raise HTTPException(status_code=404, detail="Target folder does not exist.")

    saved: list[str] = []
    for upload in files:
        raw_name = (upload.filename or "").strip()
        if not raw_name:
            continue
        safe_name = Path(raw_name.replace("\\", "/")).name.strip()
        if not safe_name or safe_name in {".", ".."} or "/" in safe_name or "\\" in safe_name:
            raise HTTPException(status_code=400, detail=f"Invalid filename: {raw_name}")

        dest = (target_dir / safe_name).resolve()
        if dest == base or base not in dest.parents or dest.parent != target_dir:
            raise HTTPException(status_code=400, detail=f"Invalid filename: {safe_name}")
        if dest.is_dir():
            raise HTTPException(status_code=409, detail=f"A folder named '{safe_name}' already exists.")

        with dest.open("wb") as buffer:
            shutil.copyfileobj(upload.file, buffer)
        saved.append(dest.relative_to(base).as_posix())

    return {"status": "ok", "uploaded": saved}


@router.patch("/rename")
def rename_item(payload: RenameItemRequest) -> dict:
    base = _get_projects_root()
    target = _resolve_safe_path(payload.old_path)
    if not target.exists():
        raise HTTPException(status_code=404, detail="Item not found.")

    clean_name = payload.new_name.strip()
    if not clean_name or "/" in clean_name or "\\" in clean_name or clean_name in {".", ".."}:
        raise HTTPException(status_code=400, detail="Invalid item name.")

    new_target = (target.parent / clean_name).resolve()
    if base not in new_target.parents:
        raise HTTPException(status_code=400, detail="Invalid target path.")
    if new_target.exists():
        raise HTTPException(status_code=409, detail="Target name already exists.")

    target.rename(new_target)
    return {"status": "ok", "path": new_target.relative_to(base).as_posix()}


@router.delete("/item")
def delete_item(path: str = Query(...)) -> dict:
    target = _resolve_safe_path(path)
    if not target.exists():
        raise HTTPException(status_code=404, detail="Item not found.")

    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink()

    return {"status": "ok", "deleted": path}


@router.get("/raw")
def read_raw_file(path: str = Query(...)):
    target = _resolve_safe_path(path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")
    return FileResponse(target)
