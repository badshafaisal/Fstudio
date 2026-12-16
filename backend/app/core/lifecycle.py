import json
import os
import threading
import time
import uuid
from fastapi import HTTPException
from backend.app.core.config import settings

# Unique per backend Python process so the browser knows when the NEW server is up after a restart
BOOT_ID = uuid.uuid4().hex[:12]


def is_managed_launcher() -> bool:
    """Return True when launched via scripts/launch.py (run_gpu.sh/.bat or run_cpu.sh/.bat)."""
    return os.environ.get("STUDIO_MANAGED_LAUNCHER") == "1"


def schedule_full_restart(reason: str = "user") -> dict:
    """Signal scripts/launch.py to stop backend + frontend and re-exec the full launcher in-place."""
    if not is_managed_launcher():
        raise HTTPException(
            status_code=400,
            detail=(
                "Please restart once from your terminal using run_gpu.sh/.bat or run_cpu.sh/.bat "
                "so the updated launcher takes control. After that, in-app Restart works automatically."
            ),
        )

    signal_file = settings.restart_signal_file
    payload = json.dumps({"requested_at": time.time(), "reason": str(reason or "user"), "boot_id": BOOT_ID})

    def _write_signal() -> None:
        time.sleep(0.3)
        try:
            signal_file.parent.mkdir(parents=True, exist_ok=True)
            tmp = signal_file.with_suffix(".signal.tmp")
            tmp.write_text(payload, encoding="utf-8")
            tmp.replace(signal_file)
        except OSError:
            pass

    threading.Thread(target=_write_signal, daemon=True, name="fstudio-restart-signal").start()
    return {"restarting": True, "boot_id": BOOT_ID, "mode": "full"}
