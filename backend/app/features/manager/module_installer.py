import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import threading
import time
from typing import Any
import uuid
from fastapi import FastAPI, HTTPException
from backend.app.core.config import ROOT_DIR, settings
from backend.app.core.database import get_connection, purge_module_db_records
from backend.app.core.job_queue import job_queue
from backend.app.core.lifecycle import schedule_full_restart
from backend.app.registry import FAILED_MODULES, mount_module, unmount_module
from backend.app.shared.gpu_detect import has_physical_nvidia_gpu, probe_nvidia_gpu
from .model_downloader import (
    MANAGER_JOB_NAMESPACE,
    _ACTIVE_STATUSES,
    _safe_extract_zip,
    delete_model_entry,
    start_install_catalog_model,
)
from .model_scanner import scan_all_models
from .module_catalog import (
    delete_installed_module_row,
    get_installed_db_map,
    list_modules_overview,
    load_catalog_entries,
    parse_version,
    refresh_remote_catalog,
    set_module_enabled_row,
    upsert_installed_module,
)
from .module_ops import (
    download_zip_to,
    install_python_deps,
    locate_manifest_root,
    resolve_proxy,
    run_hook,
    safe_remove_dir,
    uninstall_unused_deps,
)
from .schemas import InstallModuleRequest, ModuleManifest, UninstallModuleRequest

_MODULE_ID_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
_TABLE_NAME_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
_CORE_TABLES = {
    "app_settings",
    "schema_migrations",
    "installed_modules",
    "module_migrations",
    "module_settings",
    "module_kv_items",
}


def _check_min_core(min_core: str, name: str) -> None:
    if min_core and parse_version(min_core) > parse_version(settings.core_version):
        raise RuntimeError(
            f"{name} requires Fstudio Core v{min_core}+ (installed v{settings.core_version}). Update Core first."
        )


def _estimate_needed_mb(entry: dict[str, Any], is_update: bool) -> float:
    est = entry.get("size_estimates_mb") or {}
    need_mb = float(est.get("code", 0))
    deps = entry.get("dependencies") or {}
    env_name = str(deps.get("python_env") or "core")
    if env_name.startswith("venv-"):
        if not (settings.resolved_runtime_dir / env_name).is_dir():
            need_mb += float(est.get("python_deps", 0))
    elif not is_update:
        need_mb += float(est.get("python_deps", 0))
    return need_mb


