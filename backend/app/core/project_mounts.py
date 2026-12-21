"""Per-project external storage registry (local drives & rclone/Google Drive mounts)."""

from datetime import datetime, timezone
import os
from pathlib import Path
import shutil
import string
from typing import Any
from backend.app.core.database import get_active_projects_dir, get_connection, get_db_path

_REMOTE_FS_HINTS = (
    "fuse.rclone",
    "rclone",
    "google-drive-ocamlfuse",
    "fuse.gdrive",
    "fuse.google-drive",
    "davfs",
    "cifs",
    "smb",
    "nfs",
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def detect_cloud_mounts() -> list[dict[str, Any]]:
    """Auto-detect mounted rclone / Google Drive / cloud FUSE folders on Linux & Windows."""
    found: list[dict[str, Any]] = []
    seen: set[str] = set()

    def _add(label: str, path_str: str, fs_type: str) -> None:
        norm = str(Path(path_str))
        if norm in seen:
            return
        seen.add(norm)
        found.append({
            "label": label,
            "path": norm,
            "fs_type": fs_type,
            "is_remote": True,
        })

    if os.name == "nt":
        for letter in string.ascii_uppercase:
            my_drive = Path(f"{letter}:\\My Drive")
            if my_drive.is_dir():
                _add(f"Google Drive ({letter}:\\My Drive)", str(my_drive), "gdrive")
        home_gd = Path.home() / "Google Drive"
        if home_gd.is_dir():
            _add("Google Drive", str(home_gd), "gdrive")
    else:
        try:
            with open("/proc/mounts", "r", encoding="utf-8") as fh:
                for line in fh:
                    parts = line.split()
                    if len(parts) < 3:
                        continue
                    source, raw_mount, fs_type = parts[0], parts[1], parts[2].lower()
                    mount_point = raw_mount.replace("\\040", " ").replace("\\011", "\t")
                    low_src = source.lower()
                    is_rclone = "rclone" in fs_type or "rclone" in low_src
                    is_gdrive = "gdrive" in low_src or "gdrive" in mount_point.lower() or "google" in fs_type or "google" in mount_point.lower()
                    if is_rclone or is_gdrive or any(h in fs_type for h in _REMOTE_FS_HINTS):
                        mp = Path(mount_point)
                        if not mp.is_dir():
                            continue
                        if is_rclone:
                            remote_tag = source.split(":", 1)[0] if ":" in source else mp.name
                            label = f"rclone ({remote_tag}) · {mp.name or mount_point}"
                        elif is_gdrive:
                            label = f"Google Drive · {mp.name or mount_point}"
                        else:
                            label = f"Remote ({fs_type}) · {mp.name or mount_point}"
                        _add(label, str(mp), fs_type)
        except OSError:
            pass

    return found


def has_rclone_installed() -> bool:
    return bool(shutil.which("rclone"))


def classify_storage_type(target: Path) -> str:
    """Return 'rclone' / 'cloud' if target resides under a detected remote mount, else 'local'."""
    try:
        resolved = target.resolve()
    except OSError:
        resolved = target
    for mount in detect_cloud_mounts():
        mp = Path(mount["path"])
        try:
            mp_res = mp.resolve()
        except OSError:
            mp_res = mp
        if resolved == mp_res or mp_res in resolved.parents:
            return "rclone" if "rclone" in str(mount.get("fs_type", "")).lower() else "cloud"
    low = str(resolved).lower()
    if "gdrive" in low or "google drive" in low or "rclone" in low:
        return "rclone"
    return "local"


def list_project_mounts() -> dict[str, dict[str, Any]]:
    """Return {project_key: {project_key, abs_path, storage_type, created_at}}."""
    if not get_db_path().is_file():
        return {}
    try:
        with get_connection() as conn:
            tbl = conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='project_locations'"
            ).fetchone()
            if tbl is None:
                return {}
            rows = conn.execute(
                "SELECT project_key, abs_path, storage_type, created_at FROM project_locations"
            ).fetchall()
            return {
                str(r["project_key"]): {
                    "project_key": str(r["project_key"]),
                    "abs_path": str(r["abs_path"]),
                    "storage_type": str(r["storage_type"] or "local"),
                    "created_at": str(r["created_at"] or ""),
                }
                for r in rows
            }
    except Exception:
        return {}


def register_project_mount(project_key: str, abs_path: Path, storage_type: str = "") -> dict[str, Any]:
    resolved = str(abs_path.resolve())
    stype = storage_type or classify_storage_type(abs_path)
    now = _utc_now_iso()
    with get_connection() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO project_locations (project_key, abs_path, storage_type, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (project_key, resolved, stype, now),
        )
    return {
        "project_key": project_key,
        "abs_path": resolved,
        "storage_type": stype,
        "created_at": now,
    }


def unregister_project_mount(project_key: str) -> bool:
    if not get_db_path().is_file():
        return False
    with get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM project_locations WHERE project_key = ?",
            (project_key,),
        )
        return cur.rowcount > 0


def rename_project_mount(old_key: str, new_key: str, new_abs_path: Path) -> bool:
    if not get_db_path().is_file():
        return False
    resolved = str(new_abs_path.resolve())
    with get_connection() as conn:
        cur = conn.execute(
            "UPDATE project_locations SET project_key = ?, abs_path = ? WHERE project_key = ?",
            (new_key, resolved, old_key),
        )
        return cur.rowcount > 0


def iter_all_project_roots() -> list[dict[str, Any]]:
    """Return unified list of default-root projects + registered external/rclone projects."""
    default_root = get_active_projects_dir().resolve()
    mounts = list_project_mounts()
    seen_keys: set[str] = set()
    seen_paths: set[str] = set()
    results: list[dict[str, Any]] = []

    if default_root.is_dir():
        try:
            entries = sorted(default_root.iterdir(), key=lambda p: p.name.lower())
        except OSError:
            entries = []
        default_stype = classify_storage_type(default_root)
        for entry in entries:
            if entry.name.startswith(".") or entry.is_symlink() or not entry.is_dir():
                continue
            res_str = str(entry.resolve())
            seen_keys.add(entry.name)
            seen_paths.add(res_str)
            results.append({
                "key": entry.name,
                "name": entry.name,
                "abs_path": entry.resolve(),
                "is_external": False,
                "storage_type": default_stype,
                "mounted": True,
            })

    for key, rec in sorted(mounts.items(), key=lambda kv: kv[0].lower()):
        if key in seen_keys:
            continue
        p = Path(rec["abs_path"])
        res_str = str(p)
        if res_str in seen_paths:
            continue
        is_mounted = False
        try:
            is_mounted = p.is_dir()
        except OSError:
            is_mounted = False
        results.append({
            "key": key,
            "name": key,
            "abs_path": p.resolve() if is_mounted else p,
            "is_external": True,
            "storage_type": rec.get("storage_type") or (classify_storage_type(p) if is_mounted else "cloud"),
            "mounted": is_mounted,
        })

    return results
