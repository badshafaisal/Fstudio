"""Orchestrates Studio Dashboard & Project Analytics services, safe cache cleaning, and file deletion."""

from pathlib import Path
import shutil
import threading
import time
from typing import Any
from fastapi import HTTPException
from backend.app.core.config import ROOT_DIR, settings
from backend.app.core.database import get_active_projects_dir, get_app_setting, set_app_setting
from backend.app.core.job_queue import job_queue
from backend.app.core.path_guard import resolve_safe_path, to_project_rel
from backend.app.features.manager.model_scanner import path_size_bytes
from backend.app.features.manager.storage_service import clear_caches, get_storage_summary
from backend.app.shared.ffmpeg_client import delete_preview_and_thumb_caches
from .cache_cleaner import (
    clean_stale_tmp_files,
    clear_project_previews,
    enforce_preview_cache_cap,
    preview_file_for_rel,
    safe_wipe_tmp_dir,
)
from .hardware_monitor import hardware_monitor
from .storage_analyzer import analyze_all_projects, analyze_project
from .usage_repository import (
    get_global_usage_summary,
    get_project_usage_summary,
    record_heartbeat,
)

_TERMINAL_STATES = {"completed", "error", "cancelled"}
_STORAGE_CACHE_LOCK = threading.Lock()
_STORAGE_CACHE_TTL_SEC = 60.0
_STORAGE_CACHE: dict[str, Any] = {"ts": 0.0, "cache_dir": "", "data": None}


def _get_cached_studio_storage(force: bool = False) -> dict[str, Any]:
    """Cache slow runtime/venv scans for 60s while always refreshing fast clearable cache sizes."""
    cache_dir_str = str(settings.resolved_cache_dir)
    now = time.monotonic()
    with _STORAGE_CACHE_LOCK:
        cached = _STORAGE_CACHE["data"]
        fresh = (
            not force
            and cached is not None
            and _STORAGE_CACHE["cache_dir"] == cache_dir_str
            and (now - float(_STORAGE_CACHE["ts"])) < _STORAGE_CACHE_TTL_SEC
        )
    if not fresh:
        summary = get_storage_summary()
        with _STORAGE_CACHE_LOCK:
            _STORAGE_CACHE.update({"ts": time.monotonic(), "cache_dir": cache_dir_str, "data": summary})
        return summary

    # Recompute only lightweight cache dirs & drive free space so UI stays 100% live & instant
    cache = settings.resolved_cache_dir
    cache_paths = {
        "previews": cache / "previews",
        "voice_drafts": cache / "voice_drafts",
        "tmp": cache / "tmp",
        "uv": cache / "uv",
        "npm": cache / "npm",
        "hf_legacy": cache / "hf",
    }
    updated_sections: list[dict[str, Any]] = []
    for sec in cached.get("sections") or []:
        copy_sec = dict(sec)
        ck = copy_sec.get("cache_key")
        if ck == "previews":
            copy_sec["bytes"] = path_size_bytes(cache / "previews") + path_size_bytes(cache / "thumbnails")
        elif ck in cache_paths:
            copy_sec["bytes"] = path_size_bytes(cache_paths[ck])
        updated_sections.append(copy_sec)
    root_disk = shutil.disk_usage(str(ROOT_DIR))
    return {
        **cached,
        "root_disk_free_bytes": int(root_disk.free),
        "root_disk_total_bytes": int(root_disk.total),
        "total_studio_bytes": sum(int(s.get("bytes") or 0) for s in updated_sections),
        "sections": updated_sections,
    }


def _invalidate_storage_cache() -> None:
    with _STORAGE_CACHE_LOCK:
        _STORAGE_CACHE["ts"] = 0.0
        _STORAGE_CACHE["data"] = None


def _active_job_ids() -> set[str]:
    return {
        str(j["job_id"])
        for j in job_queue.list()
        if str(j.get("status") or "") not in _TERMINAL_STATES and j.get("job_id")
    }