def start_install_module(
    app: FastAPI,
    payload: InstallModuleRequest,
    *,
    cleanup_local_zip: bool = False,
) -> dict[str, Any]:
    catalog = {str(m["id"]): m for m in load_catalog_entries()}
    req_id = payload.module_id.strip()
    cat_entry = catalog.get(req_id)

    source_url = payload.source_url.strip() or str((cat_entry or {}).get("download_url") or "")
    local_path = payload.local_path.strip()
    expected_sha = str((cat_entry or {}).get("sha256") or "") if not payload.source_url.strip() else ""

    if not local_path and cat_entry and not payload.source_url.strip():
        local_dist = ROOT_DIR / "dist_modules" / f"{req_id}.zip"
        if local_dist.is_file():
            if not expected_sha or hashlib.sha256(local_dist.read_bytes()).hexdigest().lower() == expected_sha.lower():
                local_path = str(local_dist)

    if not local_path and not source_url:
        raise HTTPException(status_code=400, detail="No catalog download URL or local package provided.")

    modules_root = settings.resolved_modules_dir
    is_update = bool(req_id != "__auto__" and (modules_root / req_id).is_dir())
    if is_update and (modules_root / ".git").exists() and not payload.force:
        raise HTTPException(
            status_code=409,
            detail="modules/ is a Git developer repository. Update via Git pull, or pass force=true to overwrite locally.",
        )

    if cat_entry:
        if cat_entry.get("requires_gpu"):
            ginfo = probe_nvidia_gpu()
            if not ginfo.get("eligible"):
                hint = (
                    "Restart with run_gpu to install, or use Voice Studio Lite (CPU)."
                    if ginfo.get("reason") == "cpu_mode" and has_physical_nvidia_gpu()
                    else "Install Voice Studio Lite (CPU) instead."
                )
                raise HTTPException(
                    status_code=400,
                    detail=f"{cat_entry.get('name', req_id)} requires an NVIDIA CUDA GPU. {hint}",
                )
        min_core = str(cat_entry.get("min_core_version") or "")
        if min_core and parse_version(min_core) > parse_version(settings.core_version):
            raise HTTPException(
                status_code=400,
                detail=f"{cat_entry.get('name', req_id)} requires Fstudio Core v{min_core}+ (installed v{settings.core_version}).",
            )
        need_mb = _estimate_needed_mb(cat_entry, is_update)
        free_mb = shutil.disk_usage(str(ROOT_DIR)).free / (1024 * 1024)
        if need_mb > 0 and free_mb < need_mb + 100:
            raise HTTPException(status_code=400, detail=f"Not enough free disk space ({free_mb:.0f} MB free, need ~{need_mb + 100:.0f} MB).")

    verb = "Update" if is_update else "Install"
    title = str((cat_entry or {}).get("name") or (req_id if req_id != "__auto__" else Path(local_path).name))
    job = job_queue.create(
        MANAGER_JOB_NAMESPACE,
        {"kind": "module_install", "target_id": req_id, "title": f"{verb} {title}", "status": "queued", "detail": "Queued..."},
    )

    def _run() -> None:
        stage_root = settings.resolved_cache_dir / "tmp" / f"mod_stage_{job['job_id']}"
        backup_dir: Path | None = None
        prev_db_row: dict[str, Any] | None = None
        final_dir: Path | None = None
        try:
            stage_root.mkdir(parents=True, exist_ok=True)
            proxy = resolve_proxy(payload.proxy)

            # 1. Obtain bundle
            if local_path:
                src = Path(local_path).expanduser().resolve()
                if not src.exists():
                    raise RuntimeError(f"Local path not found: {src}")
                job_queue.update(job["job_id"], status="extracting", percent=20.0, detail=f"Extracting {src.name}...")
                extracted = stage_root / "ext"
                if src.is_dir():
                    shutil.copytree(src, extracted, ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "node_modules", ".git"))
                else:
                    _safe_extract_zip(src, extracted)
                source_label = "local"
            else:
                dl_url, dl_sha = source_url, expected_sha
                if cat_entry and not payload.source_url.strip():
                    try:
                        refresh_remote_catalog()
                        fresh = next((m for m in load_catalog_entries() if str(m.get("id")) == req_id), None)
                        if fresh and fresh.get("download_url"):
                            dl_url = str(fresh["download_url"])
                            dl_sha = str(fresh.get("sha256") or "")
                    except Exception:
                        pass
                job_queue.update(job["job_id"], status="downloading", percent=5.0, detail=f"Downloading {title}...")
                zip_path = stage_root / "bundle.zip"
                download_zip_to(job["job_id"], dl_url, zip_path, dl_sha, proxy)
                job_queue.update(job["job_id"], status="extracting", percent=45.0, detail="Extracting module archive...")
                extracted = stage_root / "ext"
                _safe_extract_zip(zip_path, extracted)
                source_label = "catalog" if cat_entry and not payload.source_url.strip() else "url"

            # 2. Validate manifest, compatibility & GPU eligibility
            mod_src = locate_manifest_root(extracted)
            raw_manifest = json.loads((mod_src / "module.json").read_text(encoding="utf-8"))
            validated = ModuleManifest.model_validate(raw_manifest)
            mod_id = validated.id.strip()
            if not _MODULE_ID_RE.match(mod_id):
                raise RuntimeError(f"Invalid module id '{mod_id}' in module.json.")
            if req_id != "__auto__" and req_id != mod_id:
                raise RuntimeError(f"Package id '{mod_id}' does not match requested '{req_id}'.")
            if validated.requires_gpu and not probe_nvidia_gpu().get("eligible"):
                raise RuntimeError(f"{validated.name} requires an NVIDIA CUDA GPU.")
            _check_min_core(validated.min_core_version, validated.name)

            modules_root.mkdir(parents=True, exist_ok=True)
            final_dir = modules_root / mod_id
            had_existing = final_dir.is_dir()
            if had_existing and (modules_root / ".git").exists() and not payload.force:
                raise RuntimeError("modules/ is a Git developer repository. Update via Git pull instead.")

            job_queue.update(job["job_id"], target_id=mod_id, title=f"{'Update' if had_existing else 'Install'} {validated.name}", percent=55.0)

            # 3. Install Python dependencies (if any)
            install_python_deps(job["job_id"], validated.dependencies or {}, proxy)

            # 4. Atomic swap with same-filesystem backup for safe rollback
            job_queue.update(job["job_id"], status="installing", percent=82.0, detail=f"Placing files in modules/{mod_id}/...")
            if had_existing:
                prev_db_row = get_installed_db_map().get(mod_id)
                unmount_module(app, mod_id)
                backup_dir = modules_root / f".{mod_id}.bak_{job['job_id']}"
                if backup_dir.exists():
                    safe_remove_dir(backup_dir)
                final_dir.rename(backup_dir)
            shutil.move(str(mod_src), str(final_dir))

            # 5. Record in SQLite, mount, run migrations + optional install_runtime & on_install hooks
            deps = validated.dependencies or {}
            upsert_installed_module(
                mod_id=mod_id,
                name=validated.name,
                version=validated.version,
                source=source_label,
                python_env=str(deps.get("python_env") or "core"),
                python_packages=list(deps.get("python_packages") or []),
                enabled=False,
            )
            run_hook(final_dir, raw_manifest, "on_install")
            job_queue.update(job["job_id"], percent=88.0, detail="Mounting backend routes...")
            try:
                record = mount_module(app, final_dir, call_startup=True)
                hooks_mod = record.get("hooks_module")
                install_rt = getattr(hooks_mod, "install_runtime", None) if hooks_mod is not None else None
                if callable(install_rt):
                    job_queue.update(job["job_id"], status="installing", percent=58.0, detail=f"Setting up {validated.name} runtime...")
                    install_rt(job_id=job["job_id"], hf_token=payload.hf_token, proxy=proxy)
            except Exception as mount_exc:
                unmount_module(app, mod_id)
                if backup_dir and backup_dir.is_dir():
                    # Roll back cleanly to previous working version!
                    safe_remove_dir(final_dir)
                    backup_dir.rename(final_dir)
                    backup_dir = None
                    if prev_db_row:
                        upsert_installed_module(
                            mod_id=mod_id,
                            name=prev_db_row["name"],
                            version=prev_db_row["version"],
                            source=prev_db_row["source"],
                            python_env=prev_db_row["python_env"],
                            python_packages=prev_db_row["python_packages"],
                            enabled=prev_db_row["enabled"],
                        )
                        if prev_db_row["enabled"]:
                            try:
                                mount_module(app, final_dir, call_startup=True)
                            except Exception:
                                pass
                    raise RuntimeError(f"Update failed and rolled back to previous version: {mount_exc}") from mount_exc
                FAILED_MODULES[mod_id] = str(mount_exc)
                set_module_enabled_row(mod_id, False)
                raise

            set_module_enabled_row(mod_id, True)
            if backup_dir and backup_dir.is_dir():
                safe_remove_dir(backup_dir)
                backup_dir = None

            # 6. Queue any optional selected models (skip already-installed)
            queued_models: list[str] = []
            if payload.install_models:
                scan = scan_all_models()
                ready_ids = {m["id"] for m in scan["items"] if m.get("status") == "installed"}
                for mid in payload.install_models:
                    if mid not in ready_ids:
                        try:
                            start_install_catalog_model(mid, hf_token=payload.hf_token, proxy=proxy)
                            queued_models.append(mid)
                        except Exception:
                            pass

            suffix = f" (+{len(queued_models)} model queued)" if queued_models else ""
            done_word = "updated" if had_existing else "installed"
            job_queue.update(
                job["job_id"],
                status="completed",
                percent=100.0,
                detail=f"{validated.name} v{validated.version} {done_word}!{suffix}",
                module_id=mod_id,
            )
        except Exception as exc:
            if backup_dir and backup_dir.is_dir() and final_dir and not final_dir.exists():
                try:
                    backup_dir.rename(final_dir)
                except OSError:
                    pass
            if job_queue.is_cancelled(job["job_id"]):
                job_queue.update(job["job_id"], status="cancelled", error="")
            else:
                job_queue.update(job["job_id"], status="error", error=str(exc), detail=str(exc))
        finally:
            shutil.rmtree(stage_root, ignore_errors=True)
            if cleanup_local_zip and local_path:
                Path(local_path).unlink(missing_ok=True)
            job_queue.finish_cleanup(job["job_id"])

    job_queue.submit(_run)
    return job


