"""SQLite persistence and aggregations for AFK-proof screen time and finished job history."""

from datetime import datetime, timedelta, timezone
from pathlib import Path
import time
from typing import Any
from backend.app.core.database import get_connection, get_db_path

TOOL_LABELS: dict[str, str] = {
    "workspace": "Projects Hub",
    "dashboard": "Studio Dashboard",
    "project_dashboard": "Project Dashboard",
    "media_bin": "Media Bin",
    "script_editor": "Script Editor",
    "research_hub": "Research Hub",
    "video_to_audio": "Video Tools",
    "tools": "Video Tools",
    "image_tools": "Image Tools",
    "inbox": "Global Downloads",
    "license_tracker": "License Tracker",
    "downloader": "URL Downloader",
    "voice_recorder": "Voice Recorder",
    "subtitles": "Subtitle Studio",
    "voice": "Voice Studio Pro",
    "voice_lite": "Voice Studio Lite",
    "voxcpm2": "VoxCPM2 Studio",
    "ai_chat": "AI Assistant",
    "manager": "Studio Manager",
}

_NAMESPACE_TO_MODULE = {
    "downloader": "downloader",
    "tools": "video_to_audio",
    "video_to_audio": "video_to_audio",
    "image_tools": "image_tools",
    "subtitles": "subtitles",
    "voice": "voice",
    "voice_lite": "voice_lite",
    "voxcpm2": "voxcpm2",
    "manager": "manager",
}


def tool_label(tool_id: str) -> str:
    clean = (tool_id or "workspace").strip()
    return TOOL_LABELS.get(clean, clean.replace("_", " ").title())


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _local_day(offset_days: int = 0) -> str:
    return (datetime.now() + timedelta(days=offset_days)).strftime("%Y-%m-%d")


def _extract_project_from_job(job: dict[str, Any]) -> str:
    for key in ("project_path", "target_folder", "output_file", "source_file"):
        val = str(job.get(key) or "").strip().replace("\\", "/").lstrip("/")
        if not val or val.startswith("http") or ":" in val.split("/", 1)[0]:
            continue
        first = val.split("/", 1)[0].strip()
        if first and first not in {".", ".."}:
            return first
    return ""


def _extract_title_from_job(job: dict[str, Any]) -> str:
    for key in ("title", "filename", "source_name", "source_file", "model_name", "target_id", "url"):
        val = str(job.get(key) or "").strip()
        if val:
            return Path(val).name if ("/" in val and not val.startswith("http")) else val[:120]
    return f"Task {job.get('job_id', '')}"


def record_heartbeat(project_path: str, tool_id: str, seconds: int) -> dict[str, Any]:
    clean_proj = (project_path or "").strip().replace("\\", "/").strip("/")
    if "/" in clean_proj:
        clean_proj = clean_proj.split("/", 1)[0]
    clean_tool = (tool_id or "workspace").strip()[:80] or "workspace"
    sec = max(1, min(120, int(seconds)))
    day = _local_day(0)
    now_iso = _utc_now_iso()

    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO studio_usage_daily (day, project_path, tool_id, active_seconds, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(day, project_path, tool_id)
            DO UPDATE SET
                active_seconds = active_seconds + excluded.active_seconds,
                updated_at = excluded.updated_at
            """,
            (day, clean_proj, clean_tool, sec, now_iso),
        )
    return {"status": "ok", "day": day, "added_seconds": sec}


def record_finished_job(job: dict[str, Any]) -> None:
    """Persist a completed/error/cancelled background job once (safe no-op if DB unready)."""
    if not get_db_path().is_file():
        return
    job_id = str(job.get("job_id") or "").strip()
    status = str(job.get("status") or "").strip().lower()
    if not job_id or status not in {"completed", "error", "cancelled"}:
        return

    ns = str(job.get("namespace") or "system").strip()
    mod_id = _NAMESPACE_TO_MODULE.get(ns, ns)
    created = float(job.get("created_at") or 0.0)
    updated = float(job.get("updated_at") or time.time())
    elapsed = float(job.get("elapsed_sec") or (max(0.0, updated - created) if created > 0 else 0.0))

    try:
        with get_connection() as conn:
            conn.execute(
                """
                INSERT OR IGNORE INTO studio_job_history
                (job_id, namespace, module_id, title, project_path, status, duration_sec, error, finished_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    job_id,
                    ns,
                    mod_id,
                    _extract_title_from_job(job),
                    _extract_project_from_job(job),
                    status,
                    round(elapsed, 2),
                    str(job.get("error") or "")[:400],
                    _utc_now_iso(),
                ),
            )
    except Exception:
        pass