def get_analytics_prefs() -> dict[str, Any]:
    raw_clean = get_app_setting("analytics.auto_clean_tmp_on_boot", "1").strip().lower()
    auto_clean = raw_clean not in {"0", "false", "no", "off"}
    raw_cap = get_app_setting("analytics.preview_cache_cap_mb", "0").strip()
    try:
        cap_mb = max(0, min(20480, int(raw_cap)))
    except ValueError:
        cap_mb = 0
    return {
        "auto_clean_tmp_on_boot": auto_clean,
        "preview_cache_cap_mb": cap_mb,
    }


def update_analytics_prefs(
    auto_clean_tmp_on_boot: bool | None = None,
    preview_cache_cap_mb: int | None = None,
) -> dict[str, Any]:
    if auto_clean_tmp_on_boot is not None:
        set_app_setting("analytics.auto_clean_tmp_on_boot", "1" if auto_clean_tmp_on_boot else "0")
    if preview_cache_cap_mb is not None:
        cap = max(0, min(20480, int(preview_cache_cap_mb)))
        set_app_setting("analytics.preview_cache_cap_mb", str(cap))
        if cap > 0:
            enforce_preview_cache_cap(cap)
    return get_analytics_prefs()


def run_startup_hygiene() -> None:
    """Safely prune orphaned cache/tmp & old un-finalized voice drafts, and enforce optional preview cache cap on boot."""
    try:
        prefs = get_analytics_prefs()
        if prefs["auto_clean_tmp_on_boot"]:
            safe_wipe_tmp_dir(settings.resolved_cache_dir / "tmp", active_ids=set())
            safe_wipe_tmp_dir(settings.resolved_cache_dir / "voice_drafts", active_ids=set())
        if prefs["preview_cache_cap_mb"] > 0:
            enforce_preview_cache_cap(int(prefs["preview_cache_cap_mb"]))
    except Exception:
        pass


def get_global_overview_service(force_refresh: bool = False) -> dict[str, Any]:
    projects_data = analyze_all_projects(top_n=10)
    studio_storage = _get_cached_studio_storage(force=force_refresh)
    usage = get_global_usage_summary(days=7)
    prefs = get_analytics_prefs()

    proj_dir = get_active_projects_dir()
    disk_target = proj_dir if proj_dir.exists() else ROOT_DIR
    proj_disk = shutil.disk_usage(str(disk_target))

    sections = studio_storage.get("sections") or []
    cache_items: list[dict[str, Any]] = []
    for s in sections:
        if s.get("clearable"):
            cache_items.append({
                "key": s["cache_key"],
                "label": s["label"],
                "path": s["path"],
                "bytes": int(s["bytes"]),
                "safe_auto": s["cache_key"] != "hf_legacy",
                "warning": (
                    f"{studio_storage.get('legacy_unmigrated_count', 0)} unmigrated model(s) — migrate in Studio Manager before clearing."
                    if s["cache_key"] == "hf_legacy" and studio_storage.get("legacy_unmigrated_count", 0) > 0
                    else ""
                ),
            })

    stale_info = projects_data["stale_tmp"]
    cache_items.append({
        "key": "stale_tmp",
        "label": "Stale Project Temp Files (.tmp/.part)",
        "path": projects_data["projects_root"],
        "bytes": int(stale_info["bytes"]),
        "count": int(stale_info["count"]),
        "safe_auto": True,
        "warning": "",
    })

    safe_reclaimable_bytes = sum(c["bytes"] for c in cache_items if c["safe_auto"])
    total_disk = int(proj_disk.total)
    free_disk = int(proj_disk.free)
    used_disk = max(0, total_disk - free_disk)

    return {
        "disk": {
            "projects_drive_free_bytes": free_disk,
            "projects_drive_total_bytes": total_disk,
            "projects_drive_used_bytes": used_disk,
            "projects_drive_used_pct": round((used_disk / max(1, total_disk)) * 100.0, 1),
            "root_drive_free_bytes": int(studio_storage["root_disk_free_bytes"]),
            "root_drive_total_bytes": int(studio_storage["root_disk_total_bytes"]),
            "low_disk": free_disk < (2 * 1024 ** 3),
            "warn_disk": free_disk < (5 * 1024 ** 3),
        },
        "studio_storage": {
            "total_bytes": int(studio_storage["total_studio_bytes"]),
            "legacy_unmigrated_count": int(studio_storage["legacy_unmigrated_count"]),
            "sections": [s for s in sections if not s.get("clearable")],
        },
        "projects": projects_data,
        "caches": {
            "safe_reclaimable_bytes": safe_reclaimable_bytes,
            "items": cache_items,
        },
        "usage": usage,
        "prefs": prefs,
    }


