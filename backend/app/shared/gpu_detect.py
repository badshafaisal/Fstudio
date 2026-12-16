import os
import shutil
import subprocess
from typing import Any
from backend.app.core.config import settings
from backend.app.core.database import get_app_setting


def get_cuda_device_count() -> int:
    try:
        import ctranslate2

        return int(ctranslate2.get_cuda_device_count())
    except Exception:
        return 0


def has_nvidia_gpu() -> bool:
    if settings.resolved_compute_device == "cuda":
        return True
    if get_cuda_device_count() > 0:
        return True
    if not shutil.which("nvidia-smi"):
        return False
    try:
        res = subprocess.run(["nvidia-smi"], capture_output=True, text=True, timeout=5)
        return res.returncode == 0
    except Exception:
        return False


def active_compute_device() -> str:
    return settings.resolved_compute_device


def probe_nvidia_gpu() -> dict:
    """Strict NVIDIA GPU eligibility & live telemetry probe for GPU-only AI engines."""
    compute_mode = active_compute_device()
    if compute_mode != "cuda":
        return {
            "eligible": False,
            "reason": "cpu_mode",
            "message": "Fstudio is running in CPU mode. Launch with run_gpu on an NVIDIA GPU PC to use Chatterbox Voice Studio.",
            "gpu_name": "",
            "vram_mb": 0,
            "vram_used_mb": 0,
            "gpu_util_pct": 0,
            "cuda_devices": 0,
        }

    gpu_name = ""
    vram_mb = 0
    vram_used_mb = 0
    gpu_util_pct = 0
    smi_ok = False
    if shutil.which("nvidia-smi"):
        try:
            res = subprocess.run(
                [
                    "nvidia-smi",
                    "--query-gpu=name,utilization.gpu,memory.used,memory.total",
                    "--format=csv,noheader,nounits",
                ],
                capture_output=True,
                text=True,
                timeout=5,
            )
            if res.returncode == 0 and res.stdout.strip():
                first_line = res.stdout.strip().splitlines()[0]
                parts = [p.strip() for p in first_line.split(",")]
                gpu_name = parts[0] if parts else "NVIDIA GPU"
                if len(parts) > 1:
                    try:
                        gpu_util_pct = int(float(parts[1]))
                    except ValueError:
                        gpu_util_pct = 0
                if len(parts) > 2:
                    try:
                        vram_used_mb = int(float(parts[2]))
                    except ValueError:
                        vram_used_mb = 0
                if len(parts) > 3:
                    try:
                        vram_mb = int(float(parts[3]))
                    except ValueError:
                        vram_mb = 0
                smi_ok = True
        except Exception:
            smi_ok = False

    cuda_count = get_cuda_device_count()
    if smi_ok or cuda_count > 0:
        return {
            "eligible": True,
            "reason": "ok",
            "message": "NVIDIA CUDA GPU ready",
            "gpu_name": gpu_name or "NVIDIA CUDA GPU",
            "vram_mb": vram_mb,
            "vram_used_mb": vram_used_mb,
            "gpu_util_pct": gpu_util_pct,
            "cuda_devices": max(cuda_count, 1 if smi_ok else 0),
        }

    return {
        "eligible": False,
        "reason": "no_gpu",
        "message": "No NVIDIA CUDA GPU detected. Voice Studio Pro is disabled on CPU-only systems — use Voice Studio Lite instead.",
        "gpu_name": "",
        "vram_mb": 0,
        "vram_used_mb": 0,
        "gpu_util_pct": 0,
        "cuda_devices": 0,
    }


def is_cpu_locked_by_launcher() -> bool:
    """True when launched in strict CPU mode (e.g. run_cpu.sh / CUDA_VISIBLE_DEVICES='')."""
    if (settings.compute_device or "").strip().lower() == "cpu":
        return True
    if "CUDA_VISIBLE_DEVICES" in os.environ:
        raw = os.environ.get("CUDA_VISIBLE_DEVICES", "").strip().lower()
        if raw in {"", "none", "-1"}:
            return True
    return False


def has_physical_nvidia_gpu() -> bool:
    """Detect whether the host has a physical NVIDIA GPU even if launched in strict CPU mode."""
    if not shutil.which("nvidia-smi"):
        return get_cuda_device_count() > 0
    try:
        res = subprocess.run(
            ["nvidia-smi", "-L"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        return res.returncode == 0 and "GPU " in (res.stdout or "")
    except Exception:
        return get_cuda_device_count() > 0


def get_compute_preferences() -> dict[str, Any]:
    """Read persisted global compute & CPU performance preferences from app_settings."""
    cores = max(1, int(os.cpu_count() or 2))
    raw_dev = get_app_setting("preferred_compute_device", "auto").strip().lower()
    if raw_dev not in {"auto", "cuda", "cpu"}:
        raw_dev = "auto"

    raw_threads = get_app_setting("cpu_threads", "0").strip()
    try:
        threads = int(raw_threads)
    except ValueError:
        threads = 0
    threads = max(0, min(cores, threads))

    raw_low = get_app_setting("low_priority_cpu", "1").strip().lower()
    low_priority = raw_low not in {"0", "false", "no", "off"}

    return {
        "preferred_compute_device": raw_dev,
        "cpu_threads": threads,
        "low_priority_cpu": low_priority,
    }


def resolve_effective_threads(requested: int | None = None) -> int:
    """Return concrete CPU thread count (0/None -> Auto = max(1, cores - 2))."""
    cores = max(1, int(os.cpu_count() or 2))
    val = requested
    if val is None:
        val = int(get_compute_preferences()["cpu_threads"])
    try:
        num = int(val)
    except (TypeError, ValueError):
        num = 0
    if num > 0:
        return max(1, min(cores, num))
    return max(1, cores - 2)


def resolve_effective_device(requested: str | None = None) -> str:
    """Resolve effective execution device ('cuda' or 'cpu') honoring launcher lock & dropdown."""
    if is_cpu_locked_by_launcher() or not probe_nvidia_gpu().get("eligible"):
        return "cpu"
    choice = (requested or "").strip().lower()
    if choice not in {"auto", "cuda", "gpu", "cpu"}:
        choice = str(get_compute_preferences()["preferred_compute_device"])
    if choice == "cpu":
        return "cpu"
    return "cuda"
