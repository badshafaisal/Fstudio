"""Fast, symlink-safe disk usage analyzer for Fstudio projects, folders, and media types."""

import heapq
import os
from pathlib import Path
import time
from typing import Any
from fastapi import HTTPException
from backend.app.core.config import settings
from backend.app.core.path_guard import get_projects_root, resolve_safe_path, to_project_rel
from backend.app.core.project_mounts import iter_all_project_roots
from backend.app.shared.file_helpers import detect_media_kind
from .cache_cleaner import (
    PREVIEW_VIDEO_EXTS,
    is_stale_tmp_name,
    preview_file_for_rel,
    safe_file_stat,
)

_PROTECTED_PARTS = {"licensed_assets", "license_proof"}
_PROTECTED_NAMES = {"copyright_log.csv", "copyright_log.json"}

_KIND_LABELS = {
    "video": "Videos",
    "audio": "Audio",
    "image": "Images",
    "subtitle": "Subtitles",
    "text": "Scripts & Docs",
    "other": "Archives & Other",
}


def _is_licensed_protected(rel_posix: str) -> bool:
    parts = [p.lower() for p in Path(rel_posix).parts]
    if any(p in _PROTECTED_PARTS for p in parts):
        return True
    return bool(parts and parts[-1] in _PROTECTED_NAMES)


def _push_top(
    heap: list[tuple[int, str, dict[str, Any]]],
    top_n: int,
    fsize: int,
    rel_posix: str,
    meta: dict[str, Any],
) -> None:
    if fsize <= 0 or top_n <= 0:
        return
    item = (fsize, rel_posix, meta)
    if len(heap) < top_n:
        heapq.heappush(heap, item)
    elif fsize > heap[0][0]:
        heapq.heapreplace(heap, item)


def _preview_bytes_for(rel_posix: str, filename: str, previews_dir_exists: bool) -> int:
    if not previews_dir_exists or Path(filename).suffix.lower() not in PREVIEW_VIDEO_EXTS:
        return 0
    pcache = preview_file_for_rel(rel_posix)
    if not pcache.is_file():
        return 0
    try:
        return int(pcache.stat().st_size)
    except OSError:
        return 0


def _dir_size_fast(root: Path) -> int:
    if not root.is_dir():
        return 0
    total = 0
    stack = [root]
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
                            total += entry.stat(follow_symlinks=False).st_size
                    except OSError:
                        continue
        except OSError:
            continue
    return int(total)


def _scan_project_summary(
    project_dir: Path,
    proj_rel: str,
    previews_dir_exists: bool,
    now_ts: float,
    stale_age_sec: int,
    top_heap: list[tuple[int, str, dict[str, Any]]],
    top_n: int,
    storage_type: str = "local",
    is_external: bool = False,
) -> dict[str, Any]:
    proj_name = proj_rel
    size_bytes = 0
    file_count = 0
    folder_count = 0
    counts = {"video": 0, "audio": 0, "image": 0, "subtitle": 0, "text": 0, "other": 0}
    preview_bytes = 0
    stale_bytes = 0
    stale_count = 0
    latest_mtime = 0
    try:
        latest_mtime = int(project_dir.stat().st_mtime)
    except OSError:
        pass

    stack: list[tuple[Path, bool]] = [(project_dir, False)]
    while stack:
        cur, inside_hidden = stack.pop()
        try:
            with os.scandir(cur) as it:
                for entry in it:
                    try:
                        if entry.is_symlink():
                            continue
                        is_hidden = inside_hidden or entry.name.startswith(".")
                        if entry.is_dir(follow_symlinks=False):
                            if not is_hidden:
                                folder_count += 1
                            stack.append((Path(entry.path), is_hidden))
                        elif entry.is_file(follow_symlinks=False):
                            st = safe_file_stat(entry)
                            if st is None:
                                continue
                            fsize, fmtime = st
                            size_bytes += fsize
                            if fmtime > latest_mtime:
                                latest_mtime = fmtime
                            rel_posix = f"{proj_rel}/{Path(entry.path).relative_to(project_dir).as_posix()}"
                            if is_stale_tmp_name(entry.name) and (now_ts - fmtime) >= stale_age_sec:
                                stale_bytes += fsize
                                stale_count += 1
                            if is_hidden:
                                continue
                            file_count += 1
                            kind = detect_media_kind(Path(entry.name))
                            counts[kind] = counts.get(kind, 0) + 1
                            preview_bytes += _preview_bytes_for(rel_posix, entry.name, previews_dir_exists)
                            _push_top(
                                top_heap,
                                top_n,
                                fsize,
                                rel_posix,
                                {
                                    "name": entry.name,
                                    "path": rel_posix,
                                    "project_name": proj_name,
                                    "project_path": proj_rel,
                                    "folder_path": Path(rel_posix).parent.as_posix(),
                                    "kind": kind,
                                    "size_bytes": fsize,
                                    "modified": fmtime,
                                    "is_licensed_protected": _is_licensed_protected(rel_posix),
                                },
                            )
                    except OSError:
                        continue
        except OSError:
            continue

    return {
        "name": proj_name,
        "path": proj_rel,
        "size_bytes": size_bytes,
        "file_count": file_count,
        "folder_count": folder_count,
        "video_count": counts["video"],
        "audio_count": counts["audio"],
        "image_count": counts["image"],
        "other_count": counts["subtitle"] + counts["text"] + counts["other"],
        "modified": latest_mtime,
        "preview_cache_bytes": preview_bytes,
        "stale_tmp_bytes": stale_bytes,
        "stale_tmp_count": stale_count,
        "storage_type": storage_type,
        "is_external": is_external,
        "abs_path": str(project_dir),
    }


