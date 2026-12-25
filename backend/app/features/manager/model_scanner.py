import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from typing import Any, Callable
from fastapi import HTTPException
from backend.app.core.config import ROOT_DIR, resolve_path_value, settings
from backend.app.core.database import get_active_models_dir, get_active_projects_dir, set_app_setting
from backend.app.shared.model_resolver import (
    CHATTERBOX_REQUIRED_FILES,
    MODEL_CATEGORIES,
    MODEL_CATEGORY_IDS,
    ensure_model_category_dirs,
    is_valid_chatterbox_dir,
    is_valid_chatterbox_turbo_dir,
    is_valid_voxcpm_dir,
    is_valid_whisper_dir,
    resolve_chatterbox_local_dir,
    resolve_chatterbox_turbo_local_dir,
    resolve_whisper_model_source,
)

WEIGHT_FILE_EXTS = {
    ".safetensors", ".ckpt", ".pt", ".pth", ".bin", ".gguf", ".onnx", ".model", ".sft",
}


def load_models_catalog() -> list[dict[str, Any]]:
    catalog_file = settings.resolved_catalog_dir / "models_catalog.json"
    if not catalog_file.is_file():
        return []
    try:
        data = json.loads(catalog_file.read_text(encoding="utf-8"))
        items = data.get("models") if isinstance(data, dict) else data
        return [m for m in (items or []) if isinstance(m, dict)]
    except Exception:
        return []


def path_size_bytes(path: Path, follow_symlinks: bool = False) -> int:
    if not path.exists() and not path.is_symlink():
        return 0
    if path.is_file() or path.is_symlink():
        try:
            target = path.resolve() if follow_symlinks else path
            return target.stat().st_size if target.is_file() else 0
        except OSError:
            return 0
    total = 0
    seen: set[Path] = set()
    try:
        for root, _, files in os.walk(path):
            for fname in files:
                fp = Path(root) / fname
                try:
                    target = fp.resolve() if follow_symlinks else fp
                    if follow_symlinks:
                        if target in seen:
                            continue
                        seen.add(target)
                    total += target.stat().st_size
                except OSError:
                    pass
    except OSError:
        return 0
    return total


def _find_legacy_model_dir(cat: str, folder_name: str, repo_id: str) -> tuple[Path | None, Path | None]:
    """Return (snapshot_dir, legacy_repo_root) inside cache/hf/ if a legacy cached model exists."""
    hf_root = settings.resolved_cache_dir / "hf"
    if cat == "whisper":
        src, is_local = resolve_whisper_model_source(folder_name)
        if is_local:
            p = Path(src).resolve()
            legacy_w = (hf_root / "whisper").resolve()
            if legacy_w in p.parents:
                # Find the models--* container directly under cache/hf/whisper/
                repo_dir = p
                while repo_dir.parent != legacy_w and repo_dir.parent != repo_dir:
                    repo_dir = repo_dir.parent
                return p, repo_dir
    elif cat == "voice" and "chatterbox-turbo" in (repo_id or "").lower():
        cb = resolve_chatterbox_turbo_local_dir()
        if cb is not None:
            p = cb.resolve()
            legacy_h = (hf_root / "hub").resolve()
            if legacy_h in p.parents:
                repo_dir = legacy_h / "models--ResembleAI--chatterbox-turbo"
                return p, repo_dir if repo_dir.is_dir() else p.parent
    elif cat == "voice" and "chatterbox" in (repo_id or "").lower():
        cb = resolve_chatterbox_local_dir()
        if cb is not None:
            p = cb.resolve()
            legacy_h = (hf_root / "hub").resolve()
            if legacy_h in p.parents:
                repo_dir = legacy_h / "models--ResembleAI--chatterbox"
                return p, repo_dir if repo_dir.is_dir() else p.parent
    return None, None


