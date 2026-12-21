from pathlib import Path
import shutil
from fastapi import HTTPException, UploadFile
from backend.app.core.config import resolve_path_value
from backend.app.core.path_guard import get_projects_root, resolve_safe_path, to_project_rel
from backend.app.core.project_mounts import (
    classify_storage_type,
    detect_cloud_mounts,
    has_rclone_installed,
    iter_all_project_roots,
    list_project_mounts,
    register_project_mount,
    rename_project_mount,
    unregister_project_mount,
)
from backend.app.shared.ffmpeg_client import (
    delete_preview_and_thumb_caches,
    preview_cache_path,
    remap_preview_cache,
)
from backend.app.shared.file_helpers import detect_media_kind
from .repository import get_template, list_templates
from .schemas import (
    CreateItemRequest,
    CreateProjectRequest,
    LinkProjectRequest,
    MoveItemRequest,
    RenameItemRequest,
)


def _verify_writable_dir(target: Path) -> None:
    probe = target / ".fstudio_write_probe"
    try:
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
    except OSError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Selected folder '{target}' is not writable: {exc}",
        ) from exc


def build_tree(directory: Path, project_root: Path, logical_prefix: str) -> list[dict]:
    items: list[dict] = []
    try:
        entries = sorted(
            directory.iterdir(),
            key=lambda p: (not p.is_dir(), p.name.lower()),
        )
    except OSError:
        return items

    for entry in entries:
        if entry.name.startswith(".") or entry.is_symlink():
            continue
        try:
            sub_rel = entry.relative_to(project_root).as_posix()
            rel_posix = f"{logical_prefix}/{sub_rel}" if logical_prefix else sub_rel
            if entry.is_dir():
                stat = entry.stat()
                children = build_tree(entry, project_root, logical_prefix)
                folder_size = sum(
                    int(c.get("size_bytes", c.get("size", 0)) or 0) for c in children
                )
                items.append(
                    {
                        "name": entry.name,
                        "path": rel_posix,
                        "type": "folder",
                        "size_bytes": folder_size,
                        "modified": int(stat.st_mtime),
                        "children": children,
                    }
                )
            elif entry.is_file():
                stat = entry.stat()
                kind = detect_media_kind(entry)
                item: dict = {
                    "name": entry.name,
                    "path": rel_posix,
                    "type": "file",
                    "kind": kind,
                    "size": stat.st_size,
                    "modified": int(stat.st_mtime),
                }
                if kind == "video" and entry.suffix.lower() == ".mov":
                    item["has_preview"] = preview_cache_path(rel_posix).is_file()
                items.append(item)
        except OSError:
            continue
    return items


def get_tree_service() -> dict:
    base = get_projects_root()
    project_nodes: list[dict] = []
    for entry in iter_all_project_roots():
        key = entry["key"]
        abs_dir: Path = entry["abs_path"]
        mounted = bool(entry["mounted"])
        if mounted:
            try:
                stat = abs_dir.stat()
                mtime = int(stat.st_mtime)
            except OSError:
                mtime = 0
            children = build_tree(abs_dir, abs_dir, key)
            folder_size = sum(int(c.get("size_bytes", c.get("size", 0)) or 0) for c in children)
        else:
            mtime = 0
            children = []
            folder_size = 0

        project_nodes.append(
            {
                "name": entry["name"],
                "path": key,
                "type": "folder",
                "size_bytes": folder_size,
                "modified": mtime,
                "children": children,
                "is_external": bool(entry["is_external"]),
                "storage_type": entry["storage_type"],
                "abs_path": str(abs_dir),
                "mounted": mounted,
            }
        )

    return {
        "root": str(base),
        "root_name": base.name or str(base),
        "cloud_mounts": detect_cloud_mounts(),
        "rclone_installed": has_rclone_installed(),
        "items": project_nodes,
    }


def get_templates_service() -> dict:
    return {"templates": list_templates()}


def _existing_project_keys() -> set[str]:
    return {p["key"].lower() for p in iter_all_project_roots()}


