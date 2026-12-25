import os
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve Fstudio root dynamically from env or relative to backend/app/core/config.py (parents[3])
ROOT_DIR = Path(os.environ.get("STUDIO_ROOT") or Path(__file__).resolve().parents[3]).resolve()


def resolve_path_value(raw_path: str) -> Path:
    """Resolve an absolute, ~-prefixed, or Fstudio-relative path cleanly on Linux & Windows."""
    candidate = Path(raw_path.strip()).expanduser()
    if candidate.is_absolute():
        return candidate.resolve()
    return (ROOT_DIR / candidate).resolve()


class Settings(BaseSettings):
    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    frontend_port: int = 5173
    compute_device: str = "auto"

    projects_dir: str = "../Fstudio_Projects"
    models_dir: str = "./models"
    modules_dir: str = "./modules"
    data_dir: str = "./data"
    cache_dir: str = "./cache"
    modules_catalog_url: str = ""
    core_version: str = "0.3.6"

    gemini_api_key: str = ""
    groq_api_key: str = ""
    openrouter_api_key: str = ""
    hf_token: str = ""
    download_proxy: str = ""

    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def resolved_projects_dir(self) -> Path:
        return resolve_path_value(self.projects_dir)

    @property
    def default_sibling_projects_dir(self) -> Path:
        return (ROOT_DIR.parent / "Fstudio_Projects").resolve()

    @property
    def default_inside_projects_dir(self) -> Path:
        return (ROOT_DIR / "projects").resolve()

    @property
    def resolved_data_dir(self) -> Path:
        return resolve_path_value(self.data_dir)

    @property
    def resolved_cache_dir(self) -> Path:
        return resolve_path_value(self.cache_dir)

    @property
    def resolved_models_dir(self) -> Path:
        return resolve_path_value(self.models_dir)

    @property
    def resolved_modules_dir(self) -> Path:
        return resolve_path_value(self.modules_dir)

    @property
    def resolved_catalog_dir(self) -> Path:
        return (ROOT_DIR / "catalog").resolve()

    @property
    def pending_cleanup_file(self) -> Path:
        return self.resolved_data_dir / "pending_cleanup.json"

    @property
    def restart_signal_file(self) -> Path:
        return self.resolved_data_dir / "restart.signal"

    @property
    def resolved_runtime_dir(self) -> Path:
        return (ROOT_DIR / "runtime").resolve()

    def resolve_venv_python(self, venv_name: str = "venv") -> Path:
        vdir = self.resolved_runtime_dir / venv_name
        return (vdir / "Scripts" / "python.exe") if os.name == "nt" else (vdir / "bin" / "python")

    @property
    def resolved_compute_device(self) -> str:
        mode = (self.compute_device or "auto").strip().lower()
        if mode in {"cuda", "cpu"}:
            return mode
        try:
            import ctranslate2

            return "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            return "cpu"

    @property
    def uv_bin(self) -> Path:
        name = "uv.exe" if os.name == "nt" else "uv"
        return self.resolved_runtime_dir / "bin" / name

    @property
    def venv_python_bin(self) -> Path:
        if os.name == "nt":
            return self.resolved_runtime_dir / "venv" / "Scripts" / "python.exe"
        return self.resolved_runtime_dir / "venv" / "bin" / "python"

    @property
    def venv_tts_dir(self) -> Path:
        return self.resolved_runtime_dir / "venv-tts"

    @property
    def venv_tts_python_bin(self) -> Path:
        if os.name == "nt":
            return self.venv_tts_dir / "Scripts" / "python.exe"
        return self.venv_tts_dir / "bin" / "python"

    @property
    def venv_voxcpm_dir(self) -> Path:
        return self.resolved_runtime_dir / "venv-voxcpm"

    @property
    def venv_voxcpm_python_bin(self) -> Path:
        if os.name == "nt":
            return self.venv_voxcpm_dir / "Scripts" / "python.exe"
        return self.venv_voxcpm_dir / "bin" / "python"

    @property
    def node_bin_dir(self) -> Path:
        if os.name == "nt":
            return self.resolved_runtime_dir / "node"
        return self.resolved_runtime_dir / "node" / "bin"

    @property
    def npm_bin(self) -> Path:
        name = "npm.cmd" if os.name == "nt" else "npm"
        return self.node_bin_dir / name

    @property
    def ffmpeg_bin(self) -> Path:
        name = "ffmpeg.exe" if os.name == "nt" else "ffmpeg"
        return self.resolved_runtime_dir / "ffmpeg" / name

    @property
    def ffprobe_bin(self) -> Path:
        name = "ffprobe.exe" if os.name == "nt" else "ffprobe"
        return self.resolved_runtime_dir / "ffmpeg" / name


settings = Settings()
