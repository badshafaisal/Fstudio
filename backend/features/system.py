import os
from pathlib import Path
import shutil
import subprocess
import sys
from fastapi import APIRouter, HTTPException
import ctranslate2
from backend.core.config import ROOT_DIR, settings
from backend.core.database import get_db_path, get_schema_version
from backend.features import LOADED_FEATURES

router = APIRouter(prefix="/api/system", tags=["system"])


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


def _has_nvidia_gpu() -> bool:
    if settings.resolved_compute_device == "cuda":
        return True
    if not shutil.which("nvidia-smi"):
        return False
    try:
        res = subprocess.run(
            ["nvidia-smi"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        return res.returncode == 0
    except Exception:
        return False


@router.get("/health")
def system_health() -> dict:
    try:
        cuda_count = ctranslate2.get_cuda_device_count()
    except Exception:
        cuda_count = 0

    return {
        "status": "ok",
        "compute_device": settings.resolved_compute_device,
        "configured_compute_device": settings.compute_device,
        "cuda_devices": cuda_count,
        "root_dir": str(ROOT_DIR),
        "database_ready": get_db_path().is_file(),
        "schema_version": get_schema_version(),
        "loaded_features": LOADED_FEATURES,
    }


@router.get("/update-status")
def system_update_status() -> dict:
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
    if upstream:
        count_res = _run_git(["rev-list", "--count", f"HEAD..{upstream}"], timeout=10)
        if count_res.returncode == 0:
            try:
                behind_count = int(count_res.stdout.strip())
            except ValueError:
                behind_count = 0

    return {
        "git_available": True,
        "branch": branch,
        "current_commit": current_commit,
        "remote_configured": True,
        "behind_count": behind_count,
        "dirty": dirty,
        "update_available": behind_count > 0,
        "fetch_error": fetch_error,
    }


@router.post("/update")
def system_update() -> dict:
    if not shutil.which("git"):
        raise HTTPException(status_code=400, detail="Git is not installed on this machine.")

    inside = _run_git(["rev-parse", "--is-inside-work-tree"], timeout=10)
    if inside.returncode != 0 or inside.stdout.strip().lower() != "true":
        raise HTTPException(status_code=400, detail="This StudioOS folder is not a Git repository.")

    head_res = _run_git(["rev-parse", "HEAD"], timeout=10)
    if head_res.returncode != 0:
        raise HTTPException(status_code=400, detail="Repository has no commits yet.")
    old_head = head_res.stdout.strip()

    remote_res = _run_git(["remote", "get-url", "origin"], timeout=10)
    if remote_res.returncode != 0 or not remote_res.stdout.strip():
        raise HTTPException(status_code=400, detail="No Git remote 'origin' is configured.")

    try:
        pull_res = _run_git(["pull", "--ff-only"], timeout=60)
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="Git pull timed out.")

    if pull_res.returncode != 0:
        err_msg = (pull_res.stderr or pull_res.stdout).strip() or "git pull --ff-only failed."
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

    if "backend/requirements-gpu.txt" in changed_set and _has_nvidia_gpu():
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
            [str(npm_bin), "--prefix", str(ROOT_DIR / "frontend"), "install"],
            cwd=str(ROOT_DIR),
            env=tool_env,
            capture_output=True,
            text=True,
            timeout=300,
        )
        if res.returncode != 0:
            raise HTTPException(status_code=500, detail=f"Failed to sync frontend packages: {(res.stderr or res.stdout).strip()}")
        synced.append("frontend/package.json")

    sync_note = f" (synced: {', '.join(synced)})" if synced else ""
    return {
        "status": "ok",
        "updated": True,
        "old_commit": old_head[:7],
        "new_commit": new_head[:7],
        "synced": synced,
        "message": f"Updated {old_head[:7]} -> {new_head[:7]}{sync_note}",
    }
