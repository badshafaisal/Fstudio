from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import os
import subprocess
import threading
import time
from typing import Any, Callable, Iterator
import uuid
from .terminal_ui import terminal_ui


def terminate_subprocess(proc: subprocess.Popen | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
    else:
        proc.terminate()
    try:
        proc.wait(timeout=4)
    except subprocess.TimeoutExpired:
        proc.kill()


class JobQueue:
    """Shared background ThreadPoolExecutor + live progress/cancellation registry."""

    def __init__(self, max_workers: int = 2, prefix: str = "fstudio-job") -> None:
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix=prefix)
        self._lock = threading.Lock()
        self._heavy_lock = threading.Lock()
        self._jobs: dict[str, dict[str, Any]] = {}
        self._procs: dict[str, subprocess.Popen] = {}
        self._cancelled: set[str] = set()
        self._terminal_listeners: list[Callable[[dict[str, Any]], None]] = []
        self._terminal_notified: set[str] = set()

    def add_terminal_listener(self, fn: Callable[[dict[str, Any]], None]) -> None:
        with self._lock:
            if fn not in self._terminal_listeners:
                self._terminal_listeners.append(fn)

    def _notify_terminal(self, snapshot: dict[str, Any]) -> None:
        status = str(snapshot.get("status") or "").lower()
        jid = str(snapshot.get("job_id") or "")
        if not jid or status not in {"completed", "error", "cancelled"}:
            return
        with self._lock:
            if jid in self._terminal_notified:
                return
            self._terminal_notified.add(jid)
            if len(self._terminal_notified) > 1000:
                self._terminal_notified.clear()
            listeners = list(self._terminal_listeners)
        for fn in listeners:
            try:
                fn(snapshot)
            except Exception:
                pass

    def create(self, namespace: str, initial_data: dict[str, Any]) -> dict[str, Any]:
        job_id = uuid.uuid4().hex[:12]
        now = time.time()
        record = {
            "job_id": job_id,
            "namespace": namespace,
            "status": "queued",
            "percent": 0.0,
            "error": "",
            "created_at": now,
            "updated_at": now,
            **initial_data,
        }
        with self._lock:
            self._jobs[job_id] = record
        snapshot = dict(record)
        try:
            terminal_ui.on_job_start(snapshot)
        except Exception:
            pass
        return snapshot

    def submit(self, fn: Callable[..., Any], *args: Any, **kwargs: Any) -> None:
        self._executor.submit(fn, *args, **kwargs)

    def update(self, job_id: str, **fields: Any) -> None:
        snapshot: dict[str, Any] | None = None
        prev_status = ""
        with self._lock:
            job = self._jobs.get(job_id)
            if job is not None:
                prev_status = str(job.get("status") or "")
                job.update(fields)
                job["updated_at"] = time.time()
                snapshot = dict(job)
        if snapshot is not None:
            try:
                terminal_ui.on_job_update(snapshot, prev_status=prev_status)
            except Exception:
                pass
            self._notify_terminal(snapshot)

    def set_proc(self, job_id: str, proc: subprocess.Popen | None) -> None:
        with self._lock:
            if proc is None:
                self._procs.pop(job_id, None)
            else:
                self._procs[job_id] = proc

    def is_cancelled(self, job_id: str) -> bool:
        with self._lock:
            return job_id in self._cancelled

    def finish_cleanup(self, job_id: str) -> None:
        with self._lock:
            self._cancelled.discard(job_id)
            self._procs.pop(job_id, None)

    def get(self, job_id: str, namespace: str | None = None) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return None
            if namespace is not None and job.get("namespace") != namespace:
                return None
            return dict(job)

    def list(self, namespace: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            items = [
                dict(j)
                for j in self._jobs.values()
                if namespace is None or j.get("namespace") == namespace
            ]
        items.sort(key=lambda j: j["created_at"], reverse=True)
        return items

    def cancel(self, job_id: str, namespace: str | None = None) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None or (namespace is not None and job.get("namespace") != namespace):
                return None
            if job["status"] in {"completed", "error", "cancelled"}:
                return dict(job)
            prev_status = str(job.get("status") or "")
            self._cancelled.add(job_id)
            proc = self._procs.get(job_id)
            job["status"] = "cancelled"
            job["updated_at"] = time.time()
            snapshot = dict(job)

        terminate_subprocess(proc)
        try:
            terminal_ui.on_job_update(snapshot, prev_status=prev_status)
        except Exception:
            pass
        self._notify_terminal(snapshot)
        return snapshot

    @contextmanager
    def heavy_slot(
        self,
        job_id: str,
        waiting_detail: str = "Waiting for another heavy GPU/CPU job to finish...",
    ) -> Iterator[None]:
        """Serialize heavy GPU/CPU jobs (encode/transcribe/render) while keeping waiting jobs cancellable."""
        notified = False
        acquired = False
        try:
            while not acquired:
                if self.is_cancelled(job_id):
                    raise InterruptedError("Cancelled while waiting in queue.")
                if self._heavy_lock.acquire(timeout=0.25):
                    acquired = True
                    break
                if not notified:
                    notified = True
                    self.update(job_id, status="waiting", detail=waiting_detail)
            if self.is_cancelled(job_id):
                raise InterruptedError("Cancelled.")
            yield
        finally:
            if acquired:
                self._heavy_lock.release()

    def remove(self, job_id: str, namespace: str | None = None) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None or (namespace is not None and job.get("namespace") != namespace):
                return None
            if job["status"] not in {"completed", "error", "cancelled"}:
                return None
            self._jobs.pop(job_id, None)
            self._cancelled.discard(job_id)
            self._procs.pop(job_id, None)
            return dict(job)

    def clear_finished(self, namespace: str | None = None) -> int:
        removed = 0
        with self._lock:
            to_remove = [
                jid
                for jid, job in self._jobs.items()
                if (namespace is None or job.get("namespace") == namespace)
                and job["status"] in {"completed", "error", "cancelled"}
            ]
            for jid in to_remove:
                self._jobs.pop(jid, None)
                removed += 1
        return removed


job_queue = JobQueue(max_workers=3, prefix="fstudio-worker")
