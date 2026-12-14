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
