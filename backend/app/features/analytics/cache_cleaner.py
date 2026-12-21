"""Safe cache & stale temporary file cleanup helpers for Studio Analytics."""

import hashlib
import os
from pathlib import Path
import shutil
import time
from backend.app.core.config import settings
from backend.app.core.path_guard import get_projects_root, resolve_safe_path, to_project_rel
from backend.app.core.project_mounts import iter_all_project_roots
from backend.app.features.manager.model_scanner import path_size_bytes

STALE_TMP_SUFFIXES = (".tmp", ".part", ".ytdl")
PREVIEW_VIDEO_EXTS = {".mov", ".mkv", ".avi"}


def is_stale_tmp_name(name: str) -> bool:
    low = name.lower()
    return low.endswith(STALE_TMP_SUFFIXES) or ".fstudio_tmp" in low


def preview_file_for_rel(rel_posix: str) -> Path:
    digest = hashlib.sha1(rel_posix.encode("utf-8")).hexdigest()[:20]
    return settings.resolved_cache_dir / "previews" / f"{digest}.mp4"


def safe_file_stat(entry: os.DirEntry[str]) -> tuple[int, int] | None:
    try:
        st = entry.stat(follow_symlinks=False)
        return int(st.st_size), int(st.st_mtime)
    except OSError:
        return None


def safe_wipe_tmp_dir(tmp_dir: Path, active_ids: set[str] | None = None) -> tuple[int, int]:
    """Delete files/dirs inside cache/tmp while skipping any entry linked to an active job."""
    if not tmp_dir.is_dir():
        return 0, 0
    active = {jid for jid in (active_ids or set()) if jid}
    freed = 0
    skipped = 0

    def _has_active_match(path: Path) -> bool:
        if not active:
            return False
        if any(jid in path.name for jid in active):
            return True
        if path.is_dir() and not path.is_symlink():
            try:
                for sub in path.rglob("*"):
                    if any(jid in sub.name for jid in active):
                        return True
            except OSError:
                return True
        return False

    for child in list(tmp_dir.iterdir()):
        try:
            if _has_active_match(child):
                if (
                    child.is_dir()
                    and not child.is_symlink()
                    and not any(jid in child.name for jid in active)
                ):
                    sub_freed, sub_skipped = safe_wipe_tmp_dir(child, active)
                    freed += sub_freed
                    skipped += sub_skipped
                else:
                    skipped += 1
                continue
            sz = path_size_bytes(child)
            if child.is_dir() and not child.is_symlink():
                shutil.rmtree(child)
            else:
                child.unlink()
            freed += sz
        except OSError:
            skipped += 1
    return freed, skipped


def clean_stale_tmp_files(
    project_rel_path: str = "",
    active_job_ids: set[str] | None = None,
    min_age_sec: int = 300,
) -> dict[str, int]:
    """Delete leftover crashed .tmp/.part files inside projects older than min_age_sec."""
    if project_rel_path.strip():
        roots = [resolve_safe_path(project_rel_path)]
    else:
        roots = [p["abs_path"] for p in iter_all_project_roots() if p.get("mounted")]
    active_ids = {jid for jid in (active_job_ids or set()) if jid}
    now_ts = time.time()
    removed = 0
    freed = 0
    stack = [r for r in roots if r.is_dir()]
    while stack:
        cur = stack.pop()
        try:
            with os.scandir(cur) as it:
                for entry in it:
                    try:
                        if entry.is_symlink():
                            continue
                        if entry.is_dir(follow_symlinks=False):
                            stack.append(Path(entry.path))
                        elif entry.is_file(follow_symlinks=False) and is_stale_tmp_name(entry.name):
                            if any(jid in entry.name for jid in active_ids):
                                continue
                            st = safe_file_stat(entry)
                            if st is None or (now_ts - st[1]) < min_age_sec:
                                continue
                            Path(entry.path).unlink()
                            removed += 1
                            freed += st[0]
                    except OSError:
                        continue
        except OSError:
            continue
    return {"removed": removed, "freed_bytes": freed}


def clear_project_previews(project_rel_path: str) -> dict[str, int]:
    """Delete ONLY preview proxy MP4s in cache/previews matching videos inside one project."""
    project_dir = resolve_safe_path(project_rel_path)
    proj_rel = to_project_rel(project_dir)
    previews_dir = settings.resolved_cache_dir / "previews"
    if not project_dir.is_dir() or not previews_dir.is_dir():
        return {"removed": 0, "freed_bytes": 0}

    removed = 0
    freed = 0
    stack = [project_dir]
    while stack:
        cur = stack.pop()
        try:
            with os.scandir(cur) as it:
                for entry in it:
                    try:
                        if entry.is_symlink():
                            continue
                        if entry.is_dir(follow_symlinks=False):
                            stack.append(Path(entry.path))
                        elif entry.is_file(follow_symlinks=False):
                            if Path(entry.name).suffix.lower() not in PREVIEW_VIDEO_EXTS:
                                continue
                            rel_posix = f"{proj_rel}/{Path(entry.path).relative_to(project_dir).as_posix()}"
                            pcache = preview_file_for_rel(rel_posix)
                            if pcache.is_file():
                                sz = int(pcache.stat().st_size)
                                pcache.unlink()
                                removed += 1
                                freed += sz
                    except OSError:
                        continue
        except OSError:
            continue
    return {"removed": removed, "freed_bytes": freed}


def enforce_preview_cache_cap(cap_mb: int) -> dict[str, int]:
    """Prune oldest preview proxy MP4 files if total exceeds cap_mb."""
    if cap_mb <= 0:
        return {"removed": 0, "freed_bytes": 0}
    previews_dir = settings.resolved_cache_dir / "previews"
    if not previews_dir.is_dir():
        return {"removed": 0, "freed_bytes": 0}

    cap_bytes = int(cap_mb) * 1024 * 1024
    files: list[tuple[float, int, Path]] = []
    total = 0
    try:
        with os.scandir(previews_dir) as it:
            for entry in it:
                if entry.is_file(follow_symlinks=False):
                    st = safe_file_stat(entry)
                    if st is None:
                        continue
                    files.append((float(st[1]), st[0], Path(entry.path)))
                    total += st[0]
    except OSError:
        return {"removed": 0, "freed_bytes": 0}

    if total <= cap_bytes:
        return {"removed": 0, "freed_bytes": 0}

    files.sort(key=lambda x: x[0])
    removed = 0
    freed = 0
    for _, sz, path in files:
        if total <= cap_bytes:
            break
        try:
            path.unlink()
            total -= sz
            freed += sz
            removed += 1
        except OSError:
            continue
    return {"removed": removed, "freed_bytes": freed}
