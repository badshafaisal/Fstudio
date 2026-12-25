import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from typing import Any
import urllib.parse
import urllib.request
import zipfile
from fastapi import HTTPException
from backend.app.core.config import settings
from backend.app.core.database import get_app_setting
from backend.app.core.job_queue import job_queue, terminate_subprocess
from backend.app.shared.ffmpeg_client import get_portable_env
from backend.app.shared.model_resolver import MODEL_CATEGORY_IDS, ensure_model_category_dirs
from .model_scanner import (
    load_models_catalog,
    migrate_legacy_cache_to_models,
    path_size_bytes,
    scan_all_models,
)
from .schemas import ImportExternalModelRequest

MANAGER_JOB_NAMESPACE = "manager"
_ACTIVE_STATUSES = {"queued", "running", "downloading", "installing", "migrating", "extracting", "transcribing", "rendering", "exporting"}

_HF_DOWNLOAD_SCRIPT = """
import json, os, sys
from pathlib import Path
from huggingface_hub import snapshot_download

cfg = json.loads(sys.argv[1])
repo_id = cfg["repo_id"]
local_dir = cfg["local_dir"]
patterns = cfg.get("allow_patterns") or None
token = cfg.get("hf_token") or False

print(json.dumps({"percent": 8, "detail": f"Connecting to Hugging Face: {repo_id}..."}), flush=True)
snapshot_download(
    repo_id=repo_id,
    local_dir=local_dir,
    allow_patterns=patterns,
    token=token,
)
print(json.dumps({"percent": 95, "detail": "Finalizing portable real files..."}), flush=True)
"""