def _build_daily_series(rows_by_day: dict[str, int], days: int) -> list[dict[str, Any]]:
    series: list[dict[str, Any]] = []
    today = datetime.now().date()
    for i in range(days - 1, -1, -1):
        d = today - timedelta(days=i)
        iso = d.strftime("%Y-%m-%d")
        series.append({
            "date": iso,
            "label": "Today" if i == 0 else d.strftime("%a"),
            "short_date": d.strftime("%b %d"),
            "seconds": int(rows_by_day.get(iso, 0)),
        })
    return series


def get_global_usage_summary(days: int = 7) -> dict[str, Any]:
    today_iso = _local_day(0)
    start_iso = _local_day(-(days - 1))

    with get_connection() as conn:
        totals = conn.execute(
            """
            SELECT
                COALESCE(SUM(CASE WHEN day = ? THEN active_seconds ELSE 0 END), 0) AS today_s,
                COALESCE(SUM(CASE WHEN day >= ? THEN active_seconds ELSE 0 END), 0) AS week_s,
                COALESCE(SUM(active_seconds), 0) AS all_s
            FROM studio_usage_daily
            """,
            (today_iso, start_iso),
        ).fetchone()

        daily_rows = conn.execute(
            """
            SELECT day, SUM(active_seconds) AS sec
            FROM studio_usage_daily
            WHERE day >= ?
            GROUP BY day
            """,
            (start_iso,),
        ).fetchall()

        proj_rows = conn.execute(
            """
            SELECT project_path, SUM(active_seconds) AS sec
            FROM studio_usage_daily
            WHERE project_path != ''
            GROUP BY project_path
            ORDER BY sec DESC
            LIMIT 12
            """
        ).fetchall()

        tool_rows = conn.execute(
            """
            SELECT tool_id, SUM(active_seconds) AS sec
            FROM studio_usage_daily
            GROUP BY tool_id
            ORDER BY sec DESC
            LIMIT 12
            """
        ).fetchall()

        job_counts_rows = conn.execute(
            """
            SELECT status, COUNT(*) AS cnt
            FROM studio_job_history
            GROUP BY status
            """
        ).fetchall()

        recent_jobs_rows = conn.execute(
            """
            SELECT job_id, namespace, module_id, title, project_path, status, duration_sec, error, finished_at
            FROM studio_job_history
            ORDER BY finished_at DESC
            LIMIT 20
            """
        ).fetchall()

    daily_map = {str(r["day"]): int(r["sec"] or 0) for r in daily_rows}
    proj_total = max(1, sum(int(r["sec"] or 0) for r in proj_rows))
    tool_total = max(1, sum(int(r["sec"] or 0) for r in tool_rows))

    counts_map = {str(r["status"]): int(r["cnt"] or 0) for r in job_counts_rows}
    completed = counts_map.get("completed", 0)
    error = counts_map.get("error", 0)
    cancelled = counts_map.get("cancelled", 0)

    return {
        "today_seconds": int(totals["today_s"] or 0) if totals else 0,
        "week_seconds": int(totals["week_s"] or 0) if totals else 0,
        "all_time_seconds": int(totals["all_s"] or 0) if totals else 0,
        "daily_series": _build_daily_series(daily_map, days),
        "by_project": [
            {
                "project_path": str(r["project_path"]),
                "seconds": int(r["sec"] or 0),
                "pct": round((int(r["sec"] or 0) / proj_total) * 100.0, 1),
            }
            for r in proj_rows
        ],
        "by_tool": [
            {
                "tool_id": str(r["tool_id"]),
                "label": tool_label(str(r["tool_id"])),
                "seconds": int(r["sec"] or 0),
                "pct": round((int(r["sec"] or 0) / tool_total) * 100.0, 1),
            }
            for r in tool_rows
        ],
        "job_stats": {
            "total": completed + error + cancelled,
            "completed": completed,
            "error": error,
            "cancelled": cancelled,
            "recent": [
                {
                    "job_id": str(r["job_id"]),
                    "module_id": str(r["module_id"]),
                    "module_label": tool_label(str(r["module_id"])),
                    "title": str(r["title"]),
                    "project_path": str(r["project_path"]),
                    "status": str(r["status"]),
                    "duration_sec": float(r["duration_sec"] or 0.0),
                    "error": str(r["error"] or ""),
                    "finished_at": str(r["finished_at"]),
                }
                for r in recent_jobs_rows
            ],
        },
    }


