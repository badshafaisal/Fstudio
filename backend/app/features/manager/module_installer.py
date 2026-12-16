import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading
import time
from typing import Any
import urllib.parse
import urllib.request
import uuid
from fastapi import FastAPI, HTTPException
from backend.app.core.config import ROOT_DIR, settings
from backend.app.core.database import get_app_setting, get_connection
from backend.app.core.job_queue import job_queue, terminate_subprocess
from backend.app.registry import (
    FAILED_MODULES,
    discover_installed_module_dirs,
    load_module_manifest,
    mount_module,
    unmount_module,
)
from backend.app.shared.ffmpeg_client import get_portable_env
from backend.app.shared.gpu_detect import probe_nvidia_gpu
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
    load_catalog_entries,
    refresh_remote_catalog,
    set_module_enabled_row,
    upsert_installed_module,
)
from .schemas import InstallModuleRequest, ModuleManifest, UninstallModuleRequest

_MODULE_ID_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
_TABLE_NAME_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
_CORE_TABLES = {"app_settings", "schema_migrations", "installed_modules"}
CORE_PROTECTED_PACKAGES = {
    "fastapi", "uvicorn", "python-multipart", "pydantic-settings", "watchdog",
    "huggingface-hub", "pydantic", "starlette", "anyio", "typing-extensions",
    "h11", "click", "idna", "sniffio", "certifi", "urllib3",
    "filelock", "fsspec", "packaging", "pyyaml", "tqdm", "colorama", "python-dotenv",
    "pydantic-core", "annotated-types", "httpx", "httpcore", "websockets", "watchfiles",
    "uvloop", "httptools",
}


def _norm_pkg(spec: str) -> str:
    base = re.split(r"[<>=!~;\[\s]", str(spec or "").strip(), maxsplit=1)[0]
    return base.strip().lower().replace("_", "-")


def _resolve_proxy(override: str = "") -> str:
    if override and override.strip():
        return override.strip()
    return get_app_setting("download_proxy", "").strip() or settings.download_proxy.strip()


def _uv_env(proxy: str = "") -> dict[str, str]:
    env = get_portable_env()
    env["UV_CACHE_DIR"] = str(settings.resolved_cache_dir / "uv")
    env["UV_PYTHON_INSTALL_DIR"] = str(settings.resolved_runtime_dir / "python")
    env["UV_PYTHON_PREFERENCE"] = "only-managed"
    env["UV_LINK_MODE"] = "copy"
    if proxy:
        env["HTTP_PROXY"] = proxy
        env["HTTPS_PROXY"] = proxy
    return env


def _queue_pending_cleanup(paths: list[str]) -> None:
    p = settings.pending_cleanup_file
    p.parent.mkdir(parents=True, exist_ok=True)
    existing: list[str] = []
    if p.is_file():
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(data, list):
                existing = [str(x) for x in data]
        except Exception:
            existing = []
    for raw in paths:
        if raw not in existing:
            existing.append(raw)
    p.write_text(json.dumps(existing, indent=2), encoding="utf-8")


def _safe_remove_dir(target: Path) -> bool:
    """Remove directory; if locked (e.g. Windows .dll/.pyd), queue for cleanup on next restart."""
    if not target.exists():
        return True
    try:
        shutil.rmtree(target)
        return True
    except OSError:
        _queue_pending_cleanup([str(target.resolve())])
        return False


def _run_hook(mod_dir: Path, manifest: dict[str, Any], hook_name: str) -> None:
    backend_cfg = manifest.get("backend") if isinstance(manifest.get("backend"), dict) else {}
    hooks_rel = str(backend_cfg.get("hooks") or "").strip()
    if not hooks_rel:
        return
    hooks_path = (mod_dir / hooks_rel).resolve()
    if mod_dir.resolve() not in hooks_path.parents or not hooks_path.is_file():
        return
    try:
        spec = importlib.util.spec_from_file_location(f"_fstudio_hook_{uuid.uuid4().hex[:8]}", str(hooks_path))
        if spec and spec.loader:
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            fn = getattr(mod, hook_name, None)
            if callable(fn):
                fn()
    except Exception:
        pass


