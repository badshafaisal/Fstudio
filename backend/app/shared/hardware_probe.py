import ctypes
import os
import subprocess
import sys
from typing import Any
from .gpu_detect import (
    active_compute_device,
    has_physical_nvidia_gpu,
    is_cpu_locked_by_launcher,
    probe_nvidia_gpu,
)


def get_cpu_cores() -> int:
    return max(1, int(os.cpu_count() or 2))


def get_ram_info_mb() -> dict[str, int]:
    """Return total, free (available), and used system RAM in MiB without psutil."""
    total_mb = 0
    free_mb = 0
    try:
        if os.name == "nt":
            class _MemoryStatusEx(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong),
                    ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong),
                    ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong),
                    ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong),
                    ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]

            stat = _MemoryStatusEx()
            stat.dwLength = ctypes.sizeof(_MemoryStatusEx)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):  # type: ignore[attr-defined]
                total_mb = int(stat.ullTotalPhys // (1024 * 1024))
                free_mb = int(stat.ullAvailPhys // (1024 * 1024))
        elif sys.platform.startswith("linux"):
            vals: dict[str, int] = {}
            with open("/proc/meminfo", "r", encoding="utf-8") as fh:
                for line in fh:
                    if ":" not in line:
                        continue
                    key, rest = line.split(":", 1)
                    parts = rest.strip().split()
                    if parts and parts[0].isdigit():
                        vals[key.strip()] = int(parts[0])  # KiB
            total_kb = vals.get("MemTotal", 0)
            avail_kb = vals.get("MemAvailable", 0)
            if avail_kb <= 0:
                avail_kb = vals.get("MemFree", 0) + vals.get("Buffers", 0) + vals.get("Cached", 0)
            total_mb = total_kb // 1024
            free_mb = avail_kb // 1024
        elif sys.platform == "darwin":
            out = subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True, timeout=3)
            if out.returncode == 0 and out.stdout.strip().isdigit():
                total_mb = int(out.stdout.strip()) // (1024 * 1024)
            vm = subprocess.run(["vm_stat"], capture_output=True, text=True, timeout=3)
            if vm.returncode == 0:
                page_size = 4096
                free_pages = 0
                for line in vm.stdout.splitlines():
                    if "page size of" in line:
                        digits = "".join(ch for ch in line if ch.isdigit())
                        if digits:
                            page_size = int(digits)
                    elif any(line.startswith(k) for k in ("Pages free:", "Pages inactive:", "Pages speculative:")):
                        digits = "".join(ch for ch in line.split(":", 1)[1] if ch.isdigit())
                        if digits:
                            free_pages += int(digits)
                free_mb = (free_pages * page_size) // (1024 * 1024)
    except Exception:
        pass

    free_mb = min(free_mb, total_mb) if total_mb > 0 else free_mb
    used_mb = max(0, total_mb - free_mb)
    return {
        "ram_total_mb": int(total_mb),
        "ram_free_mb": int(free_mb),
        "ram_used_mb": int(used_mb),
    }


def probe_hardware() -> dict[str, Any]:
    """Unified CPU, RAM, and GPU telemetry snapshot for Preferences and AI modules."""
    cores = get_cpu_cores()
    ram = get_ram_info_mb()
    gpu = probe_nvidia_gpu()
    physical_gpu = has_physical_nvidia_gpu()
    cpu_locked = is_cpu_locked_by_launcher()
    vram_total = int(gpu.get("vram_mb") or 0)
    vram_used = int(gpu.get("vram_used_mb") or 0)
    vram_free = max(0, vram_total - vram_used)

    return {
        "cpu_cores": cores,
        "recommended_cpu_threads": max(1, cores - 2),
        "ram_total_mb": ram["ram_total_mb"],
        "ram_free_mb": ram["ram_free_mb"],
        "ram_used_mb": ram["ram_used_mb"],
        "ram_total_gb": round(ram["ram_total_mb"] / 1024.0, 1) if ram["ram_total_mb"] else 0.0,
        "ram_free_gb": round(ram["ram_free_mb"] / 1024.0, 1) if ram["ram_free_mb"] else 0.0,
        "compute_mode": active_compute_device(),
        "cpu_locked_by_launcher": cpu_locked,
        "physical_nvidia_gpu": physical_gpu,
        "gpu_eligible": bool(gpu.get("eligible")),
        "gpu_name": str(gpu.get("gpu_name") or ""),
        "gpu_reason": str(gpu.get("reason") or ""),
        "vram_total_mb": vram_total,
        "vram_used_mb": vram_used,
        "vram_free_mb": vram_free,
        "vram_total_gb": round(vram_total / 1024.0, 1) if vram_total else 0.0,
        "vram_free_gb": round(vram_free / 1024.0, 1) if vram_free else 0.0,
        "gpu_util_pct": int(gpu.get("gpu_util_pct") or 0),
        "cuda_devices": int(gpu.get("cuda_devices") or 0),
    }