def get_project_usage_summary(project_path: str, days: int = 7) -> dict[str, Any]:
    clean_proj = (project_path or "").strip().replace("\\", "/").strip("/").split("/", 1)[0]
    today_iso = _local_day(0)
    start_iso = _local_day(-(days - 1))

    with get_connection() as conn:
        totals = conn.execute(
            """
            SELECT
                COALESCE(SUM(CASE WHEN day = ? THEN active_seconds ELSE 0 END), 0) AS today_s,
                COALESCE(SUM(CASE WHEN day >= ? THEN active_seconds ELSE 0 END), 0) AS week_s,
                COALESCE(SUM(active_seconds), 0) AS all_s
            FROM studio_usage_daily
            WHERE project_path = ?
            """,
            (today_iso, start_iso, clean_proj),
        ).fetchone()

        daily_rows = conn.execute(
            """
            SELECT day, SUM(active_seconds) AS sec
            FROM studio_usage_daily
            WHERE project_path = ? AND day >= ?
            GROUP BY day
            """,
            (clean_proj, start_iso),
        ).fetchall()

        tool_rows = conn.execute(
            """
            SELECT tool_id, SUM(active_seconds) AS sec
            FROM studio_usage_daily
            WHERE project_path = ?
            GROUP BY tool_id
            ORDER BY sec DESC
            LIMIT 10
            """,
            (clean_proj,),
        ).fetchall()

        recent_jobs = conn.execute(
            """
            SELECT job_id, module_id, title, status, duration_sec, error, finished_at
            FROM studio_job_history
            WHERE project_path = ?
            ORDER BY finished_at DESC
            LIMIT 10
            """,
            (clean_proj,),
        ).fetchall()

    daily_map = {str(r["day"]): int(r["sec"] or 0) for r in daily_rows}
    tool_total = max(1, sum(int(r["sec"] or 0) for r in tool_rows))

    return {
        "today_seconds": int(totals["today_s"] or 0) if totals else 0,
        "week_seconds": int(totals["week_s"] or 0) if totals else 0,
        "all_time_seconds": int(totals["all_s"] or 0) if totals else 0,
        "daily_series": _build_daily_series(daily_map, days),
        "by_tool": [
            {
                "tool_id": str(r["tool_id"]),
                "label": tool_label(str(r["tool_id"])),
                "seconds": int(r["sec"] or 0),
                "pct": round((int(r["sec"] or 0) / tool_total) * 100.0, 1),
            }
            for r in tool_rows
        ],
        "recent_jobs": [
            {
                "job_id": str(r["job_id"]),
                "module_id": str(r["module_id"]),
                "module_label": tool_label(str(r["module_id"])),
                "title": str(r["title"]),
                "status": str(r["status"]),
                "duration_sec": float(r["duration_sec"] or 0.0),
                "error": str(r["error"] or ""),
                "finished_at": str(r["finished_at"]),
            }
            for r in recent_jobs
        ],
    }
