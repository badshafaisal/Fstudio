import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import threading
from typing import Callable
from backend.app.core.config import settings
from backend.app.core.job_queue import terminate_subprocess
from backend.app.shared.gpu_detect import active_compute_device

_PREVIEW_LOCKS_GUARD = threading.Lock()
_PREVIEW_LOCKS: dict[str, threading.Lock] = {}


def _get_preview_lock(key: str) -> threading.Lock:
    with _PREVIEW_LOCKS_GUARD:
        lock = _PREVIEW_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _PREVIEW_LOCKS[key] = lock
        return lock


def get_portable_env() -> dict[str, str]:
    """Build subprocess environment confined strictly to StudioOS portable runtimes & caches."""
    env = os.environ.copy()
    tmp_dir = settings.resolved_cache_dir / "tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    env["TMPDIR"] = str(tmp_dir)
    env["TMP"] = str(tmp_dir)
    env["TEMP"] = str(tmp_dir)

    ffmpeg_dir = settings.resolved_runtime_dir / "ffmpeg"
    if ffmpeg_dir.is_dir():
        env["PATH"] = f"{ffmpeg_dir}{os.pathsep}{env.get('PATH', '')}"
    return env


def resolve_ffmpeg_exe() -> str:
    if settings.ffmpeg_bin.is_file():
        return str(settings.ffmpeg_bin)
    found = shutil.which("ffmpeg")
    if found:
        return found
    raise RuntimeError("Portable FFmpeg not found in runtime/ffmpeg.")


def resolve_ffprobe_exe() -> str | None:
    if settings.ffprobe_bin.is_file():
        return str(settings.ffprobe_bin)
    return shutil.which("ffprobe")


def preview_cache_path(rel_posix_path: str) -> Path:
    previews_dir = settings.resolved_cache_dir / "previews"
    previews_dir.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha1(rel_posix_path.encode("utf-8")).hexdigest()[:20]
    return previews_dir / f"{digest}.mp4"


def remap_preview_cache(old_rel_posix: str, new_rel_posix: str) -> None:
    old_cache = preview_cache_path(old_rel_posix)
    if old_cache.is_file():
        new_cache = preview_cache_path(new_rel_posix)
        try:
            shutil.move(str(old_cache), str(new_cache))
        except OSError:
            pass


def probe_duration_seconds(media_path: Path, env: dict[str, str] | None = None) -> float:
    ffprobe = resolve_ffprobe_exe()
    if not ffprobe:
        return 0.0
    try:
        res = subprocess.run(
            [
                ffprobe,
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(media_path),
            ],
            capture_output=True,
            text=True,
            env=env or get_portable_env(),
            timeout=15,
        )
        if res.returncode == 0 and res.stdout.strip():
            return max(0.0, float(res.stdout.strip()))
    except Exception:
        pass
    return 0.0


def probe_media_info(media_path: Path) -> dict:
    ffprobe = resolve_ffprobe_exe()
    if not ffprobe:
        return {}
    res = subprocess.run(
        [
            ffprobe,
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(media_path),
        ],
        capture_output=True,
        text=True,
        env=get_portable_env(),
        timeout=20,
    )
    if res.returncode != 0 or not res.stdout.strip():
        return {}
    try:
        data = json.loads(res.stdout)
    except json.JSONDecodeError:
        return {}

    fmt = data.get("format") or {}
    streams = data.get("streams") or []
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    fps = None
    if v_stream and v_stream.get("r_frame_rate"):
        try:
            num, den = v_stream["r_frame_rate"].split("/")
            fps = round(float(num) / float(den), 2) if float(den) else None
        except Exception:
            fps = None

    return {
        "duration": float(fmt["duration"]) if fmt.get("duration") else None,
        "bitrate": int(fmt["bit_rate"]) if fmt.get("bit_rate") else None,
        "width": v_stream.get("width") if v_stream else None,
        "height": v_stream.get("height") if v_stream else None,
        "fps": fps,
        "video_codec": v_stream.get("codec_name") if v_stream else None,
        "audio_codec": a_stream.get("codec_name") if a_stream else None,
        "sample_rate": int(a_stream["sample_rate"]) if a_stream and a_stream.get("sample_rate") else None,
    }


