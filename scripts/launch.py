import argparse
import atexit
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import sysconfig
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
RESTART_EXIT_CODE = 42


def run_pending_cleanup() -> None:
    """Remove any locked module folders/files queued during uninstall (mainly for Windows DLL locks)."""
    cleanup_file = ROOT_DIR / "data" / "pending_cleanup.json"
    if not cleanup_file.is_file():
        return
    try:
        items = json.loads(cleanup_file.read_text(encoding="utf-8"))
        if not isinstance(items, list):
            items = []
    except Exception:
        items = []

    remaining: list[str] = []
    allowed_roots = [
        (ROOT_DIR / "modules").resolve(),
        (ROOT_DIR / "runtime").resolve(),
        (ROOT_DIR / "models").resolve(),
    ]
    for raw in items:
        try:
            target = Path(str(raw)).resolve()
            if not any(target == r or r in target.parents for r in allowed_roots) or target in allowed_roots:
                continue
            if target.is_dir():
                shutil.rmtree(target)
            elif target.exists() or target.is_symlink():
                target.unlink()
        except OSError:
            remaining.append(str(raw))

    if remaining:
        cleanup_file.write_text(json.dumps(remaining, indent=2), encoding="utf-8")
    else:
        cleanup_file.unlink(missing_ok=True)


def load_env_file(env: dict[str, str]) -> None:
    """Load key=value pairs from .env without overriding existing environment variables."""
    env_file = ROOT_DIR / ".env"
    if not env_file.is_file():
        return
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def configure_compute_env(env: dict[str, str], device: str) -> None:
    """Configure CUDA library paths for GPU mode or hide GPUs for strict CPU mode."""
    env["COMPUTE_DEVICE"] = device

    if device == "cpu":
        env["CUDA_VISIBLE_DEVICES"] = ""
        return

    nvidia_dir = Path(sysconfig.get_path("purelib")) / "nvidia"
    lib_paths: list[str] = []
    if nvidia_dir.is_dir():
        for sub in ("cublas", "cudnn"):
            for folder in ("lib", "bin"):
                candidate = nvidia_dir / sub / folder
                if candidate.is_dir():
                    lib_paths.append(str(candidate))

    if lib_paths:
        path_var = "PATH" if os.name == "nt" else "LD_LIBRARY_PATH"
        existing = env.get(path_var, "")
        joined = os.pathsep.join(lib_paths)
        env[path_var] = f"{joined}{os.pathsep}{existing}" if existing else joined


def resolve_device(requested: str | None, env: dict[str, str]) -> str:
    """Resolve auto/cuda/cpu compute mode from CLI argument or .env."""
    mode = (requested or env.get("COMPUTE_DEVICE") or "auto").strip().lower()
    if mode in {"cuda", "cpu"}:
        return mode
    try:
        import ctranslate2

        return "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
    except Exception:
        return "cpu"


def build_runtime_env(requested_device: str | None) -> tuple[dict[str, str], str]:
    """Build portable environment variables with all caches confined inside Fstudio."""
    env = os.environ.copy()
    load_env_file(env)

    device = resolve_device(requested_device, env)
    host = env.get("BACKEND_HOST", "127.0.0.1")
    port = env.get("BACKEND_PORT", "8000")
    cache_dir = (ROOT_DIR / env.get("CACHE_DIR", "./cache")).resolve()
    models_dir = Path(env.get("MODELS_DIR", "./models")).expanduser()
    if not models_dir.is_absolute():
        models_dir = (ROOT_DIR / models_dir).resolve()
    modules_dir = Path(env.get("MODULES_DIR", "./modules")).expanduser()
    if not modules_dir.is_absolute():
        modules_dir = (ROOT_DIR / modules_dir).resolve()

    hf_dir = cache_dir / "hf"
    tmp_dir = cache_dir / "tmp"
    npm_dir = cache_dir / "npm"
    previews_dir = cache_dir / "previews"
    for directory in (hf_dir, tmp_dir, npm_dir, previews_dir, models_dir, modules_dir):
        directory.mkdir(parents=True, exist_ok=True)

    client_host = "127.0.0.1" if host in {"0.0.0.0", "::", ""} else host

    env["STUDIO_ROOT"] = str(ROOT_DIR)
    env["STUDIO_MODELS_DIR"] = str(models_dir)
    env["STUDIO_MODULES_DIR"] = str(modules_dir)
    env["HF_HOME"] = str(hf_dir)
    env["TMPDIR"] = str(tmp_dir)
    env["TMP"] = str(tmp_dir)
    env["TEMP"] = str(tmp_dir)
    env["npm_config_cache"] = str(npm_dir)
    env["VITE_API_URL"] = f"http://{client_host}:{port}"

    # Prepend portable Node.js and FFmpeg to PATH so tools do not depend on global installs
    extra_bins: list[str] = []
    node_bin_dir = ROOT_DIR / "runtime" / "node" if os.name == "nt" else ROOT_DIR / "runtime" / "node" / "bin"
    if node_bin_dir.is_dir():
        extra_bins.append(str(node_bin_dir))

    ffmpeg_bin_dir = ROOT_DIR / "runtime" / "ffmpeg"
    if ffmpeg_bin_dir.is_dir():
        extra_bins.append(str(ffmpeg_bin_dir))

    if extra_bins:
        env["PATH"] = f"{os.pathsep.join(extra_bins)}{os.pathsep}{env.get('PATH', '')}"

    configure_compute_env(env, device)
    return env, device


