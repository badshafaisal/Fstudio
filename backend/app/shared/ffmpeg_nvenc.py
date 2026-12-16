"""
Shared 3-tier NVENC FFmpeg runtime resolver for Fstudio:
  1. Primary: pinned portable runtime/ffmpeg/ffmpeg
  2. Safety net: if portable FFmpeg fails with an NVIDIA driver/NVENC API mismatch,
     probe any already-installed system ffmpeg strictly for NVENC encoding.
  3. Universal fallback: callers fall back to portable CPU encoders (libx264/libx265).
"""

from __future__ import annotations

from functools import lru_cache
import os
from pathlib import Path
import subprocess
from typing import Any
from backend.app.core.config import settings


def _minimal_env() -> dict[str, str]:
    env = os.environ.copy()
    tmp_dir = settings.resolved_cache_dir / "tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    env["TMPDIR"] = str(tmp_dir)
    env["TMP"] = str(tmp_dir)
    env["TEMP"] = str(tmp_dir)
    return env


def _find_alternate_ffmpeg(primary_exe: str) -> list[str]:
    try:
        primary_res = Path(primary_exe).resolve()
    except OSError:
        primary_res = Path(primary_exe)
    candidates: list[str] = []
    seen: set[Path] = {primary_res}
    names = ["ffmpeg.exe", "ffmpeg"] if os.name == "nt" else ["ffmpeg"]
    search_dirs = (os.environ.get("PATH") or "").split(os.pathsep)
    if os.name != "nt":
        search_dirs.extend(["/usr/bin", "/usr/local/bin"])
    for d in search_dirs:
        if not d:
            continue
        for nm in names:
            p = Path(d) / nm
            if not p.is_file() or not os.access(p, os.X_OK):
                continue
            try:
                rp = p.resolve()
            except OSError:
                continue
            if rp not in seen:
                seen.add(rp)
                candidates.append(str(rp))
    return candidates


def probe_nvenc_encoder(ffmpeg_exe: str, encoder: str) -> tuple[bool, str]:
    """Run a 1-frame null encode to verify NVENC initializes against the host NVIDIA driver."""
    try:
        res = subprocess.run(
            [
                ffmpeg_exe,
                "-hide_banner",
                "-loglevel", "warning",
                "-f", "lavfi",
                "-i", "color=c=black:s=256x144:r=24:d=0.05",
                "-frames:v", "1",
                "-c:v", encoder,
                "-pix_fmt", "yuv420p",
                "-f", "null",
                "NUL" if ffmpeg_exe.lower().endswith(".exe") else "/dev/null",
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=_minimal_env(),
            timeout=10,
        )
        if res.returncode == 0:
            return True, ""
        lines = [ln.strip() for ln in (res.stderr or "").splitlines() if ln.strip()]
        driver_lines = [
            ln for ln in lines
            if any(k in ln.lower() for k in ("driver", "nvenc api", "minimum required", "cuda"))
        ]
        picked = driver_lines[:2] or lines[:2] or [f"Exit code {res.returncode}"]
        return False, " | ".join(picked)
    except Exception as exc:
        return False, str(exc)


@lru_cache(maxsize=4)
def detect_nvenc_runtime(primary_ffmpeg: str, compiled_h264: bool = True, compiled_hevc: bool = True) -> dict[str, Any]:
    """Probe portable FFmpeg NVENC once per process, falling back to system ffmpeg on driver mismatch."""
    nvenc_working: list[str] = []
    reason = ""
    candidates = [e for e, ok in (("h264_nvenc", compiled_h264), ("hevc_nvenc", compiled_hevc)) if ok]
    for enc_name in candidates:
        ok, err = probe_nvenc_encoder(primary_ffmpeg, enc_name)
        if ok:
            nvenc_working.append(enc_name)
        elif not reason:
            reason = err

    if nvenc_working:
        return {
            "nvenc_available": True,
            "nvenc_encoders": nvenc_working,
            "nvenc_ffmpeg_exe": primary_ffmpeg,
            "nvenc_source": "portable",
            "nvenc_reason": "",
        }

    if "driver" in reason.lower() or "nvenc api" in reason.lower():
        for alt_exe in _find_alternate_ffmpeg(primary_ffmpeg):
            alt_ok = [e for e in ("h264_nvenc", "hevc_nvenc") if probe_nvenc_encoder(alt_exe, e)[0]]
            if alt_ok:
                return {
                    "nvenc_available": True,
                    "nvenc_encoders": alt_ok,
                    "nvenc_ffmpeg_exe": alt_exe,
                    "nvenc_source": "system",
                    "nvenc_reason": reason,
                }

    return {
        "nvenc_available": False,
        "nvenc_encoders": [],
        "nvenc_ffmpeg_exe": "",
        "nvenc_source": "",
        "nvenc_reason": reason,
    }


def resolve_nvenc_ffmpeg_exe(primary_ffmpeg: str, encoder: str = "h264_nvenc") -> tuple[str, str]:
    """Return (ffmpeg_exe, source) for NVENC if usable, else ('', '')."""
    info = detect_nvenc_runtime(primary_ffmpeg, True, True)
    if info["nvenc_available"] and encoder in info["nvenc_encoders"]:
        return str(info["nvenc_ffmpeg_exe"]), str(info["nvenc_source"])
    return "", ""
