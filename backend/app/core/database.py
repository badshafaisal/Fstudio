from contextlib import contextmanager
from datetime import datetime, timezone
import json
import sqlite3
from pathlib import Path
from typing import Any, Callable, Iterator
import uuid
from backend.app.core.config import resolve_path_value, settings


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def get_db_path() -> Path:
    settings.resolved_data_dir.mkdir(parents=True, exist_ok=True)
    return settings.resolved_data_dir / "studio.db"


@contextmanager
def get_connection() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(get_db_path(), timeout=15.0)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        conn.execute("PRAGMA foreign_keys=ON;")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _m001_initial_core_tables(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS subtitle_presets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            font_family TEXT NOT NULL DEFAULT 'Arial',
            font_size INTEGER NOT NULL DEFAULT 58,
            primary_color TEXT NOT NULL DEFAULT '#FFFFFF',
            highlight_color TEXT NOT NULL DEFAULT '#FACC15',
            outline_color TEXT NOT NULL DEFAULT '#000000',
            outline_width REAL NOT NULL DEFAULT 3.0,
            alignment INTEGER NOT NULL DEFAULT 2,
            pos_x REAL NOT NULL DEFAULT 0.5,
            pos_y REAL NOT NULL DEFAULT 0.85,
            animation_type TEXT NOT NULL DEFAULT 'popup',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        """
    )


def _m002_ai_chat_tables(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS ai_chat_sessions (
            id TEXT PRIMARY KEY,
            project_path TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT 'New Chat',
            model TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_ai_sessions_project
            ON ai_chat_sessions (project_path, updated_at DESC);

        CREATE TABLE IF NOT EXISTS ai_chat_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            tool_actions_json TEXT NOT NULL DEFAULT '[]',
            attachments_json TEXT NOT NULL DEFAULT '[]',
            created_at REAL NOT NULL,
            FOREIGN KEY (session_id) REFERENCES ai_chat_sessions(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_ai_messages_session
            ON ai_chat_messages (session_id, id ASC);
        """
    )