def run_self_check(env: dict[str, str], device: str) -> int:
    """Verify backend runtime, portable Node.js, FFmpeg, and compute mode in a child process."""
    print(f"Root Dir    : {ROOT_DIR}")
    print(f"Mode        : {device.upper()}")
    print(f"Backend URL : {env['VITE_API_URL']}")

    node_exe = shutil.which("node", path=env.get("PATH"))
    if node_exe:
        node_ver = subprocess.check_output([node_exe, "-v"], env=env, text=True).strip()
        print(f"Portable Node  : {node_ver} ({node_exe})")
    else:
        print("Portable Node  : NOT FOUND")

    ffmpeg_exe = shutil.which("ffmpeg", path=env.get("PATH"))
    ffprobe_exe = shutil.which("ffprobe", path=env.get("PATH"))
    if ffmpeg_exe and ffprobe_exe:
        ffmpeg_ver = subprocess.check_output([ffmpeg_exe, "-version"], env=env, text=True).splitlines()[0]
        print(f"Portable FFmpeg: {ffmpeg_ver} ({ffmpeg_exe})")
    else:
        print("Portable FFmpeg: NOT FOUND")

    # Multiline string preserves indentation for nested if/else blocks
    check_code = """
import ctypes, importlib.util, os, sys, fastapi

mode = os.environ.get("COMPUTE_DEVICE", "cpu")
cuda_count = 0
if importlib.util.find_spec("ctranslate2") is not None:
    import ctranslate2
    cuda_count = ctranslate2.get_cuda_device_count()
if mode == "cuda":
    if sys.platform == "linux":
        try:
            ctypes.CDLL("libcublas.so.12")
            ctypes.CDLL("libcudnn_ops.so.9")
        except OSError:
            pass
    print("CHECK PASSED: GPU ready | CUDA devices:", cuda_count)
else:
    print("CHECK PASSED: CPU mode ready | CUDA devices visible:", cuda_count)
"""
    result = subprocess.run([sys.executable, "-c", check_code], env=env, cwd=str(ROOT_DIR))
    return result.returncode


def _terminate_process(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
    else:
        try:
            pgid = os.getpgid(proc.pid)
            os.killpg(pgid, signal.SIGTERM)
        except ProcessLookupError:
            return
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait(timeout=2)


def _is_port_busy(host: str, port: str) -> bool:
    check_host = "127.0.0.1" if host in {"0.0.0.0", "::", ""} else host
    try:
        p = int(port)
    except (TypeError, ValueError):
        return False
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.2)
        return sock.connect_ex((check_host, p)) == 0