def _sanitize_folder_name(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", (raw or "").strip()).strip("._-")
    if not cleaned or cleaned in {".", ".."}:
        raise HTTPException(status_code=400, detail="Invalid model folder name.")
    return cleaned[:100]


def _resolve_proxy(override: str = "") -> str:
    if override and override.strip():
        return override.strip()
    saved = get_app_setting("download_proxy", "").strip()
    return saved or settings.download_proxy.strip()


def _resolve_hf_token(override: str = "") -> str:
    if override and override.strip():
        return override.strip()
    saved = get_app_setting("hf_token", "").strip()
    return saved or settings.hf_token.strip()


def _assert_no_active_job_for_category(category: str) -> None:
    ns_map: dict[str, tuple[str, ...]] = {
        "whisper": ("subtitles",),
        "voice": ("voice", "voice_lite", "voxcpm2"),
    }
    namespaces = ns_map.get(category) or ()
    for ns in namespaces:
        for j in job_queue.list(namespace=ns):
            if j.get("status") in _ACTIVE_STATUSES:
                raise HTTPException(
                    status_code=409,
                    detail=f"Cannot modify or delete {category} model while a '{ns}' job is actively running.",
                )


def _run_hf_snapshot_subprocess(
    job_id: str,
    repo_id: str,
    dest_dir: Path,
    allow_patterns: list[str] | None,
    hf_token: str,
    proxy: str,
) -> None:
    tmp_dir = dest_dir.parent / f".{dest_dir.name}.tmp"
    if tmp_dir.exists():
        shutil.rmtree(tmp_dir, ignore_errors=True)
    tmp_dir.mkdir(parents=True, exist_ok=True)

    env = get_portable_env()
    env["HF_HOME"] = str(settings.resolved_cache_dir / "hf")
    env["HF_HUB_DISABLE_TELEMETRY"] = "1"
    env["PYTHONUNBUFFERED"] = "1"
    if proxy:
        env["HTTP_PROXY"] = proxy
        env["HTTPS_PROXY"] = proxy

    payload = json.dumps(
        {
            "repo_id": repo_id.strip(),
            "local_dir": str(tmp_dir),
            "allow_patterns": allow_patterns or None,
            "hf_token": hf_token,
        }
    )
    py_exe = str(settings.venv_python_bin) if settings.venv_python_bin.is_file() else sys.executable
    proc = subprocess.Popen(
        [py_exe, "-c", _HF_DOWNLOAD_SCRIPT, payload],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=env,
    )
    job_queue.set_proc(job_id, proc)
    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            if job_queue.is_cancelled(job_id):
                terminate_subprocess(proc)
                raise RuntimeError("Download cancelled by user.")
            line = line.strip()
            if line.startswith("{"):
                try:
                    ev = json.loads(line)
                    job_queue.update(
                        job_id,
                        percent=float(ev.get("percent", 50)),
                        detail=str(ev.get("detail", "")),
                    )
                except Exception:
                    pass
        err = proc.stderr.read().strip() if proc.stderr else ""
        rc = proc.wait()
        if job_queue.is_cancelled(job_id):
            raise RuntimeError("Download cancelled by user.")
        if rc != 0:
            short_err = err.splitlines()[-1] if err else f"exit code {rc}"
            raise RuntimeError(f"Hugging Face download failed: {short_err}")

        # Remove HF internal .cache folder inside local_dir so only clean portable files remain
        hf_meta = tmp_dir / ".cache"
        if hf_meta.exists():
            shutil.rmtree(hf_meta, ignore_errors=True)
        git_attrs = tmp_dir / ".gitattributes"
        if git_attrs.is_file():
            git_attrs.unlink(missing_ok=True)

        if dest_dir.exists():
            shutil.rmtree(dest_dir, ignore_errors=True)
        tmp_dir.rename(dest_dir)
    except Exception:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise
    finally:
        job_queue.set_proc(job_id, None)


def _safe_extract_zip(zip_path: Path, dest_dir: Path) -> None:
    dest_resolved = dest_dir.resolve()
    with zipfile.ZipFile(zip_path, "r") as zf:
        for member in zf.infolist():
            target = (dest_resolved / member.filename).resolve()
            if target != dest_resolved and dest_resolved not in target.parents:
                raise RuntimeError(f"Blocked unsafe zip entry: {member.filename}")
        zf.extractall(dest_resolved)


def _stream_url_to_file(
    job_id: str,
    url: str,
    out_path: Path,
    proxy: str,
    pct_start: float = 5.0,
    pct_end: float = 93.0,
    label: str = "",
) -> None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise RuntimeError("Only http:// and https:// model URLs are supported.")

    handlers: list[Any] = []
    if proxy:
        handlers.append(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
    opener = urllib.request.build_opener(*handlers)
    req = urllib.request.Request(url, headers={"User-Agent": f"Fstudio/{settings.core_version}"})
    display = label or out_path.name
    job_queue.update(job_id, percent=round(pct_start, 1), detail=f"Downloading {display}...")
    with opener.open(req, timeout=120) as resp, out_path.open("wb") as out_f:
        total = int(resp.headers.get("Content-Length") or 0)
        done = 0
        span = max(0.5, pct_end - pct_start)
        while True:
            if job_queue.is_cancelled(job_id):
                raise RuntimeError("Download cancelled by user.")
            chunk = resp.read(1024 * 512)
            if not chunk:
                break
            out_f.write(chunk)
            done += len(chunk)
            if total > 0:
                pct = round(pct_start + (done / total) * span, 1)
                job_queue.update(
                    job_id,
                    percent=pct,
                    detail=f"Downloading {display} ({done // (1024 * 1024)} / {total // (1024 * 1024)} MB)",
                )


def _download_direct_files(
    job_id: str,
    files: list[dict[str, Any]],
    dest_dir: Path,
    required_files: list[str] | None,
    proxy: str,
) -> None:
    if not files:
        raise RuntimeError("Model catalog entry has no downloadable files configured.")
    tmp_dir = dest_dir.parent / f".{dest_dir.name}.tmp"
    shutil.rmtree(tmp_dir, ignore_errors=True)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    try:
        count = len(files)
        for idx, spec in enumerate(files):
            url = str(spec.get("url") or "").strip()
            raw_name = str(spec.get("filename") or "").strip()
            fname = Path(raw_name).name if raw_name else Path(urllib.parse.unquote(urllib.parse.urlparse(url).path)).name
            if not url or not fname or fname in {".", ".."} or "/" in raw_name or "\\" in raw_name:
                raise RuntimeError(f"Invalid direct_files entry: {spec}")
            p0 = 5.0 + (idx / count) * 89.0
            p1 = 5.0 + ((idx + 1) / count) * 89.0
            _stream_url_to_file(job_id, url, tmp_dir / fname, proxy, p0, p1, f"{fname} ({idx + 1}/{count})")

        if required_files:
            missing = [rf for rf in required_files if not ((tmp_dir / rf).is_file() and (tmp_dir / rf).stat().st_size > 0)]
            if missing:
                raise RuntimeError(f"Downloaded model is missing required file(s): {', '.join(missing)}")

        if dest_dir.exists():
            shutil.rmtree(dest_dir, ignore_errors=True)
        tmp_dir.rename(dest_dir)
    except Exception:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise


def _download_direct_url(job_id: str, url: str, dest_dir: Path, proxy: str) -> None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise RuntimeError("Only http:// and https:// model URLs are supported.")

    filename = Path(urllib.parse.unquote(parsed.path)).name or f"{dest_dir.name}.bin"
    tmp_dir = dest_dir.parent / f".{dest_dir.name}.tmp"
    shutil.rmtree(tmp_dir, ignore_errors=True)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    tmp_file = tmp_dir / filename

    try:
        _stream_url_to_file(job_id, url, tmp_file, proxy, 5.0, 93.0, filename)

        if tmp_file.suffix.lower() == ".zip":
            job_queue.update(job_id, percent=94.0, detail="Extracting zip archive...")
            extract_dir = tmp_dir / "_extracted"
            extract_dir.mkdir()
            _safe_extract_zip(tmp_file, extract_dir)
            tmp_file.unlink(missing_ok=True)
            children = [c for c in extract_dir.iterdir() if not c.name.startswith(".")]
            final_src = children[0] if len(children) == 1 and children[0].is_dir() else extract_dir
            if dest_dir.exists():
                shutil.rmtree(dest_dir, ignore_errors=True)
            shutil.move(str(final_src), str(dest_dir))
            shutil.rmtree(tmp_dir, ignore_errors=True)
        else:
            if dest_dir.exists():
                shutil.rmtree(dest_dir, ignore_errors=True)
            tmp_dir.rename(dest_dir)
    except Exception:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise


def start_install_catalog_model(model_id: str, hf_token: str = "", proxy: str = "") -> dict[str, Any]:
    catalog = load_models_catalog()
    entry = next((m for m in catalog if m.get("id") == model_id), None)
    if entry is None:
        raise HTTPException(status_code=404, detail=f"Model '{model_id}' not found in catalog.")

    models_root = ensure_model_category_dirs()
    est_bytes = int(float(entry.get("estimated_mb") or 0) * 1024 * 1024 * 1.15)
    free_bytes = shutil.disk_usage(str(models_root)).free
    if est_bytes > 0 and free_bytes < est_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"Not enough free disk space. Need ~{est_bytes // (1024 * 1024)} MB, only {free_bytes // (1024 * 1024)} MB free.",
        )

    cat = str(entry["category"]).lower()
    folder_name = _sanitize_folder_name(str(entry["folder_name"]))
    dest_dir = models_root / cat / folder_name
    job = job_queue.create(
        MANAGER_JOB_NAMESPACE,
        {"kind": "model_install", "target_id": model_id, "title": entry["name"], "status": "queued", "detail": "Queued..."},
    )

    def _run() -> None:
        try:
            job_queue.update(job["job_id"], status="downloading", percent=4.0, detail=f"Preparing models/{cat}/{folder_name}/...")
            direct_files = entry.get("direct_files")
            if isinstance(direct_files, list) and direct_files:
                _download_direct_files(
                    job["job_id"],
                    files=direct_files,
                    dest_dir=dest_dir,
                    required_files=entry.get("required_files"),
                    proxy=_resolve_proxy(proxy),
                )
            else:
                _run_hf_snapshot_subprocess(
                    job["job_id"],
                    repo_id=str(entry.get("repo_id") or ""),
                    dest_dir=dest_dir,
                    allow_patterns=entry.get("allow_patterns"),
                    hf_token=_resolve_hf_token(hf_token),
                    proxy=_resolve_proxy(proxy),
                )
            job_queue.update(job["job_id"], status="completed", percent=100.0, detail=f"Installed in models/{cat}/{folder_name}/")
        except Exception as exc:
            if job_queue.is_cancelled(job["job_id"]):
                job_queue.update(job["job_id"], status="cancelled", error="")
            else:
                job_queue.update(job["job_id"], status="error", error=str(exc), detail=str(exc))
        finally:
            job_queue.finish_cleanup(job["job_id"])

    job_queue.submit(_run)
    return job


def start_import_external_model(payload: ImportExternalModelRequest) -> dict[str, Any]:
    cat = (payload.category or "custom").strip().lower()
    if cat not in MODEL_CATEGORY_IDS:
        raise HTTPException(status_code=400, detail=f"Invalid model category '{cat}'.")
    folder_name = _sanitize_folder_name(payload.folder_name)
    models_root = ensure_model_category_dirs()
    dest_dir = models_root / cat / folder_name

    job = job_queue.create(
        MANAGER_JOB_NAMESPACE,
        {"kind": "model_import", "target_id": f"{cat}/{folder_name}", "title": folder_name, "status": "queued", "detail": "Queued..."},
    )

    def _run() -> None:
        try:
            job_queue.update(job["job_id"], status="downloading", percent=3.0, detail=f"Importing into models/{cat}/{folder_name}/...")
            if payload.source_type == "huggingface":
                _run_hf_snapshot_subprocess(
                    job["job_id"],
                    repo_id=payload.source.strip(),
                    dest_dir=dest_dir,
                    allow_patterns=payload.allow_patterns or None,
                    hf_token=_resolve_hf_token(payload.hf_token),
                    proxy=_resolve_proxy(payload.proxy),
                )
            else:
                _download_direct_url(job["job_id"], payload.source.strip(), dest_dir, _resolve_proxy(payload.proxy))
            job_queue.update(job["job_id"], status="completed", percent=100.0, detail=f"Imported into models/{cat}/{folder_name}/")
        except Exception as exc:
            if job_queue.is_cancelled(job["job_id"]):
                job_queue.update(job["job_id"], status="cancelled", error="")
            else:
                job_queue.update(job["job_id"], status="error", error=str(exc), detail=str(exc))
        finally:
            job_queue.finish_cleanup(job["job_id"])

    job_queue.submit(_run)
    return job


def start_migrate_legacy_models() -> dict[str, Any]:
    scan = scan_all_models()
    if not scan["legacy_items"]:
        return {"migrated": [], "message": "No legacy cache/hf models waiting for migration."}

    job = job_queue.create(
        MANAGER_JOB_NAMESPACE,
        {"kind": "model_migrate", "target_id": "legacy_hf", "title": "Migrate Legacy Models", "status": "queued", "detail": "Starting migration..."},
    )

    def _run() -> None:
        try:
            job_queue.update(job["job_id"], status="migrating", percent=2.0, detail="Copying & dereferencing legacy weights...")
            res = migrate_legacy_cache_to_models(
                on_progress=lambda pct, msg: job_queue.update(job["job_id"], percent=pct, detail=msg)
            )
            job_queue.update(job["job_id"], status="completed", percent=100.0, detail=f"Moved {len(res['migrated'])} model(s) cleanly")
        except Exception as exc:
            job_queue.update(job["job_id"], status="error", error=str(exc), detail=str(exc))
        finally:
            job_queue.finish_cleanup(job["job_id"])

    job_queue.submit(_run)
    return job


def delete_model_entry(category: str, folder_name: str) -> dict[str, Any]:
    cat = (category or "").strip().lower()
    if cat not in MODEL_CATEGORY_IDS:
        raise HTTPException(status_code=400, detail="Invalid model category.")
    clean_name = Path(folder_name or "").name
    if not clean_name or clean_name in {".", ".."} or "/" in folder_name or "\\" in folder_name:
        raise HTTPException(status_code=400, detail="Invalid model name.")

    _assert_no_active_job_for_category(cat)
    models_root = ensure_model_category_dirs().resolve()
    cat_dir = (models_root / cat).resolve()
    target = (cat_dir / clean_name).resolve()
    if target.parent != cat_dir:
        raise HTTPException(status_code=400, detail="Path escape blocked.")

    freed = 0
    if target.exists() or target.is_symlink():
        freed += path_size_bytes(target, follow_symlinks=False)
        if target.is_dir():
            shutil.rmtree(target)
        else:
            target.unlink()
        return {"deleted": True, "id": f"{cat}/{clean_name}", "freed_bytes": freed}

    # Check if it's currently only sitting in legacy cache/hf/
    scan = scan_all_models()
    leg = next((li for li in scan["legacy_items"] if li["category"] == cat and li["folder_name"].lower() == clean_name.lower()), None)
    if leg and leg.get("repo_dir"):
        rdir = Path(leg["repo_dir"]).resolve()
        hf_root = (settings.resolved_cache_dir / "hf").resolve()
        if hf_root in rdir.parents and rdir.is_dir():
            freed = int(leg["size_bytes"])
            shutil.rmtree(rdir)
            return {"deleted": True, "id": f"{cat}/{clean_name}", "freed_bytes": freed}

    raise HTTPException(status_code=404, detail="Model not found on disk.")
