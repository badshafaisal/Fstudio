from pathlib import Path
import shutil
from fastapi import HTTPException, UploadFile
from backend.app.core.path_guard import get_projects_root, resolve_safe_path
from backend.app.shared.ffmpeg_client import preview_cache_path, remap_preview_cache
from backend.app.shared.file_helpers import detect_media_kind
from .repository import get_template, list_templates
from .schemas import (
    CreateItemRequest,
    CreateProjectRequest,
    MoveItemRequest,
    RenameItemRequest,
)


def build_tree(directory: Path, base: Path) -> list[dict]:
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
            children = build_tree(entry, base)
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
    return items


def get_tree_service() -> dict:
    base = get_projects_root()
    return {
        "root": str(base),
        "root_name": base.name or str(base),
        "items": build_tree(base, base),
    }


def get_templates_service() -> dict:
    return {"templates": list_templates()}


def create_project_service(payload: CreateProjectRequest) -> dict:
    clean_name = (payload.name or "").strip()
    if not clean_name or "/" in clean_name or "\\" in clean_name or clean_name in {".", ".."}:
        raise HTTPException(status_code=400, detail="Invalid project name.")

    template = get_template(payload.template or "youtube")
    if template is None:
        raise HTTPException(status_code=400, detail=f"Unknown project template: {payload.template}")

    base = get_projects_root()
    project_dir = resolve_safe_path(clean_name)
    if project_dir.exists():
        raise HTTPException(status_code=409, detail="A project with that name already exists.")

    project_dir.mkdir(parents=True, exist_ok=False)

    created_folders: list[str] = []
    for rel_folder in template["folders"]:
        sub = (project_dir / rel_folder).resolve()
        if project_dir not in sub.parents:
            continue
        sub.mkdir(parents=True, exist_ok=True)
        created_folders.append(sub.relative_to(base).as_posix())

    for rel_file, content in template["files"].items():
        file_target = (project_dir / rel_file).resolve()
        if project_dir not in file_target.parents:
            continue
        file_target.parent.mkdir(parents=True, exist_ok=True)
        file_target.write_text(content, encoding="utf-8")

    return {
        "status": "ok",
        "name": project_dir.name,
        "path": project_dir.relative_to(base).as_posix(),
        "template": template["id"],
        "created_folders": created_folders,
    }


def create_folder_service(payload: CreateItemRequest) -> dict:
    base = get_projects_root()
    target = resolve_safe_path(payload.path)
    if target.exists():
        raise HTTPException(status_code=409, detail="A file or folder with that name already exists.")
    target.mkdir(parents=True, exist_ok=True)
    return {"status": "ok", "path": target.relative_to(base).as_posix()}


def create_file_service(payload: CreateItemRequest) -> dict:
    base = get_projects_root()
    target = resolve_safe_path(payload.path)
    if target.exists():
        raise HTTPException(status_code=409, detail="File already exists.")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(payload.content, encoding="utf-8")
    return {"status": "ok", "path": target.relative_to(base).as_posix()}


def upload_files_service(folder: str, files: list[UploadFile]) -> dict:
    base = get_projects_root()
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
        if dest == base or base not in dest.parents or dest.parent != target_dir:
            raise HTTPException(status_code=400, detail=f"Invalid filename: {safe_name}")
        if dest.is_dir():
            raise HTTPException(status_code=409, detail=f"A folder named '{safe_name}' already exists.")

        with dest.open("wb") as buffer:
            shutil.copyfileobj(upload.file, buffer)
        saved.append(dest.relative_to(base).as_posix())

    return {"status": "ok", "uploaded": saved}


def rename_item_service(payload: RenameItemRequest) -> dict:
    base = get_projects_root()
    target = resolve_safe_path(payload.old_path)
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

    old_rel = target.relative_to(base).as_posix()
    target.rename(new_target)
    new_rel = new_target.relative_to(base).as_posix()

    if new_target.is_file() and new_target.suffix.lower() == ".mov":
        remap_preview_cache(old_rel, new_rel)

    return {"status": "ok", "path": new_rel}


def move_item_service(payload: MoveItemRequest) -> dict:
    base = get_projects_root()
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
        return {"status": "ok", "path": source.relative_to(base).as_posix()}
    if base not in new_target.parents:
        raise HTTPException(status_code=400, detail="Invalid move destination.")
    if new_target.exists():
        raise HTTPException(status_code=409, detail=f"'{source.name}' already exists in target folder.")

    old_rel = source.relative_to(base).as_posix()
    shutil.move(str(source), str(new_target))
    new_rel = new_target.relative_to(base).as_posix()

    if new_target.is_file() and new_target.suffix.lower() == ".mov":
        remap_preview_cache(old_rel, new_rel)

    return {"status": "ok", "old_path": old_rel, "path": new_rel}


def delete_item_service(path: str) -> dict:
    target = resolve_safe_path(path)
    if not target.exists():
        raise HTTPException(status_code=404, detail="Item not found.")
    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink()
    return {"status": "ok", "deleted": path}


def resolve_raw_file(path: str) -> Path:
    target = resolve_safe_path(path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")
    return target
