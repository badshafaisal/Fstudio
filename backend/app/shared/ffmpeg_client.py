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
from backend.app.shared.ffmpeg_nvenc import resolve_nvenc_ffmpeg_exe
from backend.app.shared.gpu_detect import active_compute_device

_PREVIEW_LOCKS_GUARD = threading.Lock()
_PREVIEW_LOCKS: dict[str, threading.Lock] = {}
_PREVIEW_BUILD_SEM = threading.Semaphore(2)


def _get_preview_lock(key: str) -> threading.Lock:
    with _PREVIEW_LOCKS_GUARD:
        lock = _PREVIEW_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _PREVIEW_LOCKS[key] = lock
        return lock


def get_portable_env() -> dict[str, str]:
    """Build subprocess environment confined strictly to Fstudio portable runtimes & caches."""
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


def delete_preview_and_thumb_caches(target: Path, logical_rel: str) -> int:
    """Delete cached MP4 preview proxy & JPEG thumbnail for a file or every file inside a folder."""
    from backend.app.shared.thumb_service import remove_media_thumbnail

    clean_rel = (logical_rel or "").strip().replace("\\", "/").strip("/")
    if not clean_rel or not target.exists():
        return 0

    previews_dir = settings.resolved_cache_dir / "previews"
    freed = 0

    def _clean_single(fpath: Path, rel_posix: str) -> int:
        local_freed = 0
        if previews_dir.is_dir():
            digest = hashlib.sha1(rel_posix.encode("utf-8")).hexdigest()[:20]
            pcache = previews_dir / f"{digest}.mp4"
            if pcache.is_file():
                try:
                    local_freed += int(pcache.stat().st_size)
                    pcache.unlink()
                except OSError:
                    pass
        local_freed += remove_media_thumbnail(fpath, f"project::{rel_posix}")
        return local_freed

    if target.is_file():
        return _clean_single(target, clean_rel)

    if target.is_dir():
        stack = [target]
        while stack:
            cur = stack.pop()
            try:
                with os.scandir(cur) as it:
                    for entry in it:
                        try:
                            if entry.is_symlink():
                                continue
                            ep = Path(entry.path)
                            if entry.is_dir(follow_symlinks=False):
                                stack.append(ep)
                            elif entry.is_file(follow_symlinks=False):
                                sub = ep.relative_to(target).as_posix()
                                freed += _clean_single(ep, f"{clean_rel}/{sub}")
                        except OSError:
                            continue
            except OSError:
                continue
    return freed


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


_ALPHA_PIX_FMT_PREFIXES = ("yuva", "rgba", "bgra", "argb", "abgr", "gbrap", "ya")


def _probe_video_alpha_meta(src_file: Path, env: dict[str, str]) -> tuple[bool, int, int, str]:
    """Return (has_alpha, width, height, fps_str) for the first video stream."""
    ffprobe = resolve_ffprobe_exe()
    if not ffprobe:
        return False, 0, 0, "30"
    try:
        res = subprocess.run(
            [
                ffprobe,
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=pix_fmt,width,height,r_frame_rate",
                "-of",
                "json",
                str(src_file),
            ],
            capture_output=True,
            text=True,
            env=env,
            timeout=10,
        )
        if res.returncode != 0 or not res.stdout.strip():
            return False, 0, 0, "30"
        streams = json.loads(res.stdout).get("streams") or []
        if not streams:
            return False, 0, 0, "30"
        st = streams[0]
        pix_fmt = str(st.get("pix_fmt") or "").lower()
        has_alpha = pix_fmt.startswith(_ALPHA_PIX_FMT_PREFIXES)
        w = int(st.get("width") or 0)
        h = int(st.get("height") or 0)
        fps_str = str(st.get("r_frame_rate") or "30")
        if fps_str in {"0/0", "0", ""}:
            fps_str = "30"
        return has_alpha, w, h, fps_str
    except Exception:
        return False, 0, 0, "30"