def get_project_analytics_service(project_path: str) -> dict[str, Any]:
    storage = analyze_project(project_path, top_n=15)
    usage = get_project_usage_summary(storage["project_path"], days=7)
    return {
        "storage": storage,
        "usage": usage,
    }


def get_telemetry_service() -> dict[str, Any]:
    snap = hardware_monitor.sample()
    active_jobs = [
        {
            "job_id": j["job_id"],
            "namespace": j.get("namespace", ""),
            "title": str(j.get("title") or j.get("filename") or j.get("job_id")),
            "status": str(j.get("status") or ""),
            "percent": round(float(j.get("percent") or 0.0), 1),
        }
        for j in job_queue.list()
        if str(j.get("status") or "") not in _TERMINAL_STATES
    ]
    snap["active_jobs"] = active_jobs
    snap["active_job_count"] = len(active_jobs)
    return snap


def post_heartbeat_service(project_path: str, tool_id: str, seconds: int) -> dict[str, Any]:
    return record_heartbeat(project_path, tool_id, seconds)


def clear_analytics_caches_service(targets: list[str], project_path: str = "") -> dict[str, Any]:
    if not targets:
        return {"cleared": [], "freed_bytes": 0, "skipped_active": 0}

    active_ids = _active_job_ids()
    freed_total = 0
    cleared: list[str] = []
    skipped_active = 0
    standard_targets: list[str] = []

    for key in targets:
        if key == "tmp":
            freed, skipped = safe_wipe_tmp_dir(settings.resolved_cache_dir / "tmp", active_ids)
            freed_total += freed
            skipped_active += skipped
            cleared.append("tmp")
        elif key == "stale_tmp":
            res = clean_stale_tmp_files(project_rel_path=project_path, active_job_ids=active_ids)
            freed_total += int(res["freed_bytes"])
            cleared.append("stale_tmp")
        elif key == "project_previews":
            if not project_path.strip():
                raise HTTPException(status_code=400, detail="project_path is required for project_previews cleanup.")
            res = clear_project_previews(project_path)
            freed_total += int(res["freed_bytes"])
            cleared.append("project_previews")
        elif key in {"previews", "uv", "npm", "hf_legacy"}:
            standard_targets.append(key)

    if standard_targets:
        res = clear_caches(standard_targets)
        freed_total += int(res.get("freed_bytes") or 0)
        cleared.extend(res.get("cleared") or [])

    if "hf_legacy" in cleared:
        _invalidate_storage_cache()

    return {
        "status": "ok",
        "cleared": cleared,
        "freed_bytes": freed_total,
        "skipped_active": skipped_active,
    }


def delete_project_file_service(rel_path: str) -> dict[str, Any]:
    """Safely delete a single file inside projects root (plus its proxy cache if any)."""
    target = resolve_safe_path(rel_path)
    if not target.exists():
        raise HTTPException(status_code=404, detail="File not found.")
    if not target.is_file():
        raise HTTPException(status_code=400, detail="Only individual files can be deleted from Storage Analytics.")

    freed = int(target.stat().st_size)
    clean_rel = to_project_rel(target)
    freed += delete_preview_and_thumb_caches(target, clean_rel)
    target.unlink()

    return {"status": "ok", "deleted": clean_rel, "freed_bytes": freed}