def create_project_service(payload: CreateProjectRequest) -> dict:
    clean_name = (payload.name or "").strip()
    if not clean_name or "/" in clean_name or "\\" in clean_name or clean_name in {".", ".."}:
        raise HTTPException(status_code=400, detail="Invalid project name.")

    template = get_template(payload.template or "youtube")
    if template is None:
        raise HTTPException(status_code=400, detail=f"Unknown project template: {payload.template}")

    if clean_name.lower() in _existing_project_keys():
        raise HTTPException(status_code=409, detail="A project with that name already exists.")

    default_base = get_projects_root()
    raw_parent = (payload.parent_dir or "").strip()
    is_external = False

    if raw_parent:
        parent_path = resolve_path_value(raw_parent)
        if parent_path.is_file():
            raise HTTPException(status_code=400, detail="Selected storage path is a file, not a folder.")
        try:
            parent_path.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise HTTPException(status_code=400, detail=f"Cannot create storage folder '{parent_path}': {exc}") from exc
        parent_resolved = parent_path.resolve()
        _verify_writable_dir(parent_resolved)
        is_external = parent_resolved != default_base
        project_dir = (parent_resolved / clean_name).resolve()
        if project_dir.parent != parent_resolved:
            raise HTTPException(status_code=400, detail="Invalid project name.")
    else:
        project_dir = resolve_safe_path(clean_name)

    if project_dir.exists():
        raise HTTPException(status_code=409, detail="A folder with that name already exists at that location.")

    try:
        project_dir.mkdir(parents=True, exist_ok=False)
    except OSError as exc:
        raise HTTPException(status_code=400, detail=f"Could not create project folder: {exc}") from exc

    storage_type = classify_storage_type(project_dir)
    if is_external:
        register_project_mount(clean_name, project_dir, storage_type=storage_type)

    created_folders: list[str] = []
    for rel_folder in template["folders"]:
        sub = (project_dir / rel_folder).resolve()
        if project_dir not in sub.parents:
            continue
        sub.mkdir(parents=True, exist_ok=True)
        created_folders.append(f"{clean_name}/{sub.relative_to(project_dir).as_posix()}")

    for rel_file, content in template["files"].items():
        file_target = (project_dir / rel_file).resolve()
        if project_dir not in file_target.parents:
            continue
        file_target.parent.mkdir(parents=True, exist_ok=True)
        file_target.write_text(content, encoding="utf-8")

    return {
        "status": "ok",
        "name": project_dir.name,
        "path": clean_name,
        "abs_path": str(project_dir),
        "is_external": is_external,
        "storage_type": storage_type,
        "template": template["id"],
        "created_folders": created_folders,
    }