def generate_minimal_preview_mp4(
    src_file: Path,
    preview_dest: Path,
    env: dict[str, str] | None = None,
    on_proc: Callable[[subprocess.Popen | None], None] | None = None,
    is_cancelled: Callable[[], bool] | None = None,
) -> bool:
    """
    Create a lightweight 480p H.264/AAC MP4 proxy in cache/previews/ for browser playback.
    When the source carries an alpha channel (e.g. ProRes 4444 / PNG .mov subtitles),
    composites the browser-only proxy over a subtle transparency checkerboard so users
    can visually confirm alpha transparency inside Media Gallery (source .mov untouched).
    """
    run_env = env or get_portable_env()
    ffmpeg_exe = resolve_ffmpeg_exe()
    tmp_preview = preview_dest.with_suffix(".tmp.mp4")

    has_alpha, src_w, src_h, fps_str = _probe_video_alpha_meta(src_file, run_env)
    if has_alpha:
        grid = "36x64" if (src_h > src_w > 0) else "64x36"
        cmd = [
            ffmpeg_exe,
            "-y",
            "-f",
            "lavfi",
            "-i",
            (
                f"color=c=#1c1c21:s={grid}:r={fps_str}:d=0.05,"
                "geq=r=if(mod(X+Y\\,2)\\,38\\,24):g=if(mod(X+Y\\,2)\\,38\\,24):b=if(mod(X+Y\\,2)\\,44\\,30),"
                "loop=-1:size=1:start=0"
            ),
            "-i",
            str(src_file),
            "-filter_complex",
            (
                "[1:v]scale='min(854,iw)':-2[fg];"
                "[0:v][fg]scale2ref=flags=neighbor[bg][fg2];"
                "[bg][fg2]overlay=0:0:shortest=1,format=yuv420p[vout]"
            ),
            "-map",
            "[vout]",
            "-map",
            "1:a?",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "26",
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
    else:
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
        env=run_env,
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
    """Return cached MP4 preview, optionally generating on demand with a per-file lock & concurrency cap."""
    preview_file = preview_cache_path(rel_posix)
    if preview_file.is_file():
        return preview_file
    if auto_build and target.suffix.lower() in {".mov", ".mkv", ".avi"}:
        lock = _get_preview_lock(rel_posix)
        with lock:
            if not preview_file.is_file():
                with _PREVIEW_BUILD_SEM:
                    if not preview_file.is_file():
                        generate_minimal_preview_mp4(target, preview_file)
    return preview_file if preview_file.is_file() else None


_DNXHR_MODE_PROFILES: dict[str, str] = {
    "davinci_dnxhr_lb": "dnxhr_lb",
    "davinci_dnxhr": "dnxhr_sq",
    "davinci_dnxhr_sq": "dnxhr_sq",
    "davinci_dnxhr_hq": "dnxhr_hq",
}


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
    nvenc_exe = ""
    if mode == "davinci_h264" and active_compute_device() == "cuda":
        nvenc_exe, _ = resolve_nvenc_ffmpeg_exe(ffmpeg_exe, "h264_nvenc")
    duration = probe_duration_seconds(src_file, run_env)

    def build_cmd(use_nvenc: bool) -> list[str]:
        chosen_exe = nvenc_exe if (use_nvenc and nvenc_exe) else ffmpeg_exe
        base_cmd = [chosen_exe, "-y", "-i", str(src_file)]
        if mode in _DNXHR_MODE_PROFILES:
            codec_args = [
                "-c:v", "dnxhd",
                "-profile:v", _DNXHR_MODE_PROFILES[mode],
                "-pix_fmt", "yuv422p",
                "-c:a", "pcm_s16le",
                "-ar", "48000",
                "-movflags", "+faststart",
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

    use_gpu = bool(mode == "davinci_h264" and nvenc_exe)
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