def analyze_all_projects(top_n: int = 10, stale_age_sec: int = 300) -> dict[str, Any]:
    """Compute complete storage breakdown across every default & mounted/rclone project."""
    base = get_projects_root()
    previews_dir_exists = (settings.resolved_cache_dir / "previews").is_dir()
    now_ts = time.time()
    top_heap: list[tuple[int, str, dict[str, Any]]] = []
    projects: list[dict[str, Any]] = []

    for entry in iter_all_project_roots():
        if not entry.get("mounted"):
            continue
        projects.append(
            _scan_project_summary(
                entry["abs_path"],
                entry["key"],
                previews_dir_exists,
                now_ts,
                stale_age_sec,
                top_heap,
                top_n,
                storage_type=str(entry.get("storage_type") or "local"),
                is_external=bool(entry.get("is_external")),
            )
        )

    projects.sort(key=lambda p: (p["size_bytes"], p["modified"]), reverse=True)
    total_bytes = sum(p["size_bytes"] for p in projects)
    denom = max(1, total_bytes)
    for p in projects:
        p["share_pct"] = round((p["size_bytes"] / denom) * 100.0, 1) if total_bytes > 0 else 0.0

    return {
        "projects_root": str(base),
        "projects_total_bytes": total_bytes,
        "project_count": len(projects),
        "total_files": sum(p["file_count"] for p in projects),
        "total_videos": sum(p["video_count"] for p in projects),
        "projects": projects,
        "top_files": [entry[2] for entry in sorted(top_heap, key=lambda x: x[0], reverse=True)],
        "stale_tmp": {
            "bytes": sum(p["stale_tmp_bytes"] for p in projects),
            "count": sum(p["stale_tmp_count"] for p in projects),
        },
    }