def link_project_service(payload: LinkProjectRequest) -> dict:
    """Link an existing folder (e.g. on an rclone Google Drive mount or external drive) as a project."""
    raw = (payload.folder_path or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Folder path cannot be empty.")
    target = resolve_path_value(raw)
    if not target.is_dir():
        raise HTTPException(status_code=404, detail=f"Folder does not exist: {target}")
    resolved = target.resolve()
    default_base = get_projects_root()
    if resolved == default_base:
        raise HTTPException(status_code=400, detail="Cannot link the Projects Root folder itself.")
    if resolved.parent == default_base:
        return {
            "status": "ok",
            "name": resolved.name,
            "path": resolved.name,
            "abs_path": str(resolved),
            "is_external": False,
            "storage_type": classify_storage_type(resolved),
        }

    clean_name = resolved.name.strip()
    if not clean_name or clean_name in {".", ".."}:
        raise HTTPException(status_code=400, detail="Invalid folder name.")
    if clean_name.lower() in _existing_project_keys():
        raise HTTPException(
            status_code=409,
            detail=f"A project named '{clean_name}' already exists in Fstudio. Rename the folder first or unlink the existing one.",
        )

    _verify_writable_dir(resolved)
    rec = register_project_mount(clean_name, resolved)
    return {
        "status": "ok",
        "name": clean_name,
        "path": clean_name,
        "abs_path": rec["abs_path"],
        "is_external": True,
        "storage_type": rec["storage_type"],
    }


def unlink_project_service(path: str) -> dict:
    """Remove an external/rclone project from Fstudio without deleting any files on disk or Drive."""
    clean = (path or "").strip().strip("/\\")
    if not clean or "/" in clean:
        raise HTTPException(status_code=400, detail="Only top-level external projects can be unlinked.")
    removed = unregister_project_mount(clean)
    if not removed:
        raise HTTPException(status_code=404, detail="External project mount not found.")
    return {"status": "ok", "unlinked": clean}


def create_folder_service(payload: CreateItemRequest) -> dict:
    target = resolve_safe_path(payload.path)
    if target.exists():
        raise HTTPException(status_code=409, detail="A file or folder with that name already exists.")
    target.mkdir(parents=True, exist_ok=True)
    return {"status": "ok", "path": to_project_rel(target)}


def create_file_service(payload: CreateItemRequest) -> dict:
    target = resolve_safe_path(payload.path)
    if target.exists():
        raise HTTPException(status_code=409, detail="File already exists.")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(payload.content, encoding="utf-8")
    return {"status": "ok", "path": to_project_rel(target)}


def upload_files_service(folder: str, files: list[UploadFile]) -> dict:
    target_dir = resolve_safe_path(folder, allow_root=True)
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
        if dest.parent != target_dir:
            raise HTTPException(status_code=400, detail=f"Invalid filename: {safe_name}")
        if dest.is_dir():
            raise HTTPException(status_code=409, detail=f"A folder named '{safe_name}' already exists.")

        with dest.open("wb") as buffer:
            shutil.copyfileobj(upload.file, buffer)
        saved.append(to_project_rel(dest))

    return {"status": "ok", "uploaded": saved}


def rename_item_service(payload: RenameItemRequest) -> dict:
    clean_old = (payload.old_path or "").strip().replace("\\", "/").strip("/")
    clean_name = payload.new_name.strip()
    if not clean_name or "/" in clean_name or "\\" in clean_name or clean_name in {".", ".."}:
        raise HTTPException(status_code=400, detail="Invalid item name.")

    mounts = list_project_mounts()
    is_top_level_external = "/" not in clean_old and clean_old in mounts
    if is_top_level_external and clean_name.lower() in _existing_project_keys():
        raise HTTPException(status_code=409, detail="A project with that name already exists.")

    target = resolve_safe_path(payload.old_path)
    if not target.exists():
        raise HTTPException(status_code=404, detail="Item not found.")

    new_target = (target.parent / clean_name).resolve()
    if new_target.parent != target.parent:
        raise HTTPException(status_code=400, detail="Invalid target path.")
    if new_target.exists():
        raise HTTPException(status_code=409, detail="Target name already exists.")

    old_rel = to_project_rel(target)
    target.rename(new_target)

    if is_top_level_external:
        rename_project_mount(clean_old, clean_name, new_target)
        new_rel = clean_name
    else:
        new_rel = to_project_rel(new_target)

    if new_target.is_file() and new_target.suffix.lower() in {".mov", ".mkv", ".avi"}:
        remap_preview_cache(old_rel, new_rel)

    return {"status": "ok", "path": new_rel}


def move_item_service(payload: MoveItemRequest) -> dict:
    source = resolve_safe_path(payload.source_path)
    if not source.exists():
        raise HTTPException(status_code=404, detail="Source item not found.")

    dest_dir = resolve_safe_path(payload.target_folder, allow_root=True)
    if not dest_dir.is_dir():
        raise HTTPException(status_code=404, detail="Target folder does not exist.")

    if source.is_dir() and (dest_dir == source or source in dest_dir.parents):
        raise HTTPException(status_code=400, detail="Cannot move a folder into itself.")

    new_target = (dest_dir / source.name).resolve()
    if new_target == source:
        return {"status": "ok", "path": to_project_rel(source)}
    if new_target.parent != dest_dir:
        raise HTTPException(status_code=400, detail="Invalid move destination.")
    if new_target.exists():
        raise HTTPException(status_code=409, detail=f"'{source.name}' already exists in target folder.")

    old_rel = to_project_rel(source)
    shutil.move(str(source), str(new_target))
    new_rel = to_project_rel(new_target)

    if new_target.is_file() and new_target.suffix.lower() in {".mov", ".mkv", ".avi"}:
        remap_preview_cache(old_rel, new_rel)

    return {"status": "ok", "old_path": old_rel, "path": new_rel}


def delete_item_service(path: str) -> dict:
    clean = (path or "").strip().replace("\\", "/").strip("/")
    mounts = list_project_mounts()
    if "/" not in clean and clean in mounts:
        mp = Path(mounts[clean]["abs_path"])
        freed_cache = 0
        if mp.exists():
            freed_cache = delete_preview_and_thumb_caches(mp, clean)
            if mp.is_dir():
                shutil.rmtree(mp)
            else:
                mp.unlink()
        unregister_project_mount(clean)
        return {"status": "ok", "deleted": clean, "freed_cache_bytes": freed_cache}

    target = resolve_safe_path(path)
    if not target.exists():
        raise HTTPException(status_code=404, detail="Item not found.")
    logical_rel = to_project_rel(target)
    freed_cache = delete_preview_and_thumb_caches(target, logical_rel)
    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink()
    return {"status": "ok", "deleted": logical_rel, "freed_cache_bytes": freed_cache}


def resolve_raw_file(path: str) -> Path:
    target = resolve_safe_path(path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")
    return target
