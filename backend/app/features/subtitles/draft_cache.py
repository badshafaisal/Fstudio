import json
from pathlib import Path
from fastapi import HTTPException
from backend.app.core.path_guard import get_projects_root, resolve_safe_path
from .schemas import SubtitleDraft, SubtitleSegment, SubtitleStyle, SubtitleWord

DRAFT_SUFFIX = ".subdraft.json"


def group_words_into_segments(
    raw_segments: list[dict],
    max_words_per_cue: int = 5,
    max_cue_duration: float = 4.2,
    max_pause_gap: float = 0.65,
) -> list[SubtitleSegment]:
    """
    Convert word-timestamped Whisper segments into crisp, readable subtitle cues.
    Preserves exact word start/end timings for WYSIWYG karaoke/highlight/marker effects.
    """
    cues: list[SubtitleSegment] = []
    cue_idx = 0

    for raw in raw_segments:
        raw_words = raw.get("words") or []
        if not raw_words:
            txt = (raw.get("text") or "").strip()
            if not txt:
                continue
            start = max(0.0, float(raw.get("start", 0.0)))
            end = max(start + 0.1, float(raw.get("end", start + 1.0)))
            tokens = txt.split()
            dur_step = (end - start) / max(1, len(tokens))
            built_words = [
                SubtitleWord(
                    text=tok,
                    start=round(start + i * dur_step, 3),
                    end=round(start + (i + 1) * dur_step, 3),
                )
                for i, tok in enumerate(tokens)
            ]
            cue_idx += 1
            cues.append(
                SubtitleSegment(
                    id=f"seg_{cue_idx:04d}",
                    start=round(start, 3),
                    end=round(end, 3),
                    text=" ".join(tokens),
                    words=built_words,
                )
            )
            continue

        buf: list[SubtitleWord] = []

        def flush() -> None:
            nonlocal cue_idx, buf
            if not buf:
                return
            cue_idx += 1
            c_start = buf[0].start
            c_end = max(buf[-1].end, c_start + 0.12)
            cues.append(
                SubtitleSegment(
                    id=f"seg_{cue_idx:04d}",
                    start=round(c_start, 3),
                    end=round(c_end, 3),
                    text=" ".join(w.text for w in buf),
                    words=buf,
                )
            )
            buf = []

        for w in raw_words:
            w_text = str(w.get("word") or w.get("text") or "").strip()
            if not w_text:
                continue
            w_start = max(0.0, float(w.get("start", 0.0)))
            w_end = max(w_start + 0.04, float(w.get("end", w_start + 0.15)))
            item = SubtitleWord(text=w_text, start=round(w_start, 3), end=round(w_end, 3))

            if buf:
                gap = item.start - buf[-1].end
                elapsed = item.end - buf[0].start
                prev_sentence_end = buf[-1].text.rstrip("\"'”’)]").endswith((".", "!", "?", "।"))
                if (
                    len(buf) >= max_words_per_cue
                    or gap >= max_pause_gap
                    or elapsed >= max_cue_duration
                    or prev_sentence_end
                ):
                    flush()
            buf.append(item)
        flush()

    return cues


def build_draft(
    *,
    source_rel_path: str,
    duration: float,
    language: str,
    model: str,
    raw_segments: list[dict],
    max_words_per_cue: int,
    canvas_width: int,
    canvas_height: int,
    fps: int,
    style: SubtitleStyle,
) -> SubtitleDraft:
    segments = group_words_into_segments(raw_segments, max_words_per_cue=max_words_per_cue)
    resolved_dur = duration
    if resolved_dur <= 0.0 and segments:
        resolved_dur = segments[-1].end + 0.25
    return SubtitleDraft(
        version=1,
        source_path=source_rel_path,
        duration=round(max(0.0, resolved_dur), 3),
        language=language,
        model=model,
        canvas_width=canvas_width,
        canvas_height=canvas_height,
        fps=fps,
        style=style,
        segments=segments,
    )


def save_draft_file(draft: SubtitleDraft, dest_path: Path) -> str:
    """Atomically write .subdraft.json inside projects root and return its relative POSIX path."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest_path.with_suffix(dest_path.suffix + ".tmp")
    tmp.write_text(
        json.dumps(draft.model_dump(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    tmp.replace(dest_path)
    base = get_projects_root()
    return dest_path.relative_to(base).as_posix()


def load_draft_by_rel_path(rel_path: str) -> tuple[Path, SubtitleDraft]:
    target = resolve_safe_path(rel_path, allow_root=False)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Subtitle draft file not found.")
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
        return target, SubtitleDraft.model_validate(raw)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid subtitle draft JSON: {exc}") from exc