class _ProjectScanCtx:
    def __init__(self, project_dir: Path, project_rel: str, top_n: int, stale_age_sec: int) -> None:
        self.project_dir = project_dir
        self.project_rel = project_rel
        self.top_n = top_n
        self.stale_age_sec = stale_age_sec
        self.now_ts = time.time()
        self.previews_dir_exists = (settings.resolved_cache_dir / "previews").is_dir()
        self.media_stats: dict[str, dict[str, int]] = {}
        self.top_heap: list[tuple[int, str, dict[str, Any]]] = []
        self.preview_bytes = 0
        self.preview_count = 0
        self.stale_bytes = 0
        self.stale_count = 0
        self.hidden_size = 0
        self.latest_mtime = 0

    def record_file(self, entry: os.DirEntry[str], inside_hidden: bool) -> tuple[int, int, int] | None:
        """Record one file into shared accumulators; returns (size, is_visible_file, is_video) or None."""
        st = safe_file_stat(entry)
        if st is None:
            return None
        fsize, fmtime = st
        if fmtime > self.latest_mtime:
            self.latest_mtime = fmtime
        rel_posix = f"{self.project_rel}/{Path(entry.path).relative_to(self.project_dir).as_posix()}"
        if is_stale_tmp_name(entry.name) and (self.now_ts - fmtime) >= self.stale_age_sec:
            self.stale_bytes += fsize
            self.stale_count += 1
        if inside_hidden or entry.name.startswith("."):
            self.hidden_size += fsize
            return 0, 0, 0

        kind = detect_media_kind(Path(entry.name))
        bucket = self.media_stats.setdefault(kind, {"bytes": 0, "count": 0})
        bucket["bytes"] += fsize
        bucket["count"] += 1

        p_bytes = _preview_bytes_for(rel_posix, entry.name, self.previews_dir_exists)
        if p_bytes > 0:
            self.preview_bytes += p_bytes
            self.preview_count += 1

        _push_top(
            self.top_heap,
            self.top_n,
            fsize,
            rel_posix,
            {
                "name": entry.name,
                "path": rel_posix,
                "project_path": self.project_rel,
                "folder_path": Path(rel_posix).parent.as_posix(),
                "kind": kind,
                "size_bytes": fsize,
                "modified": fmtime,
                "preview_bytes": p_bytes,
                "is_licensed_protected": _is_licensed_protected(rel_posix),
            },
        )
        return fsize, 1, 1 if kind == "video" else 0

    def scan_subtree(self, directory: Path, inside_hidden: bool = False) -> dict[str, int]:
        size_bytes = 0
        file_count = 0
        folder_count = 0
        video_count = 0
        stack: list[tuple[Path, bool]] = [(directory, inside_hidden)]
        while stack:
            cur, hidden = stack.pop()
            try:
                with os.scandir(cur) as it:
                    for entry in it:
                        try:
                            if entry.is_symlink():
                                continue
                            is_h = hidden or entry.name.startswith(".")
                            if entry.is_dir(follow_symlinks=False):
                                if not is_h:
                                    folder_count += 1
                                stack.append((Path(entry.path), is_h))
                            elif entry.is_file(follow_symlinks=False):
                                rec = self.record_file(entry, is_h)
                                if rec:
                                    size_bytes += rec[0]
                                    file_count += rec[1]
                                    video_count += rec[2]
                        except OSError:
                            continue
            except OSError:
                continue
        return {
            "size_bytes": size_bytes,
            "file_count": file_count,
            "folder_count": folder_count,
            "video_count": video_count,
        }


