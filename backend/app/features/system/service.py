import os
from pathlib import Path
import shutil
import subprocess
import sys
import threading
from fastapi import HTTPException
from backend.app.core.about import ABOUT_META
from backend.app.core.config import ROOT_DIR, settings
from backend.app.core.database import (
    get_active_projects_dir,
    get_app_setting,
    get_db_path,
    get_schema_version,
    init_db,
    set_app_setting,
)
from backend.app.core.job_queue import job_queue
from backend.app.core.lifecycle import BOOT_ID, is_managed_launcher, schedule_full_restart
from backend.app.core.project_mounts import iter_all_project_roots
from backend.app.shared.gpu_detect import active_compute_device, probe_nvidia_gpu

_GIT_LOCK = threading.Lock()
_ACTIVE_PROJECT_LOCK = threading.Lock()
_ACTIVE_PROJECT_STATE: dict[str, object] = {"path": None, "updated_at": 0.0}
_TERMINAL_JOB_STATES = {"completed", "error", "cancelled"}
_NAMESPACE_META = {
    "downloader": ("downloader", "URL Downloader"),
    "tools": ("video_to_audio", "Video Tools"),
    "video_to_audio": ("video_to_audio", "Video Tools"),
    "image_tools": ("image_tools", "Image Tools"),
    "subtitles": ("subtitles", "Subtitle Studio"),
    "voice": ("voice", "Voice Studio Pro"),
    "voice_lite": ("voice_lite", "Voice Studio Lite"),
    "voxcpm2": ("voxcpm2", "VoxCPM2 Studio"),
    "manager": ("manager", "Studio Manager"),
}


def _run_git(args: list[str], timeout: int = 20) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        cwd=str(ROOT_DIR),
        capture_output=True,
        text=True,
        timeout=timeout,
    )


def _build_portable_tool_env() -> dict[str, str]:
    env = os.environ.copy()
    cache_dir = settings.resolved_cache_dir
    tmp_dir = cache_dir / "tmp"
    uv_cache = cache_dir / "uv"
    npm_cache = cache_dir / "npm"
    for directory in (tmp_dir, uv_cache, npm_cache):
        directory.mkdir(parents=True, exist_ok=True)

    env["UV_CACHE_DIR"] = str(uv_cache)
    env["UV_PYTHON_INSTALL_DIR"] = str(settings.resolved_runtime_dir / "python")
    env["TMPDIR"] = str(tmp_dir)
    env["TMP"] = str(tmp_dir)
    env["TEMP"] = str(tmp_dir)
    env["npm_config_cache"] = str(npm_cache)

    extra_bins: list[str] = []
    if settings.node_bin_dir.is_dir():
        extra_bins.append(str(settings.node_bin_dir))
    ffmpeg_dir = settings.resolved_runtime_dir / "ffmpeg"
    if ffmpeg_dir.is_dir():
        extra_bins.append(str(ffmpeg_dir))
    if extra_bins:
        env["PATH"] = f"{os.pathsep.join(extra_bins)}{os.pathsep}{env.get('PATH', '')}"

    return env


def get_active_project_service() -> dict:
    """Return the project currently open in Fstudio (validated across default & external/rclone mounts)."""
    with _ACTIVE_PROJECT_LOCK:
        cached = _ACTIVE_PROJECT_STATE["path"]
        updated_at = float(_ACTIVE_PROJECT_STATE["updated_at"] or 0.0)
    raw = str(cached) if cached is not None else get_app_setting("active_project_path", "").strip()
    clean = raw.strip().replace("\\", "/").strip("/")
    if "/" in clean:
        clean = clean.split("/", 1)[0]
    if clean:
        valid_keys = {p["key"] for p in iter_all_project_roots() if p.get("mounted")}
        if clean not in valid_keys:
            clean = ""
    return {
        "project_path": clean,
        "project_name": clean,
        "updated_at": updated_at,
    }


