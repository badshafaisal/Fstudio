"""Clean, thread-safe, zero-dependency terminal progress bars & quiet HTTP access logging.

Automatically renders live single-line ANSI progress bars for every job flowing through
JobQueue (downloads, installs, voice generation, Whisper transcription, FFmpeg renders)
while keeping 4xx/5xx HTTP errors and tracebacks clearly visible.
Set STUDIO_VERBOSE_HTTP=1 to restore full uvicorn access logs.
Set STUDIO_QUIET_TERMINAL=1 to disable progress output completely.
"""

from datetime import datetime
import logging
import os
import shutil
import sys
import threading
import time
from typing import Any

_TERMINAL_STATES = {"completed", "error", "cancelled"}
_DOWNLOAD_STATES = {"downloading", "installing", "extracting", "migrating"}
_WORK_STATES = {
    "generating",
    "transcribing",
    "rendering",
    "exporting",
    "converting",
    "compressing",
    "verifying",
    "waiting",
    "mastering",
}
_SPINNER = ("⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏")

_NS_LABELS = {
    "manager": "manager",
    "voice_lite": "voice-lite",
    "voice": "voice-pro",
    "voxcpm2": "voxcpm2",
    "subtitles": "subtitles",
    "downloader": "download",
    "video_to_audio": "video",
    "tools": "video",
    "image_tools": "image",
    "ai_chat": "ai-chat",
}


def _enable_windows_ansi() -> bool:
    if os.name != "nt":
        return True
    try:
        import ctypes

        kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
        handle = kernel32.GetStdHandle(-11)  # STD_OUTPUT_HANDLE
        mode = ctypes.c_ulong()
        if not kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
            return False
        # ENABLE_VIRTUAL_TERMINAL_PROCESSING = 0x0004
        return bool(kernel32.SetConsoleMode(handle, mode.value | 0x0004))
    except Exception:
        return False


def _now_hhmmss() -> str:
    return datetime.now().strftime("%H:%M:%S")