def _run_uv_command(job_id: str, args: list[str], proxy: str, label: str) -> None:
    if not settings.uv_bin.is_file():
        raise RuntimeError(f"Portable uv binary missing at {settings.uv_bin}")
    cmd = [str(settings.uv_bin), *args]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=_uv_env(proxy))
    job_queue.set_proc(job_id, proc)
    tail: list[str] = []
    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            if job_queue.is_cancelled(job_id):
                terminate_subprocess(proc)
                raise RuntimeError("Cancelled")
            clean = line.strip()
            if clean:
                tail.append(clean)
                if len(tail) > 12:
                    tail.pop(0)
                job_queue.update(job_id, detail=f"{label}: {clean[:90]}")
        rc = proc.wait()
        if rc != 0:
            raise RuntimeError(f"{label} failed (exit {rc}): {' | '.join(tail[-3:])}")
    finally:
        job_queue.set_proc(job_id, None)


def _install_python_deps(job_id: str, deps: dict[str, Any], proxy: str) -> None:
    packages = [str(p).strip() for p in (deps.get("python_packages") or []) if str(p).strip()]
    if not packages or deps.get("managed_by_module"):
        return
    env_name = str(deps.get("python_env") or "core").strip()
    if env_name == "core":
        py_exe = settings.venv_python_bin if settings.venv_python_bin.is_file() else Path(sys.executable)
    elif env_name.startswith("venv-"):
        venv_dir = settings.resolved_runtime_dir / env_name
        py_exe = settings.resolve_venv_python(env_name)
        if not py_exe.is_file():
            _run_uv_command(job_id, ["venv", "--relocatable", "--python", "3.12", str(venv_dir)], proxy, f"Creating {env_name}")
    else:
        raise RuntimeError(f"Unsupported python_env '{env_name}'")
    _run_uv_command(job_id, ["pip", "install", "--python", str(py_exe), *packages], proxy, "Installing Python packages")


def _uninstall_unused_deps(job_id: str, mod_id: str, deps: dict[str, Any]) -> bool:
    """Remove unshared Python packages or isolated venv; returns True if restart is recommended."""
    restart_needed = False
    env_name = str(deps.get("python_env") or "core").strip()
    db_map = get_installed_db_map()

    if env_name.startswith("venv-"):
        other_uses = any(
            oid != mod_id and row.get("python_env") == env_name
            for oid, row in db_map.items()
        )
        if not other_uses:
            venv_dir = settings.resolved_runtime_dir / env_name
            if venv_dir.is_dir():
                job_queue.update(job_id, detail=f"Removing isolated runtime/{env_name}/...")
                if not _safe_remove_dir(venv_dir):
                    restart_needed = True
        return restart_needed

    packages = [str(p).strip() for p in (deps.get("python_packages") or []) if str(p).strip()]
    if not packages:
        return False

    still_needed = set(CORE_PROTECTED_PACKAGES)
    for oid, row in db_map.items():
        if oid == mod_id:
            continue
        for pkg in row.get("python_packages") or []:
            still_needed.add(_norm_pkg(pkg))
    for mdir in discover_installed_module_dirs():
        if mdir.name == mod_id:
            continue
        try:
            man = load_module_manifest(mdir)
            for pkg in (man.get("dependencies") or {}).get("python_packages") or []:
                still_needed.add(_norm_pkg(pkg))
        except Exception:
            continue

    to_remove = sorted({_norm_pkg(p) for p in packages} - still_needed - {""})
    if to_remove and settings.uv_bin.is_file() and settings.venv_python_bin.is_file():
        try:
            _run_uv_command(
                job_id,
                ["pip", "uninstall", "--python", str(settings.venv_python_bin), *to_remove],
                "",
                "Removing unused Python packages",
            )
        except Exception:
            restart_needed = True
    return restart_needed