def set_active_project_service(project_path: str) -> dict:
    """Record the currently open Fstudio project so Companion extension stays strictly synced."""
    import time

    clean = (project_path or "").strip().replace("\\", "/").strip("/")
    if "/" in clean:
        clean = clean.split("/", 1)[0]
    if clean:
        valid_keys = {p["key"] for p in iter_all_project_roots() if p.get("mounted")}
        if clean not in valid_keys:
            raise HTTPException(status_code=404, detail=f"Project '{clean}' not found.")
    now = time.time()
    with _ACTIVE_PROJECT_LOCK:
        _ACTIVE_PROJECT_STATE["path"] = clean
        _ACTIVE_PROJECT_STATE["updated_at"] = now
    try:
        set_app_setting("active_project_path", clean)
    except Exception:
        pass
    return {
        "project_path": clean,
        "project_name": clean,
        "updated_at": now,
    }


def get_health_info(loaded_features: list[str]) -> dict:
    gpu = probe_nvidia_gpu()
    active_proj = get_active_project_service()
    return {
        "status": "ok",
        "boot_id": BOOT_ID,
        "can_restart": is_managed_launcher(),
        "core_version": settings.core_version,
        "author": str(ABOUT_META["author"]),
        "github_url": str(ABOUT_META["github_url"]),
        "compute_device": active_compute_device(),
        "configured_compute_device": settings.compute_device,
        "cuda_devices": int(gpu.get("cuda_devices", 0)),
        "gpu_name": str(gpu.get("gpu_name", "")),
        "root_dir": str(ROOT_DIR),
        "database_ready": get_db_path().is_file(),
        "schema_version": get_schema_version(),
        "active_project": active_proj["project_path"],
        "loaded_features": loaded_features,
    }


def get_update_status() -> dict:
    if not shutil.which("git"):
        return {
            "git_available": False,
            "branch": "",
            "current_commit": "no-git",
            "remote_configured": False,
            "behind_count": 0,
            "dirty": False,
            "update_available": False,
            "fetch_error": "Git is not installed.",
        }

    try:
        inside = _run_git(["rev-parse", "--is-inside-work-tree"], timeout=10)
    except Exception as exc:
        return {
            "git_available": True,
            "branch": "",
            "current_commit": "unknown",
            "remote_configured": False,
            "behind_count": 0,
            "dirty": False,
            "update_available": False,
            "fetch_error": str(exc),
        }

    if inside.returncode != 0 or inside.stdout.strip().lower() != "true":
        return {
            "git_available": True,
            "branch": "",
            "current_commit": "non-git",
            "remote_configured": False,
            "behind_count": 0,
            "dirty": False,
            "update_available": False,
            "fetch_error": None,
        }

    branch_res = _run_git(["symbolic-ref", "--short", "HEAD"], timeout=10)
    branch = branch_res.stdout.strip() if branch_res.returncode == 0 else "HEAD"

    commit_res = _run_git(["rev-parse", "--short", "HEAD"], timeout=10)
    has_commit = commit_res.returncode == 0
    current_commit = commit_res.stdout.strip() if has_commit else "uncommitted"

    status_res = _run_git(["status", "--porcelain"], timeout=10)
    dirty = bool(status_res.returncode == 0 and status_res.stdout.strip())

    remote_res = _run_git(["remote", "get-url", "origin"], timeout=10)
    remote_configured = remote_res.returncode == 0 and bool(remote_res.stdout.strip())

    if not has_commit or not remote_configured:
        return {
            "git_available": True,
            "branch": branch,
            "current_commit": current_commit,
            "remote_configured": False,
            "behind_count": 0,
            "dirty": dirty,
            "update_available": False,
            "fetch_error": None,
        }

    fetch_error: str | None = None
    try:
        with _GIT_LOCK:
            fetch_res = _run_git(["fetch", "--quiet", "origin"], timeout=20)
        if fetch_res.returncode != 0:
            fetch_error = (fetch_res.stderr or fetch_res.stdout).strip() or "Failed to fetch origin."
    except subprocess.TimeoutExpired:
        fetch_error = "Timed out checking remote updates."
    except Exception as exc:
        fetch_error = str(exc)

    upstream = ""
    upstream_res = _run_git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], timeout=10)
    if upstream_res.returncode == 0 and upstream_res.stdout.strip():
        upstream = upstream_res.stdout.strip()
    elif branch and branch != "HEAD":
        candidate = f"origin/{branch}"
        verify_res = _run_git(["rev-parse", "--verify", candidate], timeout=10)
        if verify_res.returncode == 0:
            upstream = candidate

    behind_count = 0
    pending_commits: list[dict[str, str]] = []
    if upstream:
        count_res = _run_git(["rev-list", "--count", f"HEAD..{upstream}"], timeout=10)
        if count_res.returncode == 0:
            try:
                behind_count = int(count_res.stdout.strip())
            except ValueError:
                behind_count = 0
        if behind_count > 0:
            log_res = _run_git(["log", "--max-count=15", "--format=%h\t%s", f"HEAD..{upstream}"], timeout=10)
            if log_res.returncode == 0:
                for line in log_res.stdout.splitlines():
                    if "\t" in line:
                        chash, subj = line.split("\t", 1)
                        pending_commits.append({"hash": chash.strip(), "subject": subj.strip()})

    return {
        "git_available": True,
        "core_version": settings.core_version,
        "branch": branch,
        "current_commit": current_commit,
        "remote_configured": True,
        "behind_count": behind_count,
        "pending_commits": pending_commits,
        "dirty": dirty,
        "update_available": behind_count > 0,
        "fetch_error": fetch_error,
    }