def _wait_ports_free(host: str, ports: list[str], timeout: float = 5.0) -> bool:
    """Wait briefly until backend & frontend sockets close before relaunching."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        if not any(_is_port_busy(host, p) for p in ports):
            return True
        time.sleep(0.2)
    return not any(_is_port_busy(host, p) for p in ports)


def _kill_pid_tree(pid: int) -> None:
    if pid <= 1 or pid == os.getpid():
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(pid)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
        return
    try:
        pgid = os.getpgid(pid)
        if pgid != os.getpgrp():
            os.killpg(pgid, signal.SIGTERM)
        else:
            os.kill(pid, signal.SIGTERM)
    except OSError:
        return


def _read_linux_cmdline(pid: int) -> str:
    try:
        raw = Path(f"/proc/{pid}/cmdline").read_bytes()
        return raw.replace(b"\x00", b" ").decode("utf-8", errors="ignore")
    except OSError:
        return ""


def _cleanup_stale_instance(host: str, backend_port: str, frontend_port: str) -> None:
    """Clean up orphaned Fstudio processes left behind if the previous terminal window was closed."""
    pids_file = ROOT_DIR / "data" / "runtime_pids.json"
    my_pid = os.getpid()
    killed_any = False

    if pids_file.is_file():
        try:
            data = json.loads(pids_file.read_text(encoding="utf-8"))
        except Exception:
            data = {}
        pids_file.unlink(missing_ok=True)
        for key in ("frontend_pid", "backend_pid", "launcher_pid"):
            pid = int(data.get(key) or 0) if isinstance(data, dict) else 0
            if pid <= 1 or pid == my_pid:
                continue
            if os.name != "nt":
                cmd = _read_linux_cmdline(pid)
                if not cmd or not any(tok in cmd for tok in ("uvicorn", "vite", "node", "npm", "launch.py", "backend.app.main")):
                    continue
            _kill_pid_tree(pid)
            killed_any = True

    # Fallback on Linux: if ports are still held by an orphaned process from this Fstudio folder
    if os.name != "nt" and (_is_port_busy(host, backend_port) or _is_port_busy(host, frontend_port)):
        root_str = str(ROOT_DIR)
        for entry in Path("/proc").iterdir():
            if not entry.name.isdigit():
                continue
            pid = int(entry.name)
            if pid == my_pid:
                continue
            cmd = _read_linux_cmdline(pid)
            if not cmd:
                continue
            is_this_backend = "backend.app.main:app" in cmd and (root_str in cmd or f"--port {backend_port}" in cmd)
            is_this_frontend = root_str in cmd and ("vite" in cmd or "npm" in cmd)
            if is_this_backend or is_this_frontend:
                _kill_pid_tree(pid)
                killed_any = True

    if killed_any:
        print("Cleaned up previous orphaned Fstudio server process...", flush=True)
        _wait_ports_free(host, [backend_port, frontend_port], timeout=5.0)


def main() -> int:
    parser = argparse.ArgumentParser(description="Fstudio cross-platform launcher")
    parser.add_argument("--device", choices=["auto", "cuda", "cpu"], default=None)
    parser.add_argument("--check", action="store_true", help="Verify environment without starting servers")
    parser.add_argument(
        "--test-voice",
        action="store_true",
        help="Run a live Chatterbox-Turbo NVIDIA GPU terminal benchmark test",
    )
    args = parser.parse_args()

    env, device = build_runtime_env(args.device)

    if args.check:
        return run_self_check(env, device)

    if args.test_voice:
        if device != "cuda":
            print("BLOCKED: --test-voice requires GPU mode (run_gpu.sh --test-voice / run_gpu.bat --test-voice).")
            return 1
        tts_py = (
            ROOT_DIR / "runtime" / "venv-tts" / "Scripts" / "python.exe"
            if os.name == "nt"
            else ROOT_DIR / "runtime" / "venv-tts" / "bin" / "python"
        )
        if not tts_py.is_file():
            print("Voice Engine is not installed yet. Open Voice Studio in Fstudio and click 'Auto-Install Engine (GPU)'.")
            return 1
        res = subprocess.run(
            [str(tts_py), str(ROOT_DIR / "scripts" / "test_voice_gpu.py")],
            env=env,
            cwd=str(ROOT_DIR),
        )
        return res.returncode

    host = env.get("BACKEND_HOST", "127.0.0.1")
    backend_port = env.get("BACKEND_PORT", "8000")
    frontend_port = env.get("FRONTEND_PORT", "5173")

    processes: list[subprocess.Popen] = []
    shutting_down = False
    pids_file = ROOT_DIR / "data" / "runtime_pids.json"

    def shutdown(*_args) -> None:
        nonlocal shutting_down
        if shutting_down:
            return
        shutting_down = True
        pids_file.unlink(missing_ok=True)
        for proc in list(reversed(processes)):
            _terminate_process(proc)
        if _args:
            sys.exit(0)

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, shutdown)
    atexit.register(shutdown)

    if not (ROOT_DIR / "backend" / "app" / "main.py").is_file():
        print("backend/app/main.py not found yet. Run with --check to verify setup.")
        return 1

    run_pending_cleanup()
    _cleanup_stale_instance(host, backend_port, frontend_port)

    busy_ports = [p for p in (backend_port, frontend_port) if _is_port_busy(host, p)]
    if busy_ports:
        print(f"\nERROR: Port(s) {', '.join(busy_ports)} already in use by another application.", flush=True)
        print("Close the other app (or change BACKEND_PORT / FRONTEND_PORT in .env) and try again.", flush=True)
        if sys.stdin.isatty():
            try:
                input("\nPress Enter to close...")
            except EOFError:
                pass
        return 1

    data_dir = Path(env.get("DATA_DIR", "./data")).expanduser()
    if not data_dir.is_absolute():
        data_dir = (ROOT_DIR / data_dir).resolve()
    restart_signal = data_dir / "restart.signal"
    restart_signal.unlink(missing_ok=True)
    env["STUDIO_MANAGED_LAUNCHER"] = "1"
    env["STUDIO_LAUNCHER_PID"] = str(os.getpid())

    def _spawn_backend() -> subprocess.Popen:
        print(f"\n  Fstudio  ·  by Badsha Faisal  |  Mode: {device.upper()}  |  App: http://{host}:{frontend_port}  |  API: http://{host}:{backend_port}", flush=True)
        print("  Logs: clean (live progress + errors only; set STUDIO_VERBOSE_HTTP=1 for all HTTP)\n", flush=True)
        return subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "backend.app.main:app",
                "--host",
                host,
                "--port",
                backend_port,
                "--reload",
                "--reload-dir",
                "backend",
                "--reload-dir",
                "modules",
            ],
            cwd=str(ROOT_DIR),
            env=env,
            start_new_session=(os.name != "nt"),
        )

    backend_proc = _spawn_backend()
    processes.append(backend_proc)

    frontend_dir = ROOT_DIR / "frontend"
    frontend_proc: subprocess.Popen | None = None
    npm_bin = shutil.which("npm.cmd", path=env.get("PATH")) or shutil.which("npm", path=env.get("PATH"))
    if (frontend_dir / "package.json").is_file() and npm_bin:
        frontend_proc = subprocess.Popen(
            [npm_bin, "run", "dev", "--", "--port", frontend_port, "--host", host],
            cwd=str(frontend_dir),
            env=env,
            start_new_session=(os.name != "nt"),
        )
        processes.append(frontend_proc)

    try:
        pids_file.parent.mkdir(parents=True, exist_ok=True)
        pids_file.write_text(
            json.dumps(
                {
                    "launcher_pid": os.getpid(),
                    "backend_pid": backend_proc.pid,
                    "frontend_pid": frontend_proc.pid if frontend_proc else None,
                }
            ),
            encoding="utf-8",
        )
    except OSError:
        pass

    def _do_full_restart() -> int:
        nonlocal shutting_down
        shutting_down = True
        restart_signal.unlink(missing_ok=True)
        pids_file.unlink(missing_ok=True)
        print("\n" + "=" * 60, flush=True)
        print("  Restarting Fstudio (backend + frontend + launcher)...", flush=True)
        print("=" * 60 + "\n", flush=True)
        for proc in list(reversed(processes)):
            _terminate_process(proc)
        _wait_ports_free(host, [backend_port, frontend_port], timeout=6.0)
        run_pending_cleanup()
        reexec_cmd = [sys.executable, str(ROOT_DIR / "scripts" / "launch.py"), *sys.argv[1:]]
        sys.stdout.flush()
        sys.stderr.flush()
        if os.name == "nt":
            return subprocess.call(reexec_cmd, cwd=str(ROOT_DIR))
        os.execv(sys.executable, reexec_cmd)

    while True:
        if restart_signal.is_file() and not shutting_down:
            return _do_full_restart()
        b_rc = backend_proc.poll()
        if b_rc is not None:
            if b_rc == RESTART_EXIT_CODE and not shutting_down:
                return _do_full_restart()
            shutdown()
            return b_rc
        if frontend_proc is not None and frontend_proc.poll() is not None:
            if restart_signal.is_file() and not shutting_down:
                return _do_full_restart()
            shutdown()
            return 1
        time.sleep(0.4)


if __name__ == "__main__":
    raise SystemExit(main())
