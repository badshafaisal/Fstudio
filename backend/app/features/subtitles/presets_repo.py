import sqlite3
from fastapi import HTTPException
from backend.app.core.database import get_connection
from .schemas import SubtitlePresetCreate


def _row_to_dict(row: sqlite3.Row) -> dict:
    return {
        "id": int(row["id"]),
        "name": str(row["name"]),
        "font_family": str(row["font_family"]),
        "font_size": int(row["font_size"]),
        "primary_color": str(row["primary_color"]),
        "highlight_color": str(row["highlight_color"]),
        "outline_color": str(row["outline_color"]),
        "outline_width": float(row["outline_width"]),
        "alignment": int(row["alignment"]),
        "pos_x": float(row["pos_x"]),
        "pos_y": float(row["pos_y"]),
        "animation_type": str(row["animation_type"]),
    }


def list_presets() -> list[dict]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, name, font_family, font_size, primary_color, highlight_color,
                   outline_color, outline_width, alignment, pos_x, pos_y, animation_type
            FROM subtitle_presets
            ORDER BY id ASC
            """
        ).fetchall()
    return [_row_to_dict(r) for r in rows]


def save_preset(payload: SubtitlePresetCreate) -> dict:
    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Preset name cannot be empty.")

    with get_connection() as conn:
        existing = conn.execute(
            "SELECT id FROM subtitle_presets WHERE LOWER(name) = LOWER(?)",
            (clean_name,),
        ).fetchone()
        if existing is not None:
            conn.execute(
                """
                UPDATE subtitle_presets
                SET font_family = ?, font_size = ?, primary_color = ?, highlight_color = ?,
                    outline_color = ?, outline_width = ?, alignment = ?, pos_x = ?, pos_y = ?,
                    animation_type = ?
                WHERE id = ?
                """,
                (
                    payload.font_family.strip() or "Arial",
                    payload.font_size,
                    payload.primary_color,
                    payload.highlight_color,
                    payload.outline_color,
                    payload.outline_width,
                    payload.alignment,
                    payload.pos_x,
                    payload.pos_y,
                    payload.animation_type,
                    int(existing["id"]),
                ),
            )
            preset_id = int(existing["id"])
        else:
            cur = conn.execute(
                """
                INSERT INTO subtitle_presets
                (name, font_family, font_size, primary_color, highlight_color,
                 outline_color, outline_width, alignment, pos_x, pos_y, animation_type)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    clean_name,
                    payload.font_family.strip() or "Arial",
                    payload.font_size,
                    payload.primary_color,
                    payload.highlight_color,
                    payload.outline_color,
                    payload.outline_width,
                    payload.alignment,
                    payload.pos_x,
                    payload.pos_y,
                    payload.animation_type,
                ),
            )
            preset_id = int(cur.lastrowid)

        row = conn.execute(
            """
            SELECT id, name, font_family, font_size, primary_color, highlight_color,
                   outline_color, outline_width, alignment, pos_x, pos_y, animation_type
            FROM subtitle_presets
            WHERE id = ?
            """,
            (preset_id,),
        ).fetchone()

    assert row is not None
    return _row_to_dict(row)


def delete_preset(preset_id: int) -> dict:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, name FROM subtitle_presets WHERE id = ?",
            (preset_id,),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Subtitle preset not found.")
        conn.execute("DELETE FROM subtitle_presets WHERE id = ?", (preset_id,))
    return {"deleted": True, "id": preset_id, "name": str(row["name"])}