def _check_folder_status(category: str, entry: Path, required_files: list[str] | None = None) -> str:
    if not entry.exists():
        return "not_installed"
    if entry.is_file():
        return "installed" if entry.suffix.lower() in WEIGHT_FILE_EXTS and entry.stat().st_size > 1024 else "incomplete"
    if required_files:
        if all((entry / rf).is_file() for rf in required_files):
            return "installed"
        return "incomplete" if any(entry.iterdir()) else "not_installed"
    if category == "whisper":
        if is_valid_whisper_dir(entry) or any(is_valid_whisper_dir(p.parent) for p in entry.rglob("model.bin")):
            return "installed"
        return "incomplete" if any(entry.iterdir()) else "not_installed"
    if category == "voice":
        if is_valid_chatterbox_dir(entry) or is_valid_chatterbox_turbo_dir(entry) or is_valid_voxcpm_dir(entry):
            return "installed"
    # Generic signature check for checkpoints, loras, vae, llm, controlnet, upscalers, custom
    has_weights = any(
        f.is_file() and f.suffix.lower() in WEIGHT_FILE_EXTS and f.stat().st_size > 1024
        for f in entry.rglob("*")
    )
    if has_weights:
        return "installed"
    return "incomplete" if any(entry.iterdir()) else "not_installed"


def scan_all_models() -> dict[str, Any]:
    """Scan ComfyUI-style models/ folder + catalog + legacy cache/hf/ and report full status."""
    models_root = ensure_model_category_dirs()
    catalog = load_models_catalog()
    items: list[dict[str, Any]] = []
    legacy_items: list[dict[str, Any]] = []
    claimed: set[tuple[str, str]] = set()

    # 1. Official catalog entries
    for entry in catalog:
        cat = str(entry.get("category") or "custom").lower()
        folder_name = str(entry.get("folder_name") or "").strip()
        if not folder_name:
            continue
        claimed.add((cat, folder_name.lower()))
        target = models_root / cat / folder_name
        req = entry.get("required_files") or None
        status = _check_folder_status(cat, target, req)
        size_b = path_size_bytes(target, follow_symlinks=True) if target.exists() else 0
        display_path = str(target) if target.exists() else ""

        if status == "not_installed":
            leg_snap, leg_repo = _find_legacy_model_dir(cat, folder_name, str(entry.get("repo_id") or ""))
            if leg_snap is not None:
                status = "legacy_cache"
                size_b = path_size_bytes(leg_snap, follow_symlinks=True)
                display_path = str(leg_snap)
                legacy_items.append(
                    {
                        "id": entry["id"],
                        "name": entry["name"],
                        "category": cat,
                        "folder_name": folder_name,
                        "snapshot_path": str(leg_snap),
                        "repo_dir": str(leg_repo) if leg_repo else "",
                        "required_files": req or [],
                        "size_bytes": size_b,
                    }
                )

        items.append(
            {
                "id": entry["id"],
                "name": entry["name"],
                "category": cat,
                "folder_name": folder_name,
                "module_id": entry.get("module_id") or "",
                "repo_id": entry.get("repo_id") or "",
                "estimated_mb": float(entry.get("estimated_mb") or 0),
                "vram_hint": entry.get("vram_hint") or "",
                "requires_token": bool(entry.get("requires_token", False)),
                "description": entry.get("description") or "",
                "status": status,
                "size_bytes": size_b,
                "path": display_path,
                "in_catalog": True,
                "is_custom": False,
            }
        )

    # 2. Manually dropped custom folders & standalone weight files (ComfyUI style!)
    for cat_meta in MODEL_CATEGORIES:
        cat = cat_meta["id"]
        cdir = models_root / cat
        if not cdir.is_dir():
            continue
        for child in sorted(cdir.iterdir(), key=lambda p: p.name.lower()):
            if child.name.startswith(".") or child.name.endswith(".tmp"):
                continue
            if (cat, child.name.lower()) in claimed:
                continue
            if child.is_file() and child.suffix.lower() not in WEIGHT_FILE_EXTS:
                continue
            st = _check_folder_status(cat, child)
            if st == "not_installed":
                continue
            items.append(
                {
                    "id": f"{cat}/{child.name}",
                    "name": child.stem if child.is_file() else child.name,
                    "category": cat,
                    "folder_name": child.name,
                    "module_id": "subtitles" if cat == "whisper" else ("voice" if cat == "voice" else ""),
                    "repo_id": "",
                    "estimated_mb": 0,
                    "vram_hint": "Local",
                    "requires_token": False,
                    "description": "Manually added / imported model file" if child.is_file() else "Manually added / imported model folder",
                    "status": st,
                    "size_bytes": path_size_bytes(child, follow_symlinks=True),
                    "path": str(child),
                    "in_catalog": False,
                    "is_custom": True,
                }
            )

    # Category counts & totals
    cat_summary: list[dict[str, Any]] = []
    for cm in MODEL_CATEGORIES:
        cid = cm["id"]
        cat_items = [it for it in items if it["category"] == cid]
        installed_items = [it for it in cat_items if it["status"] in {"installed", "legacy_cache"}]
        cat_summary.append(
            {
                **cm,
                "total_count": len(cat_items),
                "installed_count": len(installed_items),
                "size_bytes": sum(it["size_bytes"] for it in installed_items),
            }
        )

    total_models_bytes = sum(it["size_bytes"] for it in items if it["status"] == "installed")
    disk = shutil.disk_usage(str(models_root))
    return {
        "models_root": str(models_root),
        "default_models_root": str(settings.resolved_models_dir),
        "disk_free_bytes": int(disk.free),
        "disk_total_bytes": int(disk.total),
        "models_used_bytes": int(total_models_bytes),
        "categories": cat_summary,
        "items": items,
        "legacy_items": legacy_items,
        "legacy_total_bytes": sum(li["size_bytes"] for li in legacy_items),
    }