def _m003_subtitle_presets_v3(conn: sqlite3.Connection) -> None:
    """Upgrade subtitle_presets to store unlimited rich v3 JSON presets cleanly."""
    existing_cols = {
        row["name"]
        for row in conn.execute("PRAGMA table_info(subtitle_presets)").fetchall()
    }
    additions = [
        ("slug", "TEXT NOT NULL DEFAULT ''"),
        ("category", "TEXT NOT NULL DEFAULT 'Custom'"),
        ("role", "TEXT NOT NULL DEFAULT 'subtitle'"),
        ("tags_json", "TEXT NOT NULL DEFAULT '[]'"),
        ("description", "TEXT NOT NULL DEFAULT ''"),
        ("is_builtin", "INTEGER NOT NULL DEFAULT 0"),
        ("config_json", "TEXT NOT NULL DEFAULT ''"),
        ("updated_at", "TEXT NOT NULL DEFAULT ''"),
    ]
    for col_name, col_def in additions:
        if col_name not in existing_cols:
            conn.execute(f"ALTER TABLE subtitle_presets ADD COLUMN {col_name} {col_def}")

    conn.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_subtitle_presets_role_cat
            ON subtitle_presets (role, category, id ASC)
        """
    )


def _m004_studio_manager_tables(conn: sqlite3.Connection) -> None:
    """Track installed modular tools, versions, and Python dependencies for safe uninstall."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS installed_modules (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            version TEXT NOT NULL DEFAULT '1.0.0',
            enabled INTEGER NOT NULL DEFAULT 1,
            source TEXT NOT NULL DEFAULT 'local',
            python_env TEXT NOT NULL DEFAULT 'core',
            python_packages_json TEXT NOT NULL DEFAULT '[]',
            installed_at TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL DEFAULT ''
        );
        """
    )


def _m005_module_migrations_and_storage(conn: sqlite3.Connection) -> None:
    """Future-proof per-module SQLite migrations, JSON settings, and generic document storage."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS module_migrations (
            module_id TEXT NOT NULL,
            version INTEGER NOT NULL,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL,
            PRIMARY KEY (module_id, version)
        );

        CREATE TABLE IF NOT EXISTS module_settings (
            module_id TEXT NOT NULL,
            key TEXT NOT NULL,
            value_json TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (module_id, key)
        );

        CREATE TABLE IF NOT EXISTS module_kv_items (
            id TEXT PRIMARY KEY,
            module_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT '',
            payload_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_module_kv_lookup
            ON module_kv_items (module_id, kind, updated_at DESC);
        """
    )
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(installed_modules)").fetchall()}
    if "metadata_json" not in cols:
        conn.execute("ALTER TABLE installed_modules ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}'")


def _m006_studio_analytics_tables(conn: sqlite3.Connection) -> None:
    """Local screen-time tracking and finished background job history for Studio Analytics."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS studio_usage_daily (
            day TEXT NOT NULL,
            project_path TEXT NOT NULL DEFAULT '',
            tool_id TEXT NOT NULL DEFAULT 'workspace',
            active_seconds INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL DEFAULT '',
            PRIMARY KEY (day, project_path, tool_id)
        );

        CREATE INDEX IF NOT EXISTS idx_usage_daily_day
            ON studio_usage_daily (day DESC);

        CREATE INDEX IF NOT EXISTS idx_usage_daily_project
            ON studio_usage_daily (project_path, day DESC);

        CREATE TABLE IF NOT EXISTS studio_job_history (
            job_id TEXT PRIMARY KEY,
            namespace TEXT NOT NULL,
            module_id TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT '',
            project_path TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL,
            duration_sec REAL NOT NULL DEFAULT 0.0,
            error TEXT NOT NULL DEFAULT '',
            finished_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_job_history_finished
            ON studio_job_history (finished_at DESC);
        """
    )


def _m007_project_locations_table(conn: sqlite3.Connection) -> None:
    """Track per-project custom storage locations (e.g. external SSD or rclone Google Drive mounts)."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS project_locations (
            project_key TEXT PRIMARY KEY,
            abs_path TEXT NOT NULL UNIQUE,
            storage_type TEXT NOT NULL DEFAULT 'local',
            created_at TEXT NOT NULL DEFAULT ''
        );
        """
    )


MIGRATIONS: list[tuple[int, str, Callable[[sqlite3.Connection], None]]] = [
    (1, "initial_core_tables", _m001_initial_core_tables),
    (2, "ai_chat_tables", _m002_ai_chat_tables),
    (3, "subtitle_presets_v3", _m003_subtitle_presets_v3),
    (4, "studio_manager_tables", _m004_studio_manager_tables),
    (5, "module_migrations_and_storage", _m005_module_migrations_and_storage),
    (6, "studio_analytics_tables", _m006_studio_analytics_tables),
    (7, "project_locations_table", _m007_project_locations_table),
]


def _seed_defaults(conn: sqlite3.Connection) -> None:
    """Seed initial default presets once without overwriting user customizations."""
    marker = conn.execute(
        "SELECT value FROM app_settings WHERE key = ?",
        ("seed.default_subtitle_presets",),
    ).fetchone()
    if marker is not None:
        return

    count = conn.execute("SELECT COUNT(*) FROM subtitle_presets").fetchone()[0]
    if count == 0:
        conn.executemany(
            """
            INSERT OR IGNORE INTO subtitle_presets
            (name, font_family, font_size, primary_color, highlight_color, alignment, pos_x, pos_y, animation_type)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                ("Classic White", "Arial", 54, "#FFFFFF", "#FFFFFF", 2, 0.5, 0.86, "none"),
                ("Pop Yellow", "Arial", 62, "#FFFFFF", "#FACC15", 2, 0.5, 0.82, "popup"),
                ("Red Marker", "Arial", 60, "#FFFFFF", "#EF4444", 5, 0.5, 0.50, "marker"),
            ],
        )

    conn.execute(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)",
        ("seed.default_subtitle_presets", "1"),
    )


def get_schema_version() -> int:
    if not get_db_path().is_file():
        return 0
    with get_connection() as conn:
        table = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'"
        ).fetchone()
        if table is None:
            return 0
        row = conn.execute("SELECT COALESCE(MAX(version), 0) FROM schema_migrations").fetchone()
        return int(row[0]) if row else 0


def get_app_setting(key: str, default: str = "") -> str:
    if not get_db_path().is_file():
        return default
    with get_connection() as conn:
        row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
        return str(row["value"]) if row is not None else default


def set_app_setting(key: str, value: str) -> None:
    with get_connection() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)",
            (key, value),
        )


def delete_app_setting(key: str) -> None:
    with get_connection() as conn:
        conn.execute("DELETE FROM app_settings WHERE key = ?", (key,))


# ── Future-proof Per-Module DB API (used by plugins without touching Core DB) ─

def run_module_migrations(
    module_id: str,
    migrations: list[tuple[int, str, Callable[[sqlite3.Connection], None]]],
) -> list[int]:
    """Apply pending versioned migrations for an individual module cleanly and idempotently."""
    if not migrations:
        return []
    applied_now: list[int] = []
    with get_connection() as conn:
        done = {
            int(r["version"])
            for r in conn.execute(
                "SELECT version FROM module_migrations WHERE module_id = ?", (module_id,)
            ).fetchall()
        }
        for version, name, migrate_fn in sorted(migrations, key=lambda m: int(m[0])):
            ver = int(version)
            if ver in done:
                continue
            migrate_fn(conn)
            conn.execute(
                "INSERT INTO module_migrations (module_id, version, name, applied_at) VALUES (?, ?, ?, ?)",
                (module_id, ver, str(name), _utc_now_iso()),
            )
            applied_now.append(ver)
    return applied_now


