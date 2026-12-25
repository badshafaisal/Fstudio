from pathlib import Path
import shutil
from typing import Any
from backend.app.core.config import ROOT_DIR, settings
from backend.app.core.database import get_active_models_dir
from .model_scanner import path_size_bytes, scan_all_models


def get_storage_summary() -> dict[str, Any]:
    """Return accurate disk usage breakdown across models, modules, runtimes, and caches."""
    models_dir = get_active_models_dir()
    modules_dir = settings.resolved_modules_dir
    rt = settings.resolved_runtime_dir
    cache = settings.resolved_cache_dir

    sections = [
        {"id": "models", "label": "AI Models (models/)", "path": str(models_dir), "bytes": path_size_bytes(models_dir), "clearable": False},
        {"id": "modules", "label": "Installed Tools (modules/)", "path": str(modules_dir), "bytes": path_size_bytes(modules_dir), "clearable": False},
        {"id": "venv", "label": "Core Python Runtime (venv)", "path": str(rt / "venv"), "bytes": path_size_bytes(rt / "venv"), "clearable": False},
        {"id": "venv_tts", "label": "Voice GPU Runtime (venv-tts)", "path": str(rt / "venv-tts"), "bytes": path_size_bytes(rt / "venv-tts"), "clearable": False},
        {"id": "venv_tts_cpu", "label": "Voice Lite Runtime (venv-tts-cpu)", "path": str(rt / "venv-tts-cpu"), "bytes": path_size_bytes(rt / "venv-tts-cpu"), "clearable": False},
        {"id": "node_ffmpeg", "label": "Node.js + FFmpeg + Python", "path": str(rt), "bytes": path_size_bytes(rt / "node") + path_size_bytes(rt / "ffmpeg") + path_size_bytes(rt / "python"), "clearable": False},
        {"id": "previews", "label": "Media Previews & Thumbnails", "path": str(cache / "previews"), "bytes": path_size_bytes(cache / "previews") + path_size_bytes(cache / "thumbnails"), "clearable": True, "cache_key": "previews"},
        {"id": "voice_drafts", "label": "Voice Studio Draft Cache", "path": str(cache / "voice_drafts"), "bytes": path_size_bytes(cache / "voice_drafts"), "clearable": True, "cache_key": "voice_drafts"},
        {"id": "tmp", "label": "Temporary Files (tmp)", "path": str(cache / "tmp"), "bytes": path_size_bytes(cache / "tmp"), "clearable": True, "cache_key": "tmp"},
        {"id": "uv", "label": "Python Package Cache (uv)", "path": str(cache / "uv"), "bytes": path_size_bytes(cache / "uv"), "clearable": True, "cache_key": "uv"},
        {"id": "npm", "label": "Node Package Cache (npm)", "path": str(cache / "npm"), "bytes": path_size_bytes(cache / "npm"), "clearable": True, "cache_key": "npm"},
        {"id": "hf_legacy", "label": "Legacy HuggingFace Cache", "path": str(cache / "hf"), "bytes": path_size_bytes(cache / "hf"), "clearable": True, "cache_key": "hf_legacy"},
    ]

    # Also include any additional isolated module venvs (e.g. runtime/venv-img)
    if rt.is_dir():
        for child in sorted(rt.iterdir(), key=lambda p: p.name):
            if child.is_dir() and child.name.startswith("venv-") and child.name not in {"venv-tts", "venv-tts-cpu"}:
                sections.insert(5, {"id": child.name, "label": f"Module Runtime ({child.name})", "path": str(child), "bytes": path_size_bytes(child), "clearable": False})

    root_disk = shutil.disk_usage(str(ROOT_DIR))
    models_disk = shutil.disk_usage(str(models_dir if models_dir.exists() else ROOT_DIR))
    legacy_count = len(scan_all_models().get("legacy_items") or [])

    return {
        "root_dir": str(ROOT_DIR),
        "root_disk_free_bytes": int(root_disk.free),
        "root_disk_total_bytes": int(root_disk.total),
        "models_disk_free_bytes": int(models_disk.free),
        "models_disk_total_bytes": int(models_disk.total),
        "total_studio_bytes": sum(s["bytes"] for s in sections),
        "legacy_unmigrated_count": legacy_count,
        "sections": [s for s in sections if s["bytes"] > 0 or s["clearable"] or s["id"] in {"models", "modules"}],
    }


def _wipe_dir_contents(target: Path) -> int:
    if not target.is_dir():
        return 0
    freed = path_size_bytes(target)
    for child in target.iterdir():
        try:
            if child.is_dir() and not child.is_symlink():
                shutil.rmtree(child)
            else:
                child.unlink()
        except OSError:
            pass
    return freed


def clear_caches(targets: list[str]) -> dict[str, Any]:
    from backend.app.core.job_queue import job_queue

    cache = settings.resolved_cache_dir
    mapping = {
        "previews": cache / "previews",
        "voice_drafts": cache / "voice_drafts",
        "tmp": cache / "tmp",
        "uv": cache / "uv",
        "npm": cache / "npm",
        "hf_legacy": cache / "hf",
    }
    active_ids = {
        str(j["job_id"])
        for j in job_queue.list()
        if str(j.get("status") or "") not in {"completed", "error", "cancelled"} and j.get("job_id")
    }
    freed_total = 0
    cleared: list[str] = []
    for key in targets:
        tdir = mapping.get(key)
        if tdir is None:
            continue
        if key == "tmp" and active_ids:
            from backend.app.features.analytics.cache_cleaner import safe_wipe_tmp_dir

            freed, _ = safe_wipe_tmp_dir(tdir, active_ids)
            freed_total += freed
        elif key == "previews":
            freed_total += _wipe_dir_contents(tdir)
            freed_total += _wipe_dir_contents(cache / "thumbnails")
        else:
            freed_total += _wipe_dir_contents(tdir)
        cleared.append(key)
    return {"cleared": cleared, "freed_bytes": freed_total}