def apply_git_update() -> dict:
    if not shutil.which("git"):
        raise HTTPException(status_code=400, detail="Git is not installed on this machine.")

    inside = _run_git(["rev-parse", "--is-inside-work-tree"], timeout=10)
    if inside.returncode != 0 or inside.stdout.strip().lower() != "true":
        raise HTTPException(status_code=400, detail="This Fstudio folder is not a Git repository.")

    head_res = _run_git(["rev-parse", "HEAD"], timeout=10)
    if head_res.returncode != 0:
        raise HTTPException(status_code=400, detail="Repository has no commits yet.")
    old_head = head_res.stdout.strip()

    remote_res = _run_git(["remote", "get-url", "origin"], timeout=10)
    if remote_res.returncode != 0 or not remote_res.stdout.strip():
        raise HTTPException(status_code=400, detail="No Git remote 'origin' is configured.")

    dirty_res = _run_git(["status", "--porcelain", "--untracked-files=no"], timeout=10)
    if dirty_res.returncode == 0 and dirty_res.stdout.strip():
        dirty_files = [ln[3:].strip().strip('"') for ln in dirty_res.stdout.splitlines() if len(ln) > 3]
        if dirty_files == ["frontend/package-lock.json"]:
            _run_git(["checkout", "--", "frontend/package-lock.json"], timeout=10)
        else:
            preview = ", ".join(dirty_files[:5]) + (f" (+{len(dirty_files) - 5} more)" if len(dirty_files) > 5 else "")
            raise HTTPException(
                status_code=409,
                detail=f"Local Core files have uncommitted edits ({preview}). Commit, stash, or revert them before updating.",
            )

    branch_res = _run_git(["symbolic-ref", "--short", "HEAD"], timeout=10)
    branch = branch_res.stdout.strip() if branch_res.returncode == 0 else ""
    upstream_res = _run_git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], timeout=10)
    upstream = upstream_res.stdout.strip() if upstream_res.returncode == 0 and upstream_res.stdout.strip() else ""
    if not upstream:
        if not branch:
            raise HTTPException(status_code=400, detail="Repository is in a detached HEAD state. Check out 'main' before updating.")
        upstream = f"origin/{branch}"

    remote_name = upstream.split("/", 1)[0] if "/" in upstream else "origin"
    remote_branch = upstream.split("/", 1)[1] if "/" in upstream else branch

    try:
        with _GIT_LOCK:
            fetch_res = _run_git(["fetch", "--quiet", remote_name], timeout=45)
            if fetch_res.returncode != 0:
                err_msg = (fetch_res.stderr or fetch_res.stdout).strip() or "git fetch failed."
                raise HTTPException(status_code=502, detail=f"Could not fetch updates from {remote_name}: {err_msg}")
            pull_res = _run_git(["merge", "--ff-only", upstream], timeout=30)
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="Git update timed out.")

    if pull_res.returncode != 0:
        err_msg = (pull_res.stderr or pull_res.stdout).strip() or f"git merge --ff-only {upstream} failed."
        raise HTTPException(status_code=409, detail=err_msg)

    new_head_res = _run_git(["rev-parse", "HEAD"], timeout=10)
    new_head = new_head_res.stdout.strip() if new_head_res.returncode == 0 else old_head

    if new_head == old_head:
        return {
            "status": "ok",
            "updated": False,
            "old_commit": old_head[:7],
            "new_commit": new_head[:7],
            "synced": [],
            "message": "Already up to date.",
        }

    diff_res = _run_git(["diff", "--name-only", old_head, new_head], timeout=15)
    changed_files = [line.strip() for line in diff_res.stdout.splitlines() if line.strip()]
    changed_set = set(changed_files)

    tool_env = _build_portable_tool_env()
    uv_bin = settings.uv_bin
    venv_python = settings.venv_python_bin if settings.venv_python_bin.is_file() else Path(sys.executable)
    synced: list[str] = []

    if "backend/requirements.txt" in changed_set:
        if not uv_bin.is_file():
            raise HTTPException(status_code=500, detail="Portable uv binary not found in runtime/bin.")
        res = subprocess.run(
            [str(uv_bin), "pip", "install", "--python", str(venv_python), "-r", str(ROOT_DIR / "backend" / "requirements.txt")],
            cwd=str(ROOT_DIR),
            env=tool_env,
            capture_output=True,
            text=True,
            timeout=300,
        )
        if res.returncode != 0:
            raise HTTPException(status_code=500, detail=f"Failed to sync backend/requirements.txt: {(res.stderr or res.stdout).strip()}")
        synced.append("backend/requirements.txt")

    if "backend/requirements-gpu.txt" in changed_set and active_compute_device() == "cuda":
        if not uv_bin.is_file():
            raise HTTPException(status_code=500, detail="Portable uv binary not found in runtime/bin.")
        res = subprocess.run(
            [str(uv_bin), "pip", "install", "--python", str(venv_python), "-r", str(ROOT_DIR / "backend" / "requirements-gpu.txt")],
            cwd=str(ROOT_DIR),
            env=tool_env,
            capture_output=True,
            text=True,
            timeout=300,
        )
        if res.returncode != 0:
            raise HTTPException(status_code=500, detail=f"Failed to sync backend/requirements-gpu.txt: {(res.stderr or res.stdout).strip()}")
        synced.append("backend/requirements-gpu.txt")

    if "frontend/package.json" in changed_set or "frontend/package-lock.json" in changed_set:
        npm_bin = settings.npm_bin
        if not npm_bin.is_file():
            raise HTTPException(status_code=500, detail="Portable npm binary not found in runtime/node.")
        res = subprocess.run(
            [str(npm_bin), "--prefix", str(ROOT_DIR / "frontend"), "install", "--no-audit", "--no-fund"],
            cwd=str(ROOT_DIR),
            env=tool_env,
            capture_output=True,
            text=True,
            timeout=300,
        )
        if res.returncode != 0:
            raise HTTPException(status_code=500, detail=f"Failed to sync frontend packages: {(res.stderr or res.stdout).strip()}")
        # Keep tracked lockfile clean so npm rewrites never block future in-app updates
        _run_git(["checkout", "--", "frontend/package-lock.json"], timeout=10)
        synced.append("frontend/package.json")

    backend_changed = any(f.startswith(("backend/", "scripts/")) for f in changed_files)
    if backend_changed:
        try:
            init_db()
        except Exception:
            pass

    sync_note = f" (synced: {', '.join(synced)})" if synced else ""
    return {
        "status": "ok",
        "updated": True,
        "old_commit": old_head[:7],
        "new_commit": new_head[:7],
        "changed_count": len(changed_files),
        "synced": synced,
        "restart_required": backend_changed,
        "message": f"Updated {old_head[:7]} -> {new_head[:7]}{sync_note}",
    }


