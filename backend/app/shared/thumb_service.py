"""Fast, semaphore-guarded, disk-cached thumbnail generator for videos and images.

Prevents Chromium SIGILL / WebMediaPlayer OOM crashes in large projects by serving
lightweight ~15-25 KB JPEG poster thumbnails for Media Bin cards instead of mounting
dozens of simultaneous <video> decoders or multi-megabyte 4K raw images.
"""

import hashlib
import os
from pathlib import Path
import subprocess
import threading
from PIL import Image, ImageOps
from backend.app.core.config import settings
from backend.app.shared.ffmpeg_client import (
    get_portable_env,
    preview_cache_path,
    resolve_ffmpeg_exe,
)
from backend.app.shared.file_helpers import IMAGE_EXTS, VIDEO_EXTS

_THUMB_SEM = threading.Semaphore(3)
_LOCK_GUARD = threading.Lock()
_THUMB_LOCKS: dict[str, threading.Lock] = {}
_SUBPROCESS_FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0

_MAX_THUMB_W = 480
_MAX_THUMB_H = 300
_SMALL_IMAGE_PASSTHROUGH_BYTES = 80 * 1024


def _get_thumb_lock(key: str) -> threading.Lock:
    with _LOCK_GUARD:
        lock = _THUMB_LOCKS.get(key)
        if lock is None:
            if len(_THUMB_LOCKS) > 512:
                _THUMB_LOCKS.clear()
            lock = threading.Lock()
            _THUMB_LOCKS[key] = lock
        return lock


def thumbnails_cache_dir() -> Path:
    d = settings.resolved_cache_dir / "thumbnails"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _thumb_dest(cache_key: str, mtime_ns: int, size: int) -> Path:
    raw = f"{cache_key}|{mtime_ns}|{size}".encode("utf-8")
    digest = hashlib.sha1(raw).hexdigest()[:24]
    return thumbnails_cache_dir() / f"{digest}.jpg"


def _build_image_thumb(src: Path, dest: Path) -> bool:
    tmp = dest.with_suffix(".tmp.jpg")
    try:
        with Image.open(src) as img:
            img = ImageOps.exif_transpose(img)
            img.thumbnail((_MAX_THUMB_W, _MAX_THUMB_H), Image.Resampling.LANCZOS)
            if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
                rgba = img.convert("RGBA")
                bg = Image.new("RGB", rgba.size, (26, 26, 32))
                bg.paste(rgba, mask=rgba.getchannel("A"))
                out = bg
            elif img.mode != "RGB":
                out = img.convert("RGB")
            else:
                out = img
            out.save(tmp, format="JPEG", quality=82, optimize=True)
        os.replace(tmp, dest)
        return True
    except Exception:
        tmp.unlink(missing_ok=True)
        return False


def _run_ffmpeg_frame(src: Path, tmp: Path, seek_sec: str, run_env: dict[str, str]) -> bool:
    ffmpeg_exe = resolve_ffmpeg_exe()
    cmd = [
        ffmpeg_exe,
        "-y",
        "-ss",
        seek_sec,
        "-i",
        str(src),
        "-frames:v",
        "1",
        "-vf",
        f"scale='min({_MAX_THUMB_W},iw)':'min({_MAX_THUMB_H},ih)':force_original_aspect_ratio=decrease",
        "-q:v",
        "4",
        "-loglevel",
        "error",
        str(tmp),
    ]
    try:
        res = subprocess.run(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env=run_env,
            timeout=12,
            creationflags=_SUBPROCESS_FLAGS,
        )
        return res.returncode == 0 and tmp.is_file() and tmp.stat().st_size > 0
    except Exception:
        return False


def _build_video_thumb(src: Path, dest: Path, preview_key: str) -> bool:
    # Fast-path: if a lightweight MP4 preview proxy already exists, grab frame from it
    probe_src = src
    if preview_key:
        candidate = preview_cache_path(preview_key)
        if candidate.is_file():
            probe_src = candidate

    tmp = dest.with_suffix(".tmp.jpg")
    run_env = get_portable_env()
    try:
        ok = _run_ffmpeg_frame(probe_src, tmp, "0.5", run_env)
        if not ok:
            tmp.unlink(missing_ok=True)
            ok = _run_ffmpeg_frame(probe_src, tmp, "0", run_env)
        if not ok and probe_src != src:
            tmp.unlink(missing_ok=True)
            ok = _run_ffmpeg_frame(src, tmp, "0", run_env)
        if ok and tmp.is_file():
            os.replace(tmp, dest)
            return True
        tmp.unlink(missing_ok=True)
        return False
    except Exception:
        tmp.unlink(missing_ok=True)
        return False


def ensure_media_thumbnail(
    src_file: Path,
    cache_key: str,
    preview_key: str = "",
) -> tuple[Path, str] | None:
    """Return (thumbnail_path, mime_type) for a video or image file, generating & caching once."""
    if not src_file.is_file():
        return None

    ext = src_file.suffix.lower()
    if ext == ".svg":
        return src_file, "image/svg+xml"

    try:
        st = src_file.stat()
    except OSError:
        return None

    if ext in IMAGE_EXTS and st.st_size <= _SMALL_IMAGE_PASSTHROUGH_BYTES:
        mime = {
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".webp": "image/webp",
            ".gif": "image/gif",
        }.get(ext, "application/octet-stream")
        return src_file, mime

    if ext not in IMAGE_EXTS and ext not in VIDEO_EXTS:
        return None

    dest = _thumb_dest(cache_key, int(st.st_mtime_ns), int(st.st_size))
    if dest.is_file():
        return dest, "image/jpeg"

    lock = _get_thumb_lock(dest.name)
    with lock:
        if dest.is_file():
            return dest, "image/jpeg"
        with _THUMB_SEM:
            if dest.is_file():
                return dest, "image/jpeg"
            ok = (
                _build_image_thumb(src_file, dest)
                if ext in IMAGE_EXTS
                else _build_video_thumb(src_file, dest, preview_key)
            )
            if ok and dest.is_file():
                return dest, "image/jpeg"

    # Graceful fallback to original image if PIL couldn't decode a rare variant
    if ext in IMAGE_EXTS:
        return src_file, "application/octet-stream"
    return None


def remove_media_thumbnail(src_file: Path, cache_key: str) -> int:
    """Remove cached thumbnail for src_file if present; returns bytes freed."""
    thumbs_dir = settings.resolved_cache_dir / "thumbnails"
    if not thumbs_dir.is_dir():
        return 0
    try:
        st = src_file.stat()
    except OSError:
        return 0
    raw = f"{cache_key}|{int(st.st_mtime_ns)}|{int(st.st_size)}".encode("utf-8")
    digest = hashlib.sha1(raw).hexdigest()[:24]
    candidate = thumbs_dir / f"{digest}.jpg"
    if not candidate.is_file():
        return 0
    try:
        sz = int(candidate.stat().st_size)
        candidate.unlink()
        return sz
    except OSError:
        return 0
