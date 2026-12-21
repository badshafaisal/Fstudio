import os
from pathlib import Path
import string
from fastapi import HTTPException
from backend.app.core.config import ROOT_DIR, resolve_path_value, settings
from backend.app.core.project_mounts import detect_cloud_mounts, has_rclone_installed
from backend.app.shared.gpu_detect import get_compute_preferences, resolve_effective_threads
from backend.app.shared.hardware_probe import get_cpu_cores, probe_hardware
from .repository import (
    clear_global_inbox,
    clear_projects_root,
    get_saved_global_inbox,
    get_saved_projects_root,
    resolve_active_global_inbox,
    resolve_active_projects_root,
    resolve_default_downloads,
    save_cpu_threads,
    save_global_inbox,
    save_low_priority_cpu,
    save_preferred_compute_device,
    save_projects_root,
)
from .schemas import CreateDirectoryRequest, UpdatePreferencesRequest


def _verify_writable_directory(target: Path) -> None:
    probe = target / ".fstudio_write_probe"
    try:
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
    except OSError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Directory '{target}' is not writable: {exc}",
        ) from exc


def get_preferences_payload() -> dict:
    configured = get_saved_projects_root()
    active = resolve_active_projects_root()
    configured_inbox = get_saved_global_inbox()
    active_inbox = resolve_active_global_inbox()
    default_downloads = resolve_default_downloads()
    compute = get_compute_preferences()
    return {
        "projects_dir": str(active),
        "projects_dir_name": active.name or str(active),
        "configured_projects_dir": configured,
        "is_custom": bool(configured),
        "default_sibling_dir": str(settings.default_sibling_projects_dir),
        "default_inside_dir": str(settings.default_inside_projects_dir),
        "global_inbox_dir": str(active_inbox),
        "global_inbox_name": active_inbox.name or str(active_inbox),
        "configured_global_inbox_dir": configured_inbox,
        "default_downloads_dir": str(default_downloads),
        "inbox_exists": active_inbox.is_dir(),
        "studio_root": str(ROOT_DIR),
        "exists": active.is_dir(),
        "preferred_compute_device": compute["preferred_compute_device"],
        "cpu_threads": compute["cpu_threads"],
        "effective_cpu_threads": resolve_effective_threads(compute["cpu_threads"]),
        "low_priority_cpu": compute["low_priority_cpu"],
        "hardware": probe_hardware(),
        "cloud_mounts": detect_cloud_mounts(),
        "rclone_installed": has_rclone_installed(),
    }


def update_preferences_service(payload: UpdatePreferencesRequest) -> dict:
    if payload.projects_dir is not None:
        raw = payload.projects_dir.strip()
        if not raw:
            clear_projects_root()
            target = resolve_active_projects_root()
            if payload.create_if_missing:
                try:
                    target.mkdir(parents=True, exist_ok=True)
                except OSError as exc:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Cannot create default projects folder '{target}': {exc}",
                    ) from exc
        else:
            target = resolve_path_value(raw)
            if target.is_file():
                raise HTTPException(status_code=400, detail="Selected projects path is a file, not a folder.")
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
                raise HTTPException(status_code=400, detail="Selected projects path is not a valid directory.")
            _verify_writable_directory(target)
            expanded_input = Path(raw).expanduser()
            stored_value = str(target) if expanded_input.is_absolute() else raw
            save_projects_root(stored_value)

    if payload.global_inbox_dir is not None:
        raw_inbox = payload.global_inbox_dir.strip()
        if not raw_inbox:
            clear_global_inbox()
        else:
            inbox_target = resolve_path_value(raw_inbox)
            if inbox_target.is_file():
                raise HTTPException(status_code=400, detail="Global Downloads path is a file, not a folder.")
            if not inbox_target.exists():
                if payload.create_if_missing:
                    try:
                        inbox_target.mkdir(parents=True, exist_ok=True)
                    except OSError as exc:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Could not create Global Downloads folder '{inbox_target}': {exc}",
                        ) from exc
                else:
                    raise HTTPException(status_code=404, detail=f"Folder does not exist: {inbox_target}")
            if not inbox_target.is_dir():
                raise HTTPException(status_code=400, detail="Global Downloads path is not a valid directory.")
            expanded_inbox = Path(raw_inbox).expanduser()
            stored_inbox = str(inbox_target) if expanded_inbox.is_absolute() else raw_inbox
            save_global_inbox(stored_inbox)

    if payload.preferred_compute_device is not None:
        dev = payload.preferred_compute_device.strip().lower()
        if dev not in {"auto", "cuda", "cpu"}:
            raise HTTPException(status_code=400, detail="Compute device must be 'auto', 'cuda', or 'cpu'.")
        save_preferred_compute_device(dev)

    if payload.cpu_threads is not None:
        cores = get_cpu_cores()
        threads = max(0, min(cores, int(payload.cpu_threads)))
        save_cpu_threads(threads)

    if payload.low_priority_cpu is not None:
        save_low_priority_cpu(bool(payload.low_priority_cpu))

    return get_preferences_payload()


def _get_quick_roots() -> list[dict]:
    roots: list[dict] = []
    seen: set[str] = set()

    def add_root(label: str, path: Path) -> None:
        resolved = str(path.resolve()) if path.exists() else str(path)
        if resolved in seen:
            return
        seen.add(resolved)
        roots.append({"label": label, "path": resolved})

    for m in detect_cloud_mounts():
        add_root(f"☁ {m['label']}", Path(m["path"]))

    add_root("Beside Fstudio", ROOT_DIR.parent)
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


def browse_directories_service(path: str = "", show_hidden: bool = False) -> dict:
    raw = (path or "").strip()
    if raw:
        current = resolve_path_value(raw)
    else:
        active = resolve_active_projects_root()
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


def create_directory_service(payload: CreateDirectoryRequest) -> dict:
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