def start_update_all_modules(app: FastAPI, *, force: bool = False) -> dict[str, Any]:
    """Queue safe updates for every installed compatible module with a newer catalog version."""
    try:
        refresh_remote_catalog()
    except Exception:
        pass
    overview = list_modules_overview()
    queued: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []
    for mod in overview["modules"]:
        if not mod.get("installed") or not mod.get("update_available"):
            continue
        if mod.get("core_incompatible"):
            skipped.append({"id": mod["id"], "reason": mod.get("incompatible_reason") or "Incompatible Core version"})
            continue
        try:
            job = start_install_module(app, InstallModuleRequest(module_id=mod["id"], force=force))
            queued.append({"id": mod["id"], "job_id": job["job_id"]})
        except HTTPException as exc:
            skipped.append({"id": mod["id"], "reason": str(exc.detail)})
    return {"queued": queued, "skipped": skipped}


def install_module_from_upload(app: FastAPI, filename: str, content: bytes) -> dict[str, Any]:
    if not (filename or "").lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Only .zip module bundles are supported.")
    if len(content) > 250 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Module archive exceeds 250 MB limit.")
    tmp_dir = settings.resolved_cache_dir / "tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    tmp_zip = tmp_dir / f"upload_{uuid.uuid4().hex[:10]}.zip"
    tmp_zip.write_bytes(content)
    return start_install_module(
        app,
        InstallModuleRequest(module_id="__auto__", local_path=str(tmp_zip)),
        cleanup_local_zip=True,
    )


