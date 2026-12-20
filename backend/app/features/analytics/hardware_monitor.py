"""Zero-dependency cross-platform CPU, RAM, Process RSS, and NVIDIA GPU telemetry sampler.

Runs strictly on-demand when `/api/analytics/telemetry` is polled (zero idle overhead when
the Dashboard page is closed), while keeping a 60-sample rolling history and session peaks.
"""

from collections import deque
import ctypes
from datetime import datetime
import os
import shutil
import subprocess
import threading
import time
from typing import Any
from backend.app.shared.gpu_detect import active_compute_device, get_cuda_device_count

_MB = 1024 * 1024
_SUBPROCESS_FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0


def _read_linux_cpu_times() -> tuple[int, int] | None:
    try:
        with open("/proc/stat", "r", encoding="utf-8") as fh:
            first = fh.readline()
        if not first.startswith("cpu "):
            return None
        parts = [int(x) for x in first.split()[1:]]
        if len(parts) < 4:
            return None
        idle = parts[3] + (parts[4] if len(parts) > 4 else 0)
        total = sum(parts)
        return idle, total
    except OSError:
        return None


def _read_windows_cpu_times() -> tuple[int, int] | None:
    if os.name != "nt":
        return None
    try:
        class FILETIME(ctypes.Structure):
            _fields_ = [("dwLowDateTime", ctypes.c_uint32), ("dwHighDateTime", ctypes.c_uint32)]

        idle_t, kernel_t, user_t = FILETIME(), FILETIME(), FILETIME()
        ok = ctypes.windll.kernel32.GetSystemTimes(  # type: ignore[attr-defined]
            ctypes.byref(idle_t), ctypes.byref(kernel_t), ctypes.byref(user_t)
        )
        if not ok:
            return None

        def _ft_to_int(ft: FILETIME) -> int:
            return (int(ft.dwHighDateTime) << 32) | int(ft.dwLowDateTime)

        idle = _ft_to_int(idle_t)
        total = _ft_to_int(kernel_t) + _ft_to_int(user_t)
        return idle, total
    except Exception:
        return None


def _read_cpu_times() -> tuple[int, int] | None:
    if os.name == "nt":
        return _read_windows_cpu_times()
    return _read_linux_cpu_times()