def analyze_project(project_rel_path: str, top_n: int = 15, stale_age_sec: int = 300) -> dict[str, Any]:
    """Compute per-folder storage, media-type split, top-N largest files, and proxy cache for one project."""
    project_dir = resolve_safe_path(project_rel_path)
    if not project_dir.is_dir():
        raise HTTPException(status_code=404, detail="Project folder not found.")

    project_rel = to_project_rel(project_dir)
    ctx = _ProjectScanCtx(project_dir, project_rel, top_n, stale_age_sec)
    ctx.latest_mtime = int(project_dir.stat().st_mtime)

    folder_rows: list[dict[str, Any]] = []
    root_size = 0
    root_files = 0
    root_videos = 0
    total_folders = 0

    try:
        entries = list(os.scandir(project_dir))
    except OSError:
        entries = []

    for entry in entries:
        try:
            if entry.is_symlink():
                continue
            epath = Path(entry.path)
            if entry.is_dir(follow_symlinks=False):
                if entry.name.startswith("."):
                    ctx.scan_subtree(epath, inside_hidden=True)
                    continue
                total_folders += 1
                subfolders: list[dict[str, Any]] = []
                direct_size = 0
                direct_files = 0
                direct_videos = 0
                try:
                    children = list(os.scandir(epath))
                except OSError:
                    children = []
                for child in children:
                    if child.is_symlink():
                        continue
                    cpath = Path(child.path)
                    if child.is_dir(follow_symlinks=False):
                        if child.name.startswith("."):
                            ctx.scan_subtree(cpath, inside_hidden=True)
                            continue
                        total_folders += 1
                        csub = ctx.scan_subtree(cpath, inside_hidden=False)
                        total_folders += csub["folder_count"]
                        subfolders.append({
                            "name": child.name,
                            "path": f"{project_rel}/{cpath.relative_to(project_dir).as_posix()}",
                            "size_bytes": csub["size_bytes"],
                            "file_count": csub["file_count"],
                            "video_count": csub["video_count"],
                        })
                    elif child.is_file(follow_symlinks=False):
                        rec = ctx.record_file(child, False)
                        if rec:
                            direct_size += rec[0]
                            direct_files += rec[1]
                            direct_videos += rec[2]
                subfolders.sort(key=lambda r: (r["size_bytes"], r["file_count"]), reverse=True)
                folder_rows.append({
                    "name": entry.name,
                    "path": f"{project_rel}/{epath.relative_to(project_dir).as_posix()}",
                    "size_bytes": direct_size + sum(r["size_bytes"] for r in subfolders),
                    "file_count": direct_files + sum(r["file_count"] for r in subfolders),
                    "video_count": direct_videos + sum(r["video_count"] for r in subfolders),
                    "clickable": True,
                    "subfolders": subfolders,
                })
            elif entry.is_file(follow_symlinks=False):
                rec = ctx.record_file(entry, False)
                if rec:
                    root_size += rec[0]
                    root_files += rec[1]
                    root_videos += rec[2]
        except OSError:
            continue

    if root_files > 0:
        folder_rows.append({
            "name": "(Project Root Files)",
            "path": project_rel,
            "size_bytes": root_size,
            "file_count": root_files,
            "video_count": root_videos,
            "clickable": True,
            "subfolders": [],
        })
    if ctx.hidden_size > 0:
        folder_rows.append({
            "name": "Hidden Studio Metadata",
            "path": project_rel,
            "size_bytes": ctx.hidden_size,
            "file_count": 0,
            "video_count": 0,
            "clickable": False,
            "subfolders": [],
        })

    folder_rows.sort(key=lambda r: (r["size_bytes"], r["file_count"]), reverse=True)
    total_bytes = sum(r["size_bytes"] for r in folder_rows)
    total_files = sum(b["count"] for b in ctx.media_stats.values())
    total_videos = int(ctx.media_stats.get("video", {}).get("count", 0))

    denom = max(1, total_bytes)
    for row in folder_rows:
        row["share_pct"] = round((row["size_bytes"] / denom) * 100.0, 1) if total_bytes > 0 else 0.0
        for sub in row["subfolders"]:
            sub["share_pct"] = round((sub["size_bytes"] / denom) * 100.0, 1) if total_bytes > 0 else 0.0

    all_projects_bytes = 0
    for pinfo in iter_all_project_roots():
        if not pinfo.get("mounted"):
            continue
        all_projects_bytes += total_bytes if pinfo["key"] == project_rel else _dir_size_fast(pinfo["abs_path"])
    share_all = round((total_bytes / max(1, all_projects_bytes)) * 100.0, 1) if all_projects_bytes > 0 else 0.0

    media_total = max(1, sum(b["bytes"] for b in ctx.media_stats.values()))
    media_split = [
        {
            "kind": kind,
            "label": _KIND_LABELS[kind],
            "bytes": b["bytes"],
            "count": b["count"],
            "pct": round((b["bytes"] / media_total) * 100.0, 1),
        }
        for kind in ("video", "audio", "image", "subtitle", "text", "other")
        if (b := ctx.media_stats.get(kind)) and (b["bytes"] > 0 or b["count"] > 0)
    ]
    media_split.sort(key=lambda x: x["bytes"], reverse=True)

    return {
        "project_name": project_dir.name,
        "project_path": project_rel,
        "total_bytes": total_bytes,
        "all_projects_total_bytes": all_projects_bytes,
        "share_of_all_projects_pct": share_all,
        "file_count": total_files,
        "folder_count": total_folders,
        "video_count": total_videos,
        "modified": ctx.latest_mtime,
        "folders": folder_rows,
        "media_split": media_split,
        "top_files": [entry[2] for entry in sorted(ctx.top_heap, key=lambda x: x[0], reverse=True)],
        "preview_cache": {"bytes": ctx.preview_bytes, "count": ctx.preview_count},
        "stale_tmp": {"bytes": ctx.stale_bytes, "count": ctx.stale_count},
    }