def migrate_legacy_cache_to_models(
    on_progress: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Dereference symlinks and move existing cache/hf/ models into clean portable models/ folders."""
    scan = scan_all_models()
    legacy = scan["legacy_items"]
    if not legacy:
        return {"migrated": [], "freed_bytes": 0}

    models_root = ensure_model_category_dirs()
    migrated: list[str] = []
    total_freed = 0

    for idx, item in enumerate(legacy):
        pct_base = (idx / max(1, len(legacy))) * 90.0
        if on_progress:
            on_progress(round(pct_base, 1), f"Migrating {item['name']} → models/{item['category']}/{item['folder_name']}/...")

        snap = Path(item["snapshot_path"])
        dest = models_root / item["category"] / item["folder_name"]
        tmp_dest = models_root / item["category"] / f".{item['folder_name']}.tmp"
        if tmp_dest.exists():
            shutil.rmtree(tmp_dest, ignore_errors=True)
        tmp_dest.mkdir(parents=True, exist_ok=True)

        # Copy resolving symlinks so destination contains 100% portable real files (Windows/USB safe!)
        for f in snap.iterdir():
            if f.name.startswith("."):
                continue
            real_f = f.resolve()
            if real_f.is_file():
                shutil.copy2(str(real_f), str(tmp_dest / f.name))

        req = item.get("required_files") or []
        if req and not all((tmp_dest / rf).is_file() for rf in req):
            shutil.rmtree(tmp_dest, ignore_errors=True)
            raise RuntimeError(f"Migration verification failed for {item['name']}: missing required files.")

        if dest.exists():
            shutil.rmtree(dest, ignore_errors=True)
        tmp_dest.rename(dest)

        # Remove old cache/hf repo directory safely
        repo_dir = Path(item["repo_dir"]) if item.get("repo_dir") else None
        if repo_dir and repo_dir.is_dir():
            shutil.rmtree(repo_dir, ignore_errors=True)
            total_freed += int(item["size_bytes"])
        migrated.append(item["id"])

    if on_progress:
        on_progress(100.0, f"Migrated {len(migrated)} model(s) into portable models/")
    return {"migrated": migrated, "freed_bytes": total_freed}


def set_models_root_dir(raw_path: str) -> dict[str, Any]:
    resolved = resolve_path_value(raw_path)
    try:
        ensure_model_category_dirs(resolved)
    except OSError as exc:
        raise HTTPException(status_code=400, detail=f"Cannot create/access models directory: {exc}") from exc
    set_app_setting("models_root_dir", str(resolved))
    return {"models_root": str(resolved)}


def open_folder_in_os(scope: str, category: str = "", folder_name: str = "") -> dict[str, Any]:
    if scope == "models":
        base = ensure_model_category_dirs()
        target = base
        if category and category in MODEL_CATEGORY_IDS:
            target = base / category
            if folder_name and "/" not in folder_name and "\\" not in folder_name and ".." not in folder_name:
                cand = target / folder_name
                if cand.is_dir():
                    target = cand
    elif scope == "modules":
        target = settings.resolved_modules_dir
        target.mkdir(parents=True, exist_ok=True)
    elif scope == "projects":
        target = get_active_projects_dir()
    else:
        target = ROOT_DIR

    try:
        if os.name == "nt":
            os.startfile(str(target))  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(target)])
        else:
            subprocess.Popen(["xdg-open", str(target)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not open folder: {exc}") from exc
    return {"opened": True, "path": str(target)}
