from pathlib import Path
import shutil
import subprocess
from typing import Callable
from backend.app.core.config import settings
from backend.app.core.job_queue import terminate_subprocess
from backend.app.shared.ffmpeg_client import get_portable_env, resolve_ffmpeg_exe
from .ass_builder import build_ass
from .schemas import SubtitleDraft


def render_alpha_mov(
    draft: SubtitleDraft,
    dest_mov: Path,
    work_dir: Path,
    on_progress: Callable[[float], None] | None = None,
    on_proc: Callable[[subprocess.Popen | None], None] | None = None,
    is_cancelled: Callable[[], bool] | None = None,
) -> None:
    """
    Render DaVinci Resolve-ready transparent ProRes 4444 .mov (yuva444p10le)
    from normalized ASS subtitles using portable FFmpeg + libass.

    Runs FFmpeg with cwd=work_dir and '-vf format=rgba,ass=subs.ass' so
    paths work 100% cleanly on both Windows (C:\\) and Linux regardless of spaces.
    """
    work_dir.mkdir(parents=True, exist_ok=True)
    ass_path = work_dir / "subs.ass"
    ass_path.write_text(build_ass(draft), encoding="utf-8")

    # Determine render duration cleanly
    last_end = max((float(s.end) for s in draft.segments), default=0.0)
    duration = max(float(draft.duration or 0.0), last_end + 0.35, 1.0)

    w = int(draft.canvas_width)
    h = int(draft.canvas_height)
    fps = int(draft.fps or 30)

    ffmpeg_exe = resolve_ffmpeg_exe()
    tmp_mov = work_dir / f"{dest_mov.stem}.tmp.mov"

    cmd = [
        ffmpeg_exe,
        "-y",
        "-f",
        "lavfi",
        "-i",
        f"color=c=black@0.0:s={w}x{h}:r={fps}:d={duration:.3f}",
        "-vf",
        "format=rgba,ass=subs.ass",
        "-c:v",
        "prores_ks",
        "-profile:v",
        "4444",
        "-pix_fmt",
        "yuva444p10le",
        "-r",
        str(fps),
        "-progress",
        "pipe:1",
        "-nostats",
        "-loglevel",
        "error",
        str(tmp_mov),
    ]

    proc = subprocess.Popen(
        cmd,
        cwd=str(work_dir),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=get_portable_env(),
    )
    if on_proc:
        on_proc(proc)
    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            if is_cancelled and is_cancelled():
                terminate_subprocess(proc)
                tmp_mov.unlink(missing_ok=True)
                raise RuntimeError("Alpha .mov render cancelled by user.")
            line = line.strip()
            if line.startswith("out_time_us=") and duration > 0 and on_progress:
                try:
                    us = int(line.split("=", 1)[1])
                    pct = min(99.5, max(0.0, (us / 1_000_000.0) / duration * 100.0))
                    on_progress(round(pct, 1))
                except ValueError:
                    pass
            elif line == "progress=end" and on_progress:
                on_progress(100.0)

        stderr_out = proc.stderr.read().strip() if proc.stderr else ""
        rc = proc.wait()
        if is_cancelled and is_cancelled():
            tmp_mov.unlink(missing_ok=True)
            raise RuntimeError("Alpha .mov render cancelled by user.")
        if rc != 0 or not tmp_mov.is_file():
            tmp_mov.unlink(missing_ok=True)
            raise RuntimeError(f"Alpha .mov render failed: {stderr_out or f'FFmpeg exit {rc}'}")

        dest_mov.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(tmp_mov), str(dest_mov))
    finally:
        if on_proc:
            on_proc(None)


def check_alpha_render_support() -> dict:
    """Inspect portable FFmpeg for libass and prores_ks encoder support."""
    try:
        ffmpeg_exe = resolve_ffmpeg_exe()
        env = get_portable_env()
        flt = subprocess.run(
            [ffmpeg_exe, "-hide_banner", "-filters"],
            capture_output=True,
            text=True,
            env=env,
            timeout=10,
        ).stdout
        enc = subprocess.run(
            [ffmpeg_exe, "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            env=env,
            timeout=10,
        ).stdout
        has_ass = any(" ass " in line for line in flt.splitlines())
        has_prores = any("prores_ks" in line for line in enc.splitlines())
        return {
            "ready": has_ass and has_prores,
            "libass": has_ass,
            "prores_4444": has_prores,
            "cache_dir": str(settings.resolved_cache_dir / "hf" / "whisper"),
        }
    except Exception:
        return {
            "ready": False,
            "libass": False,
            "prores_4444": False,
            "cache_dir": str(settings.resolved_cache_dir / "hf" / "whisper"),
        }