def _format_job_detail(job: dict) -> str:
    detail = str(job.get("detail") or "").strip()
    if detail:
        return detail
    parts = [str(job.get("speed") or "").strip(), f"ETA {job['eta']}" if job.get("eta") else ""]
    joined = " · ".join(p for p in parts if p)
    if joined:
        return joined
    return str(job.get("status") or "").replace("_", " ").title()


def _format_job_title(job: dict) -> str:
    for key in ("title", "filename", "source_name", "source_file", "model_name", "target_id", "url"):
        val = str(job.get(key) or "").strip()
        if val:
            return Path(val).name if ("/" in val and not val.startswith("http")) else val
    return f"Task {job.get('job_id', '')}"


def _read_disk_free_gb() -> float | None:
    try:
        projects_dir = get_active_projects_dir()
        target = projects_dir if projects_dir.exists() else ROOT_DIR
        return round(shutil.disk_usage(target).free / (1024 ** 3), 2)
    except OSError:
        return None


def list_all_jobs_service() -> dict:
    """Unified live view of ALL background jobs across every Fstudio core/module worker."""
    raw_jobs = job_queue.list()
    normalized: list[dict] = []
    active_by_module: dict[str, dict] = {}
    active_percents: list[float] = []

    for j in raw_jobs:
        ns = str(j.get("namespace") or "system")
        mod_id, mod_label = _NAMESPACE_META.get(ns, (ns, ns.replace("_", " ").title()))
        status = str(j.get("status") or "queued")
        active = status not in _TERMINAL_JOB_STATES
        pct = round(max(0.0, min(100.0, float(j.get("percent") or 0.0))), 1)
        if active:
            active_percents.append(pct)
            bucket = active_by_module.setdefault(mod_id, {"count": 0, "percent": 0.0})
            bucket["count"] += 1
            bucket["percent"] = max(bucket["percent"], pct)

        normalized.append({
            "job_id": j["job_id"],
            "namespace": ns,
            "module_id": mod_id,
            "module_label": mod_label,
            "title": _format_job_title(j),
            "status": status,
            "active": active,
            "percent": pct,
            "detail": _format_job_detail(j),
            "error": str(j.get("error") or ""),
            "output_file": str(j.get("output_file") or ""),
            "created_at": float(j.get("created_at") or 0.0),
            "updated_at": float(j.get("updated_at") or 0.0),
        })

    active_list = [x for x in normalized if x["active"]]
    finished_list = [x for x in normalized if not x["active"]][:25]
    ordered = active_list + finished_list

    disk_free_gb = _read_disk_free_gb()
    return {
        "jobs": ordered,
        "active_count": len(active_list),
        "overall_percent": round(sum(active_percents) / len(active_percents), 1) if active_percents else 0.0,
        "active_by_module": active_by_module,
        "disk_free_gb": disk_free_gb,
        "disk_low": disk_free_gb is not None and disk_free_gb < 2.0,
    }


def cancel_global_job_service(job_id: str) -> dict:
    job = job_queue.cancel(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Background job not found.")
    return {"status": "ok", "job_id": job_id}


def clear_global_finished_jobs_service() -> dict:
    removed = job_queue.clear_finished()
    return {"status": "ok", "removed": removed}