def start_uninstall_module(app: FastAPI, payload: UninstallModuleRequest) -> dict[str, Any]:
    mod_id = payload.module_id.strip()
    if not _MODULE_ID_RE.match(mod_id):
        raise HTTPException(status_code=400, detail="Invalid module id.")

    mod_dir = settings.resolved_modules_dir / mod_id
    db_row = get_installed_db_map().get(mod_id)
    if not mod_dir.is_dir() and db_row is None:
        raise HTTPException(status_code=404, detail=f"Module '{mod_id}' is not installed.")

    manifest: dict[str, Any] = {}
    if mod_dir.is_dir() and (mod_dir / "module.json").is_file():
        try:
            manifest = json.loads((mod_dir / "module.json").read_text(encoding="utf-8"))
        except Exception:
            manifest = {}

    job_ns = str((manifest.get("backend") or {}).get("job_namespace") or mod_id)
    for j in job_queue.list(namespace=job_ns):
        if j.get("status") in _ACTIVE_STATUSES:
            raise HTTPException(status_code=409, detail=f"Cannot uninstall '{mod_id}' while a '{job_ns}' job is running.")

    name = str(manifest.get("name") or (db_row or {}).get("name") or mod_id)
    job = job_queue.create(
        MANAGER_JOB_NAMESPACE,
        {"kind": "module_uninstall", "target_id": mod_id, "title": f"Uninstall {name}", "status": "queued", "detail": "Queued..."},
    )

    def _run() -> None:
        restart_required = False
        try:
            job_queue.update(job["job_id"], status="running", percent=15.0, detail=f"Unmounting {name}...")
            if mod_dir.is_dir():
                run_hook(mod_dir, manifest, "on_uninstall")
            unmount_module(app, mod_id)

            if mod_dir.is_dir():
                job_queue.update(job["job_id"], percent=35.0, detail=f"Removing modules/{mod_id}/...")
                if not safe_remove_dir(mod_dir):
                    restart_required = True

            deps = dict(manifest.get("dependencies") or {})
            if db_row and not deps.get("python_packages"):
                deps["python_packages"] = db_row.get("python_packages") or []
                deps.setdefault("python_env", db_row.get("python_env") or "core")

            if payload.remove_python_deps:
                job_queue.update(job["job_id"], percent=55.0, detail="Cleaning unused Python packages...")
                if uninstall_unused_deps(job["job_id"], mod_id, deps):
                    restart_required = True

            if payload.remove_models:
                job_queue.update(job["job_id"], percent=75.0, detail="Deleting associated AI models...")
                for m in manifest.get("models") or []:
                    mid = str(m.get("id") or "")
                    if "/" in mid:
                        cat, folder = mid.split("/", 1)
                        try:
                            delete_model_entry(cat, folder)
                        except HTTPException:
                            pass

            if payload.remove_data:
                job_queue.update(job["job_id"], percent=88.0, detail="Removing module database data...")
                tables = [
                    str(t)
                    for t in (manifest.get("db_tables") or [])
                    if _TABLE_NAME_RE.match(str(t)) and str(t) not in _CORE_TABLES
                ]
                if tables:
                    with get_connection() as conn:
                        for tbl in tables:
                            conn.execute(f"DROP TABLE IF EXISTS {tbl}")
                purge_module_db_records(mod_id)

            delete_installed_module_row(mod_id)
            if manifest.get("restart_on_uninstall") == "always":
                restart_required = True
            msg = f"{name} uninstalled cleanly." + (" Restart recommended to free locked files." if restart_required else "")
            job_queue.update(job["job_id"], status="completed", percent=100.0, detail=msg, restart_required=restart_required, module_id=mod_id)
        except Exception as exc:
            job_queue.update(job["job_id"], status="error", error=str(exc), detail=str(exc))
        finally:
            job_queue.finish_cleanup(job["job_id"])

    job_queue.submit(_run)
    return job


def toggle_module(app: FastAPI, module_id: str, enabled: bool) -> dict[str, Any]:
    mod_dir = settings.resolved_modules_dir / module_id
    if not mod_dir.is_dir():
        raise HTTPException(status_code=404, detail=f"Module '{module_id}' is not installed.")
    set_module_enabled_row(module_id, enabled)
    if enabled:
        try:
            mount_module(app, mod_dir, call_startup=True)
        except Exception as exc:
            set_module_enabled_row(module_id, False)
            FAILED_MODULES[module_id] = str(exc)
            raise HTTPException(status_code=500, detail=f"Failed to enable '{module_id}': {exc}") from exc
    else:
        unmount_module(app, module_id)
    return {"id": module_id, "enabled": enabled}


def request_clean_restart() -> dict[str, Any]:
    """Signal scripts/launch.py to perform a full restart (backend + frontend + launcher)."""
    return schedule_full_restart("manager")
