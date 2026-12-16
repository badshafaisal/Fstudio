import hashlib
import importlib.util
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from typing import Any
import urllib.parse
import urllib.request
import uuid
from backend.app.core.config import settings
from backend.app.core.database import get_app_setting
from backend.app.core.job_queue import job_queue, terminate_subprocess
from backend.app.registry import discover_installed_module_dirs, load_module_manifest
from backend.app.shared.ffmpeg_client import get_portable_env
from .module_catalog import get_installed_db_map

CORE_PROTECTED_PACKAGES = {
    "fastapi", "uvicorn", "python-multipart", "pydantic-settings", "watchdog",
    "huggingface-hub", "hf-xet", "httpx", "httpx2", "httpcore",
    "pydantic", "pydantic-core", "annotated-types", "starlette", "anyio",
    "typing-extensions", "h11", "click", "idna", "sniffio", "certifi", "urllib3",
    "filelock", "fsspec", "packaging", "pyyaml", "tqdm", "colorama", "python-dotenv",
    "websockets", "watchfiles", "uvloop", "httptools",
}


def norm_pkg(spec: str) -> str:
    base = re.split(r"[<>=!~;\[\s]", str(spec or "").strip(), maxsplit=1)[0]
    return base.strip().lower().replace("_", "-")


def resolve_proxy(override: str = "") -> str:
    if override and override.strip():
        return override.strip()
    return get_app_setting("download_proxy", "").strip() or settings.download_proxy.strip()


def uv_env(proxy: str = "") -> dict[str, str]:
    env = get_portable_env()
    env["UV_CACHE_DIR"] = str(settings.resolved_cache_dir / "uv")
    env["UV_PYTHON_INSTALL_DIR"] = str(settings.resolved_runtime_dir / "python")
    env["UV_PYTHON_PREFERENCE"] = "only-managed"
    env["UV_LINK_MODE"] = "copy"
    if proxy:
        env["HTTP_PROXY"] = proxy
        env["HTTPS_PROXY"] = proxy
    return env


def queue_pending_cleanup(paths: list[str]) -> None:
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


def safe_remove_dir(target: Path) -> bool:
    """Remove directory; if locked (e.g. Windows .dll/.pyd), queue for cleanup on next restart."""
    if not target.exists():
        return True
    try:
        shutil.rmtree(target)
        return True
    except OSError:
        queue_pending_cleanup([str(target.resolve())])
        return False


def run_hook(mod_dir: Path, manifest: dict[str, Any], hook_name: str) -> None:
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


def run_uv_command(job_id: str, args: list[str], proxy: str, label: str) -> None:
    if not settings.uv_bin.is_file():
        raise RuntimeError(f"Portable uv binary missing at {settings.uv_bin}")
    cmd = [str(settings.uv_bin), *args]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=uv_env(proxy))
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


def install_python_deps(job_id: str, deps: dict[str, Any], proxy: str) -> None:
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
            run_uv_command(job_id, ["venv", "--relocatable", "--python", "3.12", str(venv_dir)], proxy, f"Creating {env_name}")
    else:
        raise RuntimeError(f"Unsupported python_env '{env_name}'")
    run_uv_command(job_id, ["pip", "install", "--python", str(py_exe), *packages], proxy, "Installing Python packages")


def uninstall_unused_deps(job_id: str, mod_id: str, deps: dict[str, Any]) -> bool:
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
                if not safe_remove_dir(venv_dir):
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
            still_needed.add(norm_pkg(pkg))
    for mdir in discover_installed_module_dirs():
        if mdir.name == mod_id:
            continue
        try:
            man = load_module_manifest(mdir)
            for pkg in (man.get("dependencies") or {}).get("python_packages") or []:
                still_needed.add(norm_pkg(pkg))
        except Exception:
            continue

    to_remove = sorted({norm_pkg(p) for p in packages} - still_needed - {""})
    if to_remove and settings.uv_bin.is_file() and settings.venv_python_bin.is_file():
        try:
            run_uv_command(
                job_id,
                ["pip", "uninstall", "--python", str(settings.venv_python_bin), *to_remove],
                "",
                "Removing unused Python packages",
            )
        except Exception:
            restart_needed = True
    return restart_needed


def download_zip_to(job_id: str, url: str, dest_zip: Path, expected_sha256: str, proxy: str) -> None:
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


def locate_manifest_root(extracted_dir: Path) -> Path:
    if (extracted_dir / "module.json").is_file():
        return extracted_dir
    children = [c for c in extracted_dir.iterdir() if c.is_dir() and not c.name.startswith((".", "__MACOSX"))]
    if len(children) == 1 and (children[0] / "module.json").is_file():
        return children[0]
    raise RuntimeError("Archive does not contain a valid module.json at its root.")
