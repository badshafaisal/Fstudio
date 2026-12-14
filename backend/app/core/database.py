from contextlib import contextmanager
import sqlite3
from pathlib import Path
from typing import Callable, Iterator
from backend.app.core.config import resolve_path_value, settings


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


MIGRATIONS: list[tuple[int, str, Callable[[sqlite3.Connection], None]]] = [
    (1, "initial_core_tables", _m001_initial_core_tables),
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


def get_active_projects_dir() -> Path:
    """Return active projects root (SQLite preference override -> .env/default sibling folder)."""
    saved = get_app_setting("projects_root_dir", "").strip()
    if saved:
        return resolve_path_value(saved)
    return settings.resolved_projects_dir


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