def generate_minimal_preview_mp4(
    src_file: Path,
    preview_dest: Path,
    env: dict[str, str] | None = None,
    on_proc: Callable[[subprocess.Popen | None], None] | None = None,
    is_cancelled: Callable[[], bool] | None = None,
) -> bool:
    """Create a lightweight 480p H.264/AAC MP4 proxy in cache/previews/ for browser playback."""
    ffmpeg_exe = resolve_ffmpeg_exe()
    tmp_preview = preview_dest.with_suffix(".tmp.mp4")
    cmd = [
        ffmpeg_exe,
        "-y",
        "-i",
        str(src_file),
        "-vf",
        "scale='min(854,iw)':-2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "28",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-movflags",
        "+faststart",
        "-loglevel",
        "error",
        str(tmp_preview),
    ]
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        env=env or get_portable_env(),
    )
    if on_proc:
        on_proc(proc)
    try:
        rc = proc.wait()
        cancelled = is_cancelled() if is_cancelled else False
        if rc == 0 and tmp_preview.is_file() and not cancelled:
            shutil.move(str(tmp_preview), str(preview_dest))
            return True
        tmp_preview.unlink(missing_ok=True)
        return False
    finally:
        if on_proc:
            on_proc(None)


def ensure_preview_mp4(target: Path, rel_posix: str, auto_build: bool = True) -> Path | None:
    """Return cached MP4 preview, optionally generating on demand with a per-file lock."""
    preview_file = preview_cache_path(rel_posix)
    if preview_file.is_file():
        return preview_file
    if auto_build and target.suffix.lower() in {".mov", ".mkv", ".avi"}:
        lock = _get_preview_lock(rel_posix)
        with lock:
            if not preview_file.is_file():
                generate_minimal_preview_mp4(target, preview_file)
    return preview_file if preview_file.is_file() else None


def run_ffmpeg_convert(
    src_file: Path,
    dest_file: Path,
    mode: str,
    env: dict[str, str] | None = None,
    on_progress: Callable[[float], None] | None = None,
    on_proc: Callable[[subprocess.Popen | None], None] | None = None,
    is_cancelled: Callable[[], bool] | None = None,
    on_fallback: Callable[[], None] | None = None,
) -> None:
    """Convert media with portable FFmpeg supporting GPU NVENC + clean CPU fallback."""
    run_env = env or get_portable_env()
    ffmpeg_exe = resolve_ffmpeg_exe()
    duration = probe_duration_seconds(src_file, run_env)

    def build_cmd(use_nvenc: bool) -> list[str]:
        base_cmd = [ffmpeg_exe, "-y", "-i", str(src_file)]
        if mode == "davinci_dnxhr":
            codec_args = [
                "-c:v", "dnxhd",
                "-profile:v", "dnxhr_sq",
                "-pix_fmt", "yuv422p",
                "-c:a", "pcm_s16le",
                "-ar", "48000",
            ]
        elif mode == "davinci_h264":
            if use_nvenc:
                codec_args = [
                    "-c:v", "h264_nvenc",
                    "-preset", "p5",
                    "-cq", "19",
                    "-pix_fmt", "yuv420p",
                    "-c:a", "pcm_s16le",
                    "-ar", "48000",
                ]
            else:
                codec_args = [
                    "-c:v", "libx264",
                    "-preset", "medium",
                    "-crf", "18",
                    "-pix_fmt", "yuv420p",
                    "-c:a", "pcm_s16le",
                    "-ar", "48000",
                ]
        elif mode == "audio_mp3":
            codec_args = ["-vn", "-c:a", "libmp3lame", "-q:a", "2"]
        else:
            codec_args = ["-vn", "-c:a", "pcm_s16le", "-ar", "48000"]

        return [
            *base_cmd,
            *codec_args,
            "-progress", "pipe:1",
            "-nostats",
            "-loglevel", "error",
            str(dest_file),
        ]

    def execute(cmd: list[str]) -> tuple[int, str]:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=run_env,
        )
        if on_proc:
            on_proc(proc)
        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                if is_cancelled and is_cancelled():
                    terminate_subprocess(proc)
                    return -1, "Cancelled"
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
            return rc, stderr_out
        finally:
            if on_proc:
                on_proc(None)

    use_gpu = mode == "davinci_h264" and active_compute_device() == "cuda"
    rc, err = execute(build_cmd(use_nvenc=use_gpu))
    cancelled = is_cancelled() if is_cancelled else False
    if rc != 0 and use_gpu and not cancelled:
        if on_fallback:
            on_fallback()
        rc, err = execute(build_cmd(use_nvenc=False))

    if is_cancelled and is_cancelled():
        dest_file.unlink(missing_ok=True)
        raise RuntimeError("Conversion cancelled by user.")
    if rc != 0:
        dest_file.unlink(missing_ok=True)
        raise RuntimeError(f"FFmpeg conversion failed: {err or f'exit code {rc}'}")
