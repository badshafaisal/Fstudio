import shutil
import subprocess
from backend.app.core.config import settings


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
            "message": "StudioOS is running in CPU mode. Launch with run_gpu on an NVIDIA GPU PC to use Chatterbox Voice Studio.",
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
        "message": "No NVIDIA CUDA GPU detected. Chatterbox Voice Studio is disabled on CPU-only systems.",
        "gpu_name": "",
        "vram_mb": 0,
        "vram_used_mb": 0,
        "gpu_util_pct": 0,
        "cuda_devices": 0,
    }
