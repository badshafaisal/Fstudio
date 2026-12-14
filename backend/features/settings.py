import os
import string
from pathlib import Path
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from backend.core.config import ROOT_DIR, resolve_path_value, settings
from backend.core.database import (
    delete_app_setting,
    get_active_projects_dir,
    get_app_setting,
    set_app_setting,
)

router = APIRouter(prefix="/api/settings", tags=["settings"])


class UpdatePreferencesRequest(BaseModel):
    projects_dir: str = ""
    create_if_missing: bool = True


class CreateDirectoryRequest(BaseModel):
    parent_path: str
    name: str


def _verify_writable_directory(target: Path) -> None:
    probe = target / ".studioos_write_probe"
    try:
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
    except OSError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Directory '{target}' is not writable: {exc}",
        ) from exc


def _build_preferences_payload() -> dict:
    configured = get_app_setting("projects_root_dir", "").strip()
    active = get_active_projects_dir()
    return {
        "projects_dir": str(active),
        "projects_dir_name": active.name or str(active),
        "configured_projects_dir": configured,
        "is_custom": bool(configured),
        "default_sibling_dir": str(settings.default_sibling_projects_dir),
        "default_inside_dir": str(settings.default_inside_projects_dir),
        "studio_root": str(ROOT_DIR),
        "exists": active.is_dir(),
    }


def _get_quick_roots() -> list[dict]:
    roots: list[dict] = []
    seen: set[str] = set()

    def add_root(label: str, path: Path) -> None:
        resolved = str(path.resolve()) if path.exists() else str(path)
        if resolved in seen:
            return
        seen.add(resolved)
        roots.append({"label": label, "path": resolved})

    add_root("Beside StudioOS", ROOT_DIR.parent)
    home = Path.home()
    if home.is_dir():
        add_root("Home", home)

    if os.name == "nt":
        for letter in string.ascii_uppercase:
            drive = Path(f"{letter}:\\")
            if drive.exists():
                add_root(f"{letter}:\\", drive)
    else:
        for label, raw in [("/mnt", "/mnt"), ("/media", "/media"), ("/", "/")]:
            candidate = Path(raw)
            if candidate.is_dir():
                add_root(label, candidate)

    return roots


@router.get("/preferences")
def get_preferences() -> dict:
    return _build_preferences_payload()


@router.put("/preferences")
def update_preferences(payload: UpdatePreferencesRequest) -> dict:
    raw = (payload.projects_dir or "").strip()

    if not raw:
        delete_app_setting("projects_root_dir")
        target = get_active_projects_dir()
        if payload.create_if_missing:
            try:
                target.mkdir(parents=True, exist_ok=True)
            except OSError as exc:
                raise HTTPException(
                    status_code=400,
                    detail=f"Cannot create default projects folder '{target}': {exc}",
                ) from exc
        return _build_preferences_payload()

    target = resolve_path_value(raw)
    if target.is_file():
        raise HTTPException(status_code=400, detail="Selected path is a file, not a folder.")

    if not target.exists():
        if payload.create_if_missing:
            try:
                target.mkdir(parents=True, exist_ok=True)
            except OSError as exc:
                raise HTTPException(
                    status_code=400,
                    detail=f"Could not create directory '{target}': {exc}",
                ) from exc
        else:
            raise HTTPException(status_code=404, detail=f"Directory does not exist: {target}")

    if not target.is_dir():
        raise HTTPException(status_code=400, detail="Selected path is not a valid directory.")

    _verify_writable_directory(target)

    # Preserve relative paths (e.g. ../StudioOS_Projects) for folder portability; store resolved for absolute paths
    expanded_input = Path(raw).expanduser()
    stored_value = str(target) if expanded_input.is_absolute() else raw
    set_app_setting("projects_root_dir", stored_value)

    return _build_preferences_payload()


@router.get("/browse-dirs")
def browse_directories(
    path: str = Query(""),
    show_hidden: bool = Query(False),
) -> dict:
    raw = (path or "").strip()
    if raw:
        current = resolve_path_value(raw)
    else:
        active = get_active_projects_dir()
        current = active if active.is_dir() else (active.parent if active.parent.is_dir() else ROOT_DIR.parent)

    while not current.is_dir() and current.parent != current:
        current = current.parent

    if not current.is_dir():
        raise HTTPException(status_code=404, detail="Directory not found.")

    folders: list[dict] = []
    try:
        entries = sorted(current.iterdir(), key=lambda p: p.name.lower())
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=f"Permission denied reading '{current}'.") from exc
    except OSError as exc:
        raise HTTPException(status_code=400, detail=f"Cannot read '{current}': {exc}") from exc

    for entry in entries:
        if not show_hidden and entry.name.startswith("."):
            continue
        try:
            if entry.is_dir():
                folders.append({"name": entry.name, "path": str(entry.resolve())})
        except OSError:
            continue

    parent_path = str(current.parent) if current.parent != current else None
    return {
        "current_path": str(current),
        "parent_path": parent_path,
        "quick_roots": _get_quick_roots(),
        "folders": folders,
    }


@router.post("/create-dir")
def create_directory(payload: CreateDirectoryRequest) -> dict:
    parent = resolve_path_value(payload.parent_path)
    if not parent.is_dir():
        raise HTTPException(status_code=404, detail="Parent folder does not exist.")

    clean_name = (payload.name or "").strip()
    if not clean_name or "/" in clean_name or "\\" in clean_name or clean_name in {".", ".."}:
        raise HTTPException(status_code=400, detail="Invalid folder name.")

    target = (parent / clean_name).resolve()
    if target.parent != parent:
        raise HTTPException(status_code=400, detail="Invalid folder path.")
    if target.exists():
        raise HTTPException(status_code=409, detail="Folder already exists.")

    try:
        target.mkdir(parents=False, exist_ok=False)
    except OSError as exc:
        raise HTTPException(status_code=400, detail=f"Could not create folder: {exc}") from exc

    return {"status": "ok", "path": str(target), "name": target.name}