def get_module_setting(module_id: str, key: str, default: Any = None) -> Any:
    if not get_db_path().is_file():
        return default
    with get_connection() as conn:
        row = conn.execute(
            "SELECT value_json FROM module_settings WHERE module_id = ? AND key = ?",
            (module_id, key),
        ).fetchone()
        if row is None:
            return default
        try:
            return json.loads(row["value_json"])
        except Exception:
            return default


def set_module_setting(module_id: str, key: str, value: Any) -> None:
    with get_connection() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO module_settings (module_id, key, value_json, updated_at)
            VALUES (?, ?, ?, ?)
            """,
            (module_id, key, json.dumps(value), _utc_now_iso()),
        )


def delete_module_settings(module_id: str) -> None:
    with get_connection() as conn:
        conn.execute("DELETE FROM module_settings WHERE module_id = ?", (module_id,))


def list_module_items(module_id: str, kind: str | None = None) -> list[dict[str, Any]]:
    with get_connection() as conn:
        if kind is None:
            rows = conn.execute(
                "SELECT * FROM module_kv_items WHERE module_id = ? ORDER BY updated_at DESC",
                (module_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM module_kv_items WHERE module_id = ? AND kind = ? ORDER BY updated_at DESC",
                (module_id, kind),
            ).fetchall()
        out: list[dict[str, Any]] = []
        for r in rows:
            try:
                payload = json.loads(r["payload_json"] or "{}")
            except Exception:
                payload = {}
            out.append(
                {
                    "id": str(r["id"]),
                    "module_id": str(r["module_id"]),
                    "kind": str(r["kind"]),
                    "title": str(r["title"]),
                    "payload": payload,
                    "created_at": str(r["created_at"]),
                    "updated_at": str(r["updated_at"]),
                }
            )
        return out


def upsert_module_item(
    module_id: str,
    kind: str,
    payload: Any,
    title: str = "",
    item_id: str | None = None,
) -> dict[str, Any]:
    iid = (item_id or "").strip() or uuid.uuid4().hex[:16]
    now = _utc_now_iso()
    with get_connection() as conn:
        existing = conn.execute(
            "SELECT created_at FROM module_kv_items WHERE id = ? AND module_id = ?",
            (iid, module_id),
        ).fetchone()
        created_at = str(existing["created_at"]) if existing and existing["created_at"] else now
        conn.execute(
            """
            INSERT OR REPLACE INTO module_kv_items
            (id, module_id, kind, title, payload_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (iid, module_id, kind, title, json.dumps(payload), created_at, now),
        )
    return {
        "id": iid,
        "module_id": module_id,
        "kind": kind,
        "title": title,
        "payload": payload,
        "created_at": created_at,
        "updated_at": now,
    }


def delete_module_item(module_id: str, item_id: str) -> bool:
    with get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM module_kv_items WHERE module_id = ? AND id = ?",
            (module_id, item_id),
        )
        return cur.rowcount > 0


def purge_module_db_records(module_id: str) -> None:
    """Remove all per-module migration, setting, and generic KV records on full data uninstall."""
    with get_connection() as conn:
        conn.execute("DELETE FROM module_migrations WHERE module_id = ?", (module_id,))
        conn.execute("DELETE FROM module_settings WHERE module_id = ?", (module_id,))
        conn.execute("DELETE FROM module_kv_items WHERE module_id = ?", (module_id,))


def get_active_projects_dir() -> Path:
    """Return active projects root (SQLite preference override -> .env/default sibling folder)."""
    saved = get_app_setting("projects_root_dir", "").strip()
    if saved:
        return resolve_path_value(saved)
    return settings.resolved_projects_dir


def get_active_models_dir() -> Path:
    """Return active ComfyUI-style models root (SQLite preference override -> .env/default ./models)."""
    saved = get_app_setting("models_root_dir", "").strip()
    if saved:
        return resolve_path_value(saved)
    return settings.resolved_models_dir


def get_default_downloads_dir() -> Path:
    """Detect the OS user Downloads folder dynamically on both Linux and Windows."""
    downloads = (Path.home() / "Downloads").resolve()
    if downloads.is_dir():
        return downloads
    return Path.home().resolve()


def get_global_inbox_dir() -> Path:
    """Return active global Downloads / Watch folder (SQLite preference -> OS ~/Downloads)."""
    saved = get_app_setting("global_inbox_dir", "").strip()
    if saved:
        return resolve_path_value(saved)
    return get_default_downloads_dir()


def init_db() -> None:
    """Run pending versioned SQLite migrations and seed initial defaults."""
    with get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            """
        )

        applied = {
            row["version"]
            for row in conn.execute("SELECT version FROM schema_migrations").fetchall()
        }

        for version, name, migrate_fn in MIGRATIONS:
            if version in applied:
                continue
            migrate_fn(conn)
            conn.execute(
                "INSERT INTO schema_migrations (version, name) VALUES (?, ?)",
                (version, name),
            )

        _seed_defaults(conn)
