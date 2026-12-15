import re
from .schemas import SubtitleDraft, SubtitleSegment, SubtitleStyle


def _format_srt_time(seconds: float) -> str:
    total_ms = max(0, int(round(seconds * 1000.0)))
    hours, rem = divmod(total_ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    secs, ms = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{ms:03d}"


def _format_ass_time(seconds: float) -> str:
    total_cs = max(0, int(round(seconds * 100.0)))
    hours, rem = divmod(total_cs, 360_000)
    minutes, rem = divmod(rem, 6_000)
    secs, cs = divmod(rem, 100)
    return f"{hours}:{minutes:02d}:{secs:02d}.{cs:02d}"


def hex_to_ass_color(hex_color: str, alpha: int = 0) -> str:
    """Convert #RRGGBB to ASS &HAABBGGRR& format (alpha 00=opaque, FF=transparent)."""
    cleaned = (hex_color or "#FFFFFF").strip().lstrip("#")
    if len(cleaned) == 3:
        cleaned = "".join(ch * 2 for ch in cleaned)
    if not re.fullmatch(r"[0-9a-fA-F]{6}", cleaned):
        cleaned = "FFFFFF"
    rr, gg, bb = cleaned[0:2], cleaned[2:4], cleaned[4:6]
    aa = max(0, min(255, int(alpha)))
    return f"&H{aa:02X}{bb.upper()}{gg.upper()}{rr.upper()}&"


def _escape_ass_text(text: str) -> str:
    return (
        text.replace("\\", r"\\")
        .replace("{", r"\{")
        .replace("}", r"\}")
        .replace("\n", r"\N")
    )


def build_srt(draft: SubtitleDraft) -> str:
    """Generate clean, UTF-8 standard SubRip (.srt) compatible with DaVinci Resolve & YouTube."""
    blocks: list[str] = []
    idx = 0
    for seg in draft.segments:
        text = (seg.text or "").strip()
        if not text and seg.words:
            text = " ".join(w.text.strip() for w in seg.words if w.text.strip())
        if not text:
            continue
        start = max(0.0, float(seg.start))
        end = max(start + 0.08, float(seg.end))
        idx += 1
        blocks.append(f"{idx}\n{_format_srt_time(start)} --> {_format_srt_time(end)}\n{text}\n")
    return "\n".join(blocks).strip() + ("\n" if blocks else "")


def _build_override_prefix(style: SubtitleStyle, canvas_w: int, canvas_h: int) -> str:
    px = int(round(max(0.0, min(1.0, style.pos_x)) * canvas_w))
    py = int(round(max(0.0, min(1.0, style.pos_y)) * canvas_h))
    parts = [f"\\an{style.alignment}", f"\\pos({px},{py})"]
    if style.animation_type == "popup":
        parts.append(r"\fscx85\fscy85\t(0,95,\fscx104\fscy104)\t(95,165,\fscx100\fscy100)")
    elif style.animation_type == "bounce":
        parts.append(r"\fscx72\fscy72\t(0,110,\fscx110\fscy110)\t(110,200,\fscx100\fscy100)")
    elif style.animation_type == "marker":
        parts.append(r"\fscx96\fscy96\t(0,80,\fscx100\fscy100)")
    return "{" + "".join(parts) + "}"


def _render_segment_ass_lines(
    seg: SubtitleSegment,
    style: SubtitleStyle,
    canvas_w: int,
    canvas_h: int,
) -> list[str]:
    """
    Build ASS Dialogue line(s) for a segment.
    Supports:
      - Word-level active highlight / marker timing when words exist
      - Per-word user highlight/marker toggles
      - Popup, bounce, marker, and clean static styles
    """
    primary_ass = hex_to_ass_color(style.primary_color, 0)
    highlight_ass = hex_to_ass_color(style.highlight_color, 0)
    outline_ass = hex_to_ass_color(style.outline_color, 0)
    marker_box_ass = hex_to_ass_color(style.highlight_color, 20)
    prefix = _build_override_prefix(style, canvas_w, canvas_h)

    words = [w for w in seg.words if (w.text or "").strip()]
    if not words:
        clean_text = _escape_ass_text((seg.text or "").strip())
        if not clean_text:
            return []
        return [
            f"Dialogue: 0,{_format_ass_time(seg.start)},{_format_ass_time(max(seg.end, seg.start + 0.08))},Default,,0,0,0,,{prefix}{clean_text}"
        ]

    # When animation is popup/bounce/marker and word timings exist, emit crisp per-word active highlight slices
    use_active_word_slices = style.animation_type in {"popup", "bounce", "marker"} and len(words) > 1
    if not use_active_word_slices:
        chunks: list[str] = []
        for w in words:
            escaped = _escape_ass_text(w.text.strip())
            if w.marker:
                chunks.append(
                    f"{{\\bord8\\3c{marker_box_ass}\\c{primary_ass}}}{escaped}{{\\bord{style.outline_width:.1f}\\3c{outline_ass}\\c{primary_ass}}}"
                )
            elif w.highlight:
                chunks.append(f"{{\\c{highlight_ass}\\b1}}{escaped}{{\\c{primary_ass}\\b1}}")
            else:
                chunks.append(escaped)
        joined = " ".join(chunks)
        return [
            f"Dialogue: 0,{_format_ass_time(seg.start)},{_format_ass_time(max(seg.end, seg.start + 0.08))},Default,,0,0,0,,{prefix}{joined}"
        ]

    lines: list[str] = []
    seg_end = max(seg.end, words[-1].end, seg.start + 0.08)
    for active_idx, cur_word in enumerate(words):
        slice_start = seg.start if active_idx == 0 else max(seg.start, cur_word.start)
        if active_idx + 1 < len(words):
            slice_end = max(slice_start + 0.04, words[active_idx + 1].start)
        else:
            slice_end = max(slice_start + 0.04, seg_end)

        # Apply entry pop/bounce only on first slice of the cue so the whole line doesn't re-bounce every word
        slice_prefix = (
            prefix
            if active_idx == 0
            else f"{{\\an{style.alignment}\\pos({int(round(style.pos_x * canvas_w))},{int(round(style.pos_y * canvas_h))})}}"
        )

        word_parts: list[str] = []
        for idx, w in enumerate(words):
            escaped = _escape_ass_text(w.text.strip())
            is_current = idx == active_idx
            is_marked = w.marker or (style.animation_type == "marker" and is_current)
            is_lit = w.highlight or (style.animation_type in {"popup", "bounce"} and is_current)

            if is_marked:
                word_parts.append(
                    f"{{\\bord8\\3c{marker_box_ass}\\c{primary_ass}}}{escaped}{{\\bord{style.outline_width:.1f}\\3c{outline_ass}\\c{primary_ass}}}"
                )
            elif is_lit:
                word_parts.append(f"{{\\c{highlight_ass}}}{escaped}{{\\c{primary_ass}}}")
            else:
                word_parts.append(escaped)

        lines.append(
            f"Dialogue: 0,{_format_ass_time(slice_start)},{_format_ass_time(slice_end)},Default,,0,0,0,,{slice_prefix}{' '.join(word_parts)}"
        )

    return lines


def build_ass(draft: SubtitleDraft) -> str:
    """Convert normalized 1920x1080 (or 1080x1920) JSON draft into libass-ready .ass script."""
    st = draft.style
    w = int(draft.canvas_width)
    h = int(draft.canvas_height)

    primary = hex_to_ass_color(st.primary_color, 0)
    secondary = hex_to_ass_color(st.highlight_color, 0)
    outline = hex_to_ass_color(st.outline_color, 0)
    shadow = hex_to_ass_color("#000000", 110)

    border_style = 1
    shadow_depth = 2 if st.outline_width > 0 else 0
    font_name = (st.font_family or "Arial").replace(",", " ").strip() or "Arial"

    header = [
        "[Script Info]",
        "Title: StudioOS Subtitle Studio",
        "ScriptType: v4.00+",
        f"PlayResX: {w}",
        f"PlayResY: {h}",
        "WrapStyle: 2",
        "ScaledBorderAndShadow: yes",
        "YCbCr Matrix: TV.709",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
        "Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Default,{font_name},{st.font_size},{primary},{secondary},{outline},{shadow},"
        f"-1,0,0,0,100,100,0,0,{border_style},{st.outline_width:.1f},{shadow_depth},{st.alignment},60,60,48,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]

    events: list[str] = []
    for seg in draft.segments:
        events.extend(_render_segment_ass_lines(seg, st, w, h))

    return "\n".join(header + events) + "\n"