def _read_linux_memory() -> dict[str, Any]:
    total_kb = 0
    avail_kb = 0
    free_kb = 0
    buffers_kb = 0
    cached_kb = 0
    try:
        with open("/proc/meminfo", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("MemTotal:"):
                    total_kb = int(line.split()[1])
                elif line.startswith("MemAvailable:"):
                    avail_kb = int(line.split()[1])
                elif line.startswith("MemFree:"):
                    free_kb = int(line.split()[1])
                elif line.startswith("Buffers:"):
                    buffers_kb = int(line.split()[1])
                elif line.startswith("Cached:"):
                    cached_kb = int(line.split()[1])
    except OSError:
        return {"total_bytes": 0, "used_bytes": 0, "available_bytes": 0, "percent": 0.0, "process_rss_bytes": 0}

    if avail_kb <= 0:
        avail_kb = free_kb + buffers_kb + cached_kb
    total_b = max(0, total_kb * 1024)
    avail_b = max(0, min(total_b, avail_kb * 1024))
    used_b = max(0, total_b - avail_b)
    pct = round((used_b / total_b) * 100.0, 1) if total_b > 0 else 0.0

    rss_b = 0
    try:
        with open("/proc/self/status", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("VmRSS:"):
                    rss_b = int(line.split()[1]) * 1024
                    break
    except OSError:
        pass

    return {
        "total_bytes": total_b,
        "used_bytes": used_b,
        "available_bytes": avail_b,
        "percent": pct,
        "process_rss_bytes": rss_b,
    }


def _read_windows_memory() -> dict[str, Any]:
    try:
        class MEMORYSTATUSEX(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        mem = MEMORYSTATUSEX()
        mem.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
        ok = ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(mem))  # type: ignore[attr-defined]
        if not ok:
            return {"total_bytes": 0, "used_bytes": 0, "available_bytes": 0, "percent": 0.0, "process_rss_bytes": 0}
        total_b = int(mem.ullTotalPhys)
        avail_b = int(mem.ullAvailPhys)
        used_b = max(0, total_b - avail_b)
        pct = round((used_b / total_b) * 100.0, 1) if total_b > 0 else float(mem.dwMemoryLoad)

        rss_b = 0
        try:
            class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
                _fields_ = [
                    ("cb", ctypes.c_ulong),
                    ("PageFaultCount", ctypes.c_ulong),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            pmc = PROCESS_MEMORY_COUNTERS()
            pmc.cb = ctypes.sizeof(PROCESS_MEMORY_COUNTERS)
            handle = ctypes.windll.kernel32.GetCurrentProcess()  # type: ignore[attr-defined]
            if ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(pmc), pmc.cb):  # type: ignore[attr-defined]
                rss_b = int(pmc.WorkingSetSize)
        except Exception:
            pass

        return {
            "total_bytes": total_b,
            "used_bytes": used_b,
            "available_bytes": avail_b,
            "percent": pct,
            "process_rss_bytes": rss_b,
        }
    except Exception:
        return {"total_bytes": 0, "used_bytes": 0, "available_bytes": 0, "percent": 0.0, "process_rss_bytes": 0}


def _read_memory() -> dict[str, Any]:
    if os.name == "nt":
        return _read_windows_memory()
    return _read_linux_memory()


def _parse_float(raw: str) -> float | None:
    txt = (raw or "").strip()
    if not txt or txt.startswith("[") or txt.upper() in {"N/A", "NONE"}:
        return None
    try:
        return float(txt)
    except ValueError:
        return None


def _read_nvidia_gpu(nvidia_smi_path: str | None, cuda_devices: int) -> dict[str, Any]:
    empty = {
        "available": False,
        "name": "",
        "util_pct": 0.0,
        "vram_used_bytes": 0,
        "vram_total_bytes": 0,
        "vram_pct": 0.0,
        "temp_c": None,
        "power_w": None,
        "compute_device": active_compute_device(),
        "cuda_devices": cuda_devices,
    }
    if not nvidia_smi_path:
        return empty
    try:
        res = subprocess.run(
            [
                nvidia_smi_path,
                "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=2.5,
            creationflags=_SUBPROCESS_FLAGS,
        )
        if res.returncode != 0 or not res.stdout.strip():
            return empty
        first = res.stdout.strip().splitlines()[0]
        parts = [p.strip() for p in first.split(",")]
        name = parts[0] if parts else "NVIDIA GPU"
        util = _parse_float(parts[1]) if len(parts) > 1 else 0.0
        mem_used_mb = _parse_float(parts[2]) if len(parts) > 2 else 0.0
        mem_total_mb = _parse_float(parts[3]) if len(parts) > 3 else 0.0
        temp_c = _parse_float(parts[4]) if len(parts) > 4 else None
        power_w = _parse_float(parts[5]) if len(parts) > 5 else None

        used_b = int(max(0.0, (mem_used_mb or 0.0)) * _MB)
        total_b = int(max(0.0, (mem_total_mb or 0.0)) * _MB)
        vram_pct = round((used_b / total_b) * 100.0, 1) if total_b > 0 else 0.0

        return {
            "available": True,
            "name": name,
            "util_pct": round(max(0.0, min(100.0, util or 0.0)), 1),
            "vram_used_bytes": used_b,
            "vram_total_bytes": total_b,
            "vram_pct": vram_pct,
            "temp_c": round(temp_c, 1) if temp_c is not None else None,
            "power_w": round(power_w, 1) if power_w is not None else None,
            "compute_device": active_compute_device(),
            "cuda_devices": max(1, cuda_devices),
        }
    except Exception:
        return empty


def _compute_pressure(cpu_pct: float, ram_pct: float, gpu: dict[str, Any]) -> dict[str, str]:
    vram_pct = float(gpu.get("vram_pct") or 0.0) if gpu.get("available") else 0.0
    gpu_pct = float(gpu.get("util_pct") or 0.0) if gpu.get("available") else 0.0

    if vram_pct >= 88.0 or ram_pct >= 90.0:
        reason = "VRAM nearly full" if vram_pct >= 88.0 else "System RAM nearly full"
        return {
            "level": "high_pressure",
            "tone": "danger",
            "label": f"High Pressure ({reason})",
            "advice": "Wait for current AI or video tasks to finish before launching another heavy tool.",
        }
    if max(cpu_pct, gpu_pct) >= 80.0 or max(ram_pct, vram_pct) >= 75.0:
        return {
            "level": "heavy",
            "tone": "warning",
            "label": "Heavy Load",
            "advice": "System is actively processing heavy media or AI workloads.",
        }
    if max(cpu_pct, gpu_pct) >= 35.0 or max(ram_pct, vram_pct) >= 55.0:
        return {
            "level": "moderate",
            "tone": "info",
            "label": "Moderate",
            "advice": "Plenty of headroom available for studio tasks.",
        }
    return {
        "level": "idle",
        "tone": "accent",
        "label": "Cool & Ready",
        "advice": "Hardware is idle and ready for rendering, transcription, or AI voice jobs.",
    }


class HardwareMonitor:
    """Thread-safe demand-driven telemetry collector with 60-sample history & session peaks."""

    def __init__(self, max_points: int = 60, min_interval_sec: float = 0.9) -> None:
        self._lock = threading.Lock()
        self._history: deque[dict[str, Any]] = deque(maxlen=max_points)
        self._min_interval = min_interval_sec
        self._last_sample_mono = 0.0
        self._prev_cpu: tuple[int, int] | None = None
        self._nvidia_smi = shutil.which("nvidia-smi")
        self._cuda_devices: int | None = None
        self._last_payload: dict[str, Any] | None = None
        self._peaks: dict[str, float] = {
            "cpu_pct": 0.0,
            "ram_pct": 0.0,
            "gpu_pct": 0.0,
            "vram_pct": 0.0,
            "gpu_temp_c": 0.0,
        }

    def _compute_cpu_pct(self) -> float:
        cur = _read_cpu_times()
        if cur is None:
            return 0.0
        if self._prev_cpu is None:
            self._prev_cpu = cur
            time.sleep(0.05)
            cur2 = _read_cpu_times()
            if cur2 is None:
                return 0.0
            cur = cur2
        prev_idle, prev_total = self._prev_cpu
        cur_idle, cur_total = cur
        self._prev_cpu = cur
        delta_total = cur_total - prev_total
        delta_idle = cur_idle - prev_idle
        if delta_total <= 0:
            return 0.0
        busy = max(0.0, min(100.0, ((delta_total - delta_idle) / delta_total) * 100.0))
        return round(busy, 1)

    def sample(self, force: bool = False) -> dict[str, Any]:
        with self._lock:
            now_mono = time.monotonic()
            if (
                not force
                and self._last_payload is not None
                and (now_mono - self._last_sample_mono) < self._min_interval
            ):
                return dict(self._last_payload)

            cpu_pct = self._compute_cpu_pct()
            mem = _read_memory()
            if self._cuda_devices is None:
                self._cuda_devices = get_cuda_device_count()
            gpu = _read_nvidia_gpu(self._nvidia_smi, self._cuda_devices)
            pressure = _compute_pressure(cpu_pct, float(mem["percent"]), gpu)

            self._peaks["cpu_pct"] = max(self._peaks["cpu_pct"], cpu_pct)
            self._peaks["ram_pct"] = max(self._peaks["ram_pct"], float(mem["percent"]))
            if gpu["available"]:
                self._peaks["gpu_pct"] = max(self._peaks["gpu_pct"], float(gpu["util_pct"]))
                self._peaks["vram_pct"] = max(self._peaks["vram_pct"], float(gpu["vram_pct"]))
                if gpu["temp_c"] is not None:
                    self._peaks["gpu_temp_c"] = max(self._peaks["gpu_temp_c"], float(gpu["temp_c"]))

            point = {
                "t": datetime.now().strftime("%H:%M:%S"),
                "cpu_pct": cpu_pct,
                "ram_pct": float(mem["percent"]),
                "gpu_pct": float(gpu["util_pct"]) if gpu["available"] else 0.0,
                "vram_pct": float(gpu["vram_pct"]) if gpu["available"] else 0.0,
            }
            self._history.append(point)
            self._last_sample_mono = now_mono

            payload = {
                "timestamp": time.time(),
                "cpu": {
                    "percent": cpu_pct,
                    "cores": max(1, int(os.cpu_count() or 1)),
                },
                "ram": mem,
                "gpu": gpu,
                "pressure": pressure,
                "peaks": {k: round(v, 1) for k, v in self._peaks.items()},
                "history": list(self._history),
            }
            self._last_payload = payload
            return dict(payload)


hardware_monitor = HardwareMonitor()
