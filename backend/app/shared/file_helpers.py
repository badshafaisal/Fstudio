from pathlib import Path
import re

VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".avi"}
AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"}
SUBTITLE_EXTS = {".srt", ".vtt", ".ass"}
TEXT_EXTS = {".txt", ".md", ".json", ".csv", ".log"}


def detect_media_kind(file_path: Path) -> str:
    ext = file_path.suffix.lower()
    if ext in VIDEO_EXTS:
        return "video"
    if ext in AUDIO_EXTS:
        return "audio"
    if ext in IMAGE_EXTS:
        return "image"
    if ext in SUBTITLE_EXTS:
        return "subtitle"
    if ext in TEXT_EXTS:
        return "text"
    return "other"


def sanitize_stem(stem: str, fallback: str = "media") -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._-") or fallback


def unique_dest_path(directory: Path, stem: str, suffix: str, fallback: str = "media") -> Path:
    safe = sanitize_stem(stem, fallback=fallback)
    candidate = directory / f"{safe}{suffix}"
    counter = 1
    while candidate.exists():
        candidate = directory / f"{safe}_{counter}{suffix}"
        counter += 1
    return candidate