def _download_zip_to(job_id: str, url: str, dest_zip: Path, expected_sha256: str, proxy: str) -> None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise RuntimeError("Module download URL must use http:// or https://")
    handlers: list[Any] = []
    if proxy:
        handlers.append(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
    opener = urllib.request.build_opener(*handlers)
    req = urllib.request.Request(url, headers={"User-Agent": f"Fstudio/{settings.core_version}"})
    hasher = hashlib.sha256()
    with opener.open(req, timeout=30) as resp, dest_zip.open("wb") as out:
        total = int(resp.headers.get("Content-Length") or 0)
        done = 0
        while True:
            if job_queue.is_cancelled(job_id):
                raise RuntimeError("Cancelled")
            chunk = resp.read(256 * 1024)
            if not chunk:
                break
            out.write(chunk)
            hasher.update(chunk)
            done += len(chunk)
            if total > 0:
                pct = 5.0 + (done / total) * 35.0
                job_queue.update(job_id, percent=round(pct, 1), detail=f"Downloading bundle ({done / (1024 * 1024):.1f} MB)...")
    if expected_sha256:
        actual = hasher.hexdigest().lower()
        if actual != expected_sha256.strip().lower():
            raise RuntimeError(f"SHA-256 mismatch! Expected {expected_sha256[:12]}..., got {actual[:12]}...")


def _locate_manifest_root(extracted_dir: Path) -> Path:
    if (extracted_dir / "module.json").is_file():
        return extracted_dir
    children = [c for c in extracted_dir.iterdir() if c.is_dir() and not c.name.startswith((".", "__MACOSX"))]
    if len(children) == 1 and (children[0] / "module.json").is_file():
        return children[0]
    raise RuntimeError("Archive does not contain a valid module.json at its root.")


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

    # If developer packed an exact matching bundle in dist_modules/<id>.zip locally, reuse it offline
    if not local_path and cat_entry and not payload.source_url.strip():
        local_dist = ROOT_DIR / "dist_modules" / f"{req_id}.zip"
        if local_dist.is_file():
            if not expected_sha or hashlib.sha256(local_dist.read_bytes()).hexdigest().lower() == expected_sha.lower():
                local_path = str(local_dist)

    if not local_path and not source_url:
        raise HTTPException(status_code=400, detail="No catalog download URL or local package provided.")

    if cat_entry:
        if cat_entry.get("requires_gpu") and not probe_nvidia_gpu().get("eligible"):
            raise HTTPException(status_code=400, detail=f"{cat_entry.get('name', req_id)} requires an NVIDIA CUDA GPU.")
        est = cat_entry.get("size_estimates_mb") or {}
        need_mb = float(est.get("code", 0)) + float(est.get("python_deps", 0))
        free_mb = shutil.disk_usage(str(ROOT_DIR)).free / (1024 * 1024)
        if need_mb > 0 and free_mb < need_mb + 100:
            raise HTTPException(status_code=400, detail=f"Not enough free disk space ({free_mb:.0f} MB free, need ~{need_mb + 100:.0f} MB).")

    title = str((cat_entry or {}).get("name") or (req_id if req_id != "__auto__" else Path(local_path).name))
    job = job_queue.create(
        MANAGER_JOB_NAMESPACE,
        {"kind": "module_install", "target_id": req_id, "title": f"Install {title}", "status": "queued", "detail": "Queued..."},
    )

    def _run() -> None:
        stage_root = settings.resolved_cache_dir / "tmp" / f"mod_stage_{job['job_id']}"
        try:
            stage_root.mkdir(parents=True, exist_ok=True)
            proxy = _resolve_proxy(payload.proxy)

            # 1. Obtain bundle
            if local_path:
                src = Path(local_path).expanduser().resolve()
                if not src.exists():
                    raise RuntimeError(f"Local path not found: {src}")
                if src.is_dir():
                    job_queue.update(job["job_id"], status="extracting", percent=20.0, detail="Staging local folder...")
                    extracted = stage_root / "src"
                    shutil.copytree(src, extracted, ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "node_modules"))
                else:
                    job_queue.update(job["job_id"], status="extracting", percent=20.0, detail=f"Extracting {src.name}...")
                    extracted = stage_root / "ext"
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
                _download_zip_to(job["job_id"], dl_url, zip_path, dl_sha, proxy)
                job_queue.update(job["job_id"], status="extracting", percent=45.0, detail="Extracting module archive...")
                extracted = stage_root / "ext"
                _safe_extract_zip(zip_path, extracted)
                source_label = "catalog" if cat_entry and not payload.source_url.strip() else "url"

            # 2. Validate manifest
            mod_src = _locate_manifest_root(extracted)
            raw_manifest = json.loads((mod_src / "module.json").read_text(encoding="utf-8"))
            validated = ModuleManifest.model_validate(raw_manifest)
            mod_id = validated.id.strip()
            if not _MODULE_ID_RE.match(mod_id):
                raise RuntimeError(f"Invalid module id '{mod_id}' in module.json.")
            if req_id != "__auto__" and req_id != mod_id:
                raise RuntimeError(f"Package id '{mod_id}' does not match requested '{req_id}'.")
            if validated.requires_gpu and not probe_nvidia_gpu().get("eligible"):
                raise RuntimeError(f"{validated.name} requires an NVIDIA CUDA GPU.")

            job_queue.update(job["job_id"], target_id=mod_id, title=f"Install {validated.name}", percent=55.0)

            # 3. Install Python dependencies (if any)
            _install_python_deps(job["job_id"], validated.dependencies or {}, proxy)

            # 4. Move into ./modules/<id>/
            job_queue.update(job["job_id"], status="installing", percent=82.0, detail=f"Placing files in modules/{mod_id}/...")
            modules_root = settings.resolved_modules_dir
            modules_root.mkdir(parents=True, exist_ok=True)
            final_dir = modules_root / mod_id
            if final_dir.exists():
                unmount_module(app, mod_id)
                shutil.rmtree(final_dir)
            shutil.move(str(mod_src), str(final_dir))

            # 5. Record in SQLite, run on_install hook, mount live
            deps = validated.dependencies or {}
            upsert_installed_module(
                mod_id=mod_id,
                name=validated.name,
                version=validated.version,
                source=source_label,
                python_env=str(deps.get("python_env") or "core"),
                python_packages=list(deps.get("python_packages") or []),
                enabled=True,
            )
            _run_hook(final_dir, raw_manifest, "on_install")
            job_queue.update(job["job_id"], percent=92.0, detail="Mounting backend routes...")
            try:
                mount_module(app, final_dir, call_startup=True)
            except Exception as mount_exc:
                FAILED_MODULES[mod_id] = str(mount_exc)
                set_module_enabled_row(mod_id, False)
                raise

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
            job_queue.update(
                job["job_id"],
                status="completed",
                percent=100.0,
                detail=f"{validated.name} v{validated.version} installed!{suffix}",
                module_id=mod_id,
            )
        except Exception as exc:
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
                _run_hook(mod_dir, manifest, "on_uninstall")
            unmount_module(app, mod_id)

            if mod_dir.is_dir():
                job_queue.update(job["job_id"], percent=35.0, detail=f"Removing modules/{mod_id}/...")
                if not _safe_remove_dir(mod_dir):
                    restart_required = True

            deps = dict(manifest.get("dependencies") or {})
            if db_row and not deps.get("python_packages"):
                deps["python_packages"] = db_row.get("python_packages") or []
                deps.setdefault("python_env", db_row.get("python_env") or "core")

            if payload.remove_python_deps:
                job_queue.update(job["job_id"], percent=55.0, detail="Cleaning unused Python packages...")
                if _uninstall_unused_deps(job["job_id"], mod_id, deps):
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
                job_queue.update(job["job_id"], percent=88.0, detail="Removing module database tables...")
                tables = [str(t) for t in (manifest.get("db_tables") or []) if _TABLE_NAME_RE.match(str(t)) and str(t) not in _CORE_TABLES]
                if tables:
                    with get_connection() as conn:
                        for tbl in tables:
                            conn.execute(f"DROP TABLE IF EXISTS {tbl}")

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
            raise HTTPException(
                status_code=500,
                detail=f"Failed to enable '{module_id}': {exc}",
            ) from exc
    else:
        unmount_module(app, module_id)
    return {"id": module_id, "enabled": enabled}


def request_clean_restart() -> dict[str, Any]:
    """Exit with code 42 so scripts/launch.py runs pending_cleanup.json and restarts the backend."""
    def _exit_soon() -> None:
        time.sleep(0.5)
        os._exit(42)

    threading.Thread(target=_exit_soon, daemon=True).start()
    return {"restarting": True, "exit_code": 42}