def _fmt_elapsed(seconds: float) -> str:
    sec = max(0.0, float(seconds))
    if sec < 60:
        return f"{sec:.1f}s"
    mins = int(sec // 60)
    rem = int(round(sec % 60))
    return f"{mins}m{rem:02d}s"


def _clean_text(raw: Any, max_len: int = 80) -> str:
    txt = " ".join(str(raw or "").replace("\r", " ").replace("\n", " ").split())
    if len(txt) <= max_len:
        return txt
    return txt[: max(1, max_len - 1)].rstrip() + "…"


class TerminalUI:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._active: dict[str, dict[str, Any]] = {}
        self._finished_logged: set[str] = set()
        self._last_bucket: dict[str, int] = {}
        self._has_line = False
        self._last_draw = 0.0
        self._spin_idx = 0
        self._ansi_checked = False
        self._ansi_ok = False

    def _disabled(self) -> bool:
        return os.environ.get("STUDIO_QUIET_TERMINAL", "").strip() == "1"

    def _is_tty(self) -> bool:
        try:
            return bool(sys.stdout.isatty())
        except Exception:
            return False

    def _use_color(self) -> bool:
        if os.environ.get("NO_COLOR") is not None or not self._is_tty():
            return False
        if not self._ansi_checked:
            self._ansi_checked = True
            self._ansi_ok = _enable_windows_ansi()
        return self._ansi_ok

    def _c(self, text: str, code: str) -> str:
        if not self._use_color():
            return text
        return f"\033[{code}m{text}\033[0m"

    def _write_raw(self, text: str) -> None:
        try:
            sys.stdout.write(text)
            sys.stdout.flush()
        except Exception:
            pass

    def _clear_locked(self) -> None:
        if self._has_line and self._is_tty():
            self._write_raw("\r\033[2K" if self._use_color() else "\r" + " " * 100 + "\r")
            self._has_line = False

    def clear_line(self) -> None:
        with self._lock:
            self._clear_locked()

    def _ns_tag(self, job: dict[str, Any]) -> str:
        ns = str(job.get("namespace") or "job")
        return _NS_LABELS.get(ns, ns)

    def _pick_primary_locked(self) -> dict[str, Any] | None:
        if not self._active:
            return None
        running = [j for j in self._active.values() if j.get("status") != "queued"]
        pool = running or list(self._active.values())
        pool.sort(key=lambda j: float(j.get("updated_at") or j.get("created_at") or 0.0), reverse=True)
        return pool[0]

    def _render_active_locked(self, force: bool = False) -> None:
        if not self._active or not self._is_tty():
            return
        now = time.monotonic()
        if not force and (now - self._last_draw) < 0.10:
            return
        self._last_draw = now
        self._spin_idx = (self._spin_idx + 1) % len(_SPINNER)

        job = self._pick_primary_locked()
        if job is None:
            return
        status = str(job.get("status") or "running").lower()
        pct = max(0.0, min(100.0, float(job.get("percent") or 0.0)))
        cols = max(60, int(shutil.get_terminal_size((100, 24)).columns) - 1)
        bar_w = 20 if cols >= 90 else 12
        filled = int(round((pct / 100.0) * bar_w))
        bar = "█" * filled + "░" * (bar_w - filled)
        extra = f" (+{len(self._active) - 1})" if len(self._active) > 1 else ""

        ns = self._ns_tag(job)
        title = _clean_text(job.get("title") or job.get("name") or status, 28)
        detail = _clean_text(job.get("detail") or status, max(16, cols - (len(ns) + len(title) + bar_w + 22)))
        speed = str(job.get("speed") or "").strip()
        eta = str(job.get("eta") or "").strip()
        if speed and speed not in detail:
            detail = _clean_text(f"{detail} · {speed}" + (f" ETA {eta}" if eta else ""), max(16, cols - (len(ns) + len(title) + bar_w + 20)))

        color = "36" if status in _DOWNLOAD_STATES else ("32" if status in _WORK_STATES else "34")
        spin = _SPINNER[self._spin_idx]
        prefix = f"{self._c(spin, color)} {self._c(f'[{ns}]', '1;' + color)} {title}"
        plain_prefix = f"{spin} [{ns}] {title}"
        meter = f"[{self._c(bar, color)}] {pct:5.1f}%"
        plain_meter = f"[{bar}] {pct:5.1f}%"
        line = f"{prefix}  {meter}  {self._c(detail + extra, '90')}"
        plain_len = len(plain_prefix) + 2 + len(plain_meter) + 2 + len(detail) + len(extra)
        if plain_len > cols:
            trim = max(0, len(detail) - (plain_len - cols))
            short_d = _clean_text(detail, trim) if trim >= 4 else ""
            line = f"{prefix}  {meter}" + (f"  {self._c(short_d + extra, '90')}" if (short_d or extra) else "")

        clear = "\033[2K" if self._use_color() else ""
        self._write_raw(f"\r{clear}{line}")
        self._has_line = True

    def on_job_start(self, job: dict[str, Any]) -> None:
        if self._disabled():
            return
        jid = str(job.get("job_id") or "")
        if not jid:
            return
        with self._lock:
            self._active[jid] = dict(job)
            self._last_bucket[jid] = -1
            if self._is_tty():
                self._render_active_locked(force=True)
            else:
                ns = self._ns_tag(job)
                title = _clean_text(job.get("title") or "Job", 60)
                self._write_raw(f"[{_now_hhmmss()}] [{ns}] START {title}\n")

    def on_job_update(self, job: dict[str, Any], prev_status: str = "") -> None:
        if self._disabled():
            return
        jid = str(job.get("job_id") or "")
        if not jid:
            return
        status = str(job.get("status") or "").lower()
        with self._lock:
            if status in _TERMINAL_STATES:
                self._active.pop(jid, None)
                self._last_bucket.pop(jid, None)
                if jid in self._finished_logged:
                    return
                self._finished_logged.add(jid)
                if len(self._finished_logged) > 500:
                    self._finished_logged.clear()
                self._clear_locked()
                self._print_finished_locked(job, status)
                if self._active and self._is_tty():
                    self._render_active_locked(force=True)
                return

            prev_pct = float((self._active.get(jid) or {}).get("percent") or 0.0)
            self._active[jid] = dict(job)
            pct = float(job.get("percent") or 0.0)
            if self._is_tty():
                force = (status != prev_status) or abs(pct - prev_pct) >= 2.0
                self._render_active_locked(force=force)
            else:
                bucket = int(max(0.0, min(100.0, pct)) // 25)
                if bucket > self._last_bucket.get(jid, -1) and bucket > 0:
                    self._last_bucket[jid] = bucket
                    ns = self._ns_tag(job)
                    title = _clean_text(job.get("title") or "Job", 40)
                    detail = _clean_text(job.get("detail") or status, 60)
                    self._write_raw(f"[{_now_hhmmss()}] [{ns}] {pct:3.0f}% {title} — {detail}\n")

    def _print_finished_locked(self, job: dict[str, Any], status: str) -> None:
        ns = self._ns_tag(job)
        title = _clean_text(job.get("name") or job.get("title") or "Job", 48)
        elapsed = float(job.get("elapsed_sec") or 0.0)
        if elapsed <= 0 and job.get("created_at"):
            elapsed = max(0.0, time.time() - float(job["created_at"]))
        ts = self._c(_now_hhmmss(), "90")
        dur = self._c(f"({_fmt_elapsed(elapsed)})", "90")
        if status == "completed":
            detail = _clean_text(job.get("detail") or "Done", 96)
            self._write_raw(f"{ts} {self._c('✓', '1;32')} {self._c(f'[{ns}]', '1;32')} {title} — {detail} {dur}\n")
        elif status == "error":
            err = str(job.get("error") or job.get("detail") or "Unknown error").strip()
            self._write_raw(f"{ts} {self._c('✗', '1;31')} {self._c(f'[{ns}]', '1;31')} {title} — {self._c(err, '31')} {dur}\n")
        else:
            self._write_raw(f"{ts} {self._c('⊘', '1;33')} {self._c(f'[{ns}]', '1;33')} {title} — Cancelled {dur}\n")


terminal_ui = TerminalUI()


class _CleanAccessLogFilter(logging.Filter):
    _fstudio_clean_filter = True

    def filter(self, record: logging.LogRecord) -> bool:
        if os.environ.get("STUDIO_VERBOSE_HTTP", "").strip() == "1":
            terminal_ui.clear_line()
            return True
        status_code = 0
        args = record.args
        if isinstance(args, tuple) and len(args) >= 5:
            try:
                status_code = int(args[4])
            except (TypeError, ValueError):
                status_code = 0
        else:
            msg = record.getMessage()
            if '" 200 ' in msg or '" 206 ' in msg or '" 204 ' in msg or '" 304 ' in msg or '" 201 ' in msg:
                return False
        if 0 < status_code < 400:
            return False
        terminal_ui.clear_line()
        return True


class _ClearProgressLineFilter(logging.Filter):
    _fstudio_clear_filter = True

    def filter(self, record: logging.LogRecord) -> bool:
        if record.levelno >= logging.INFO:
            terminal_ui.clear_line()
        return True


def install_clean_terminal_logging() -> None:
    """Suppress noisy 2xx/3xx HTTP polling logs while keeping all 4xx/5xx errors & clearing progress bars."""
    access_logger = logging.getLogger("uvicorn.access")
    if not any(getattr(f, "_fstudio_clean_filter", False) for f in access_logger.filters):
        access_logger.addFilter(_CleanAccessLogFilter())

    for name in ("uvicorn.error", "uvicorn", "fastapi"):
        logger = logging.getLogger(name)
        if not any(getattr(f, "_fstudio_clear_filter", False) for f in logger.filters):
            logger.addFilter(_ClearProgressLineFilter())
