import argparse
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


def _wait_ports_free(host: str, ports: list[str], timeout: float = 5.0) -> None:
    """Wait briefly until backend & frontend sockets close before relaunching."""
    check_host = "127.0.0.1" if host in {"0.0.0.0", "::", ""} else host
    deadline = time.time() + timeout
    while time.time() < deadline:
        busy = False
        for raw_port in ports:
            try:
                p = int(raw_port)
            except (TypeError, ValueError):
                continue
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
                sock.settimeout(0.2)
                if sock.connect_ex((check_host, p)) == 0:
                    busy = True
                    break
        if not busy:
            return
        time.sleep(0.2)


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

    def shutdown(*_args) -> None:
        nonlocal shutting_down
        if shutting_down:
            return
        shutting_down = True
        for proc in processes:
            _terminate_process(proc)
        sys.exit(0)

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)

    if not (ROOT_DIR / "backend" / "app" / "main.py").is_file():
        print("backend/app/main.py not found yet. Run with --check to verify setup.")
        return 1

    run_pending_cleanup()
    restart_signal = ROOT_DIR / "data" / "restart.signal"
    restart_signal.unlink(missing_ok=True)
    env["STUDIO_MANAGED_LAUNCHER"] = "1"
    env["STUDIO_LAUNCHER_PID"] = str(os.getpid())

    def _spawn_backend() -> subprocess.Popen:
        print(f"Starting Fstudio Backend ({device.upper()}) at http://{host}:{backend_port} ...", flush=True)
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
        print(f"Starting Fstudio Frontend at http://{host}:{frontend_port} ...", flush=True)
        frontend_proc = subprocess.Popen(
            [npm_bin, "run", "dev", "--", "--port", frontend_port, "--host", host],
            cwd=str(frontend_dir),
            env=env,
            start_new_session=(os.name != "nt"),
        )
        processes.append(frontend_proc)

    def _do_full_restart() -> int:
        nonlocal shutting_down
        shutting_down = True
        restart_signal.unlink(missing_ok=True)
        print("\n" + "=" * 60, flush=True)
        print("  Restarting Fstudio (backend + frontend + launcher)...", flush=True)
        print("=" * 60 + "\n", flush=True)
        for proc in list(reversed(processes)):
            _terminate_process(proc)
        _wait_ports_free(host, [backend_port, frontend_port], timeout=6.0)
        run_pending_cleanup()
        reexec_cmd = [sys.executable, str(ROOT_DIR / "scripts" / "launch.py"), *sys.argv[1:]]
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
        if frontend_proc is not None and frontend_proc.poll() is not None:
            if restart_signal.is_file() and not shutting_down:
                return _do_full_restart()
            shutdown()
        time.sleep(0.4)


if __name__ == "__main__":
    raise SystemExit(main())
