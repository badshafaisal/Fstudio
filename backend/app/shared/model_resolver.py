from pathlib import Path
from typing import Any
from backend.app.core.config import settings
from backend.app.core.database import get_active_models_dir

# ComfyUI-style portable category folders inside Fstudio/models/ (or user-selected external drive)
MODEL_CATEGORIES: list[dict[str, str]] = [
    {"id": "whisper", "label": "Whisper (STT)", "description": "faster-whisper speech-to-text models for Subtitle Studio"},
    {"id": "voice", "label": "Voice (TTS)", "description": "Chatterbox & local TTS / voice cloning models"},
    {"id": "checkpoints", "label": "Checkpoints", "description": "Base image generation models (SDXL, Flux, SD 1.5)"},
    {"id": "loras", "label": "LoRAs", "description": "LoRA style & character adapter weights"},
    {"id": "vae", "label": "VAE", "description": "Variational autoencoder weights for image generation"},
    {"id": "controlnet", "label": "ControlNet", "description": "ControlNet guidance models"},
    {"id": "upscale_models", "label": "Upscalers", "description": "Real-ESRGAN / SwinIR image & video upscalers"},
    {"id": "clip", "label": "CLIP / Encoders", "description": "CLIP & T5 text encoder weights"},
    {"id": "embeddings", "label": "Embeddings", "description": "Textual inversion embeddings"},
    {"id": "llm", "label": "Local LLMs", "description": "Quantized GGUF local language models"},
    {"id": "custom", "label": "Custom", "description": "Any other manually dropped AI models"},
]

MODEL_CATEGORY_IDS: set[str] = {c["id"] for c in MODEL_CATEGORIES}

CHATTERBOX_REQUIRED_FILES: tuple[str, ...] = (
    "ve.safetensors",
    "t3_cfg.safetensors",
    "s3gen.safetensors",
    "tokenizer.json",
    "conds.pt",
)

WHISPER_KNOWN_REPOS: dict[str, str] = {
    "tiny": "Systran/faster-whisper-tiny",
    "base": "Systran/faster-whisper-base",
    "small": "Systran/faster-whisper-small",
    "medium": "Systran/faster-whisper-medium",
    "large-v3-turbo": "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
}


def ensure_model_category_dirs(root: Path | None = None) -> Path:
    base = (root or get_active_models_dir()).resolve()
    base.mkdir(parents=True, exist_ok=True)
    for cat in MODEL_CATEGORIES:
        (base / cat["id"]).mkdir(parents=True, exist_ok=True)
    return base


def get_category_dir(category: str) -> Path:
    cat = (category or "custom").strip().lower()
    if cat not in MODEL_CATEGORY_IDS:
        cat = "custom"
    base = ensure_model_category_dirs()
    return base / cat


def is_valid_whisper_dir(path: Path) -> bool:
    if not path.is_dir():
        return False
    return (path / "model.bin").is_file() and (path / "config.json").is_file()


def _find_whisper_dir_inside(parent: Path) -> Path | None:
    if is_valid_whisper_dir(parent):
        return parent
    if not parent.is_dir():
        return None
    for candidate in parent.rglob("model.bin"):
        if candidate.is_file() and (candidate.parent / "config.json").is_file():
            return candidate.parent
    return None


def resolve_whisper_model_source(model_id: str) -> tuple[str, bool]:
    """
    Resolve a Whisper model ID (e.g. 'small' or a custom folder name dropped into models/whisper/).
    Returns (local_dir_path_or_model_id, is_local_dir).
    Order: models/whisper/<id>/ -> models/whisper/faster-whisper-<id>/ -> legacy cache/hf/whisper/.
    """
    clean = (model_id or "small").strip()
    if not clean or "/" in clean or "\\" in clean or ".." in clean:
        clean = "small"

    whisper_dir = get_category_dir("whisper")
    for folder_name in (clean, f"faster-whisper-{clean}"):
        found = _find_whisper_dir_inside(whisper_dir / folder_name)
        if found is not None:
            return str(found), True

    # Case-insensitive folder scan inside models/whisper/ (for manually dropped folders)
    low = clean.lower()
    if whisper_dir.is_dir():
        for entry in sorted(whisper_dir.iterdir(), key=lambda p: p.name.lower()):
            if not entry.is_dir():
                continue
            ename = entry.name.lower()
            if ename == low or ename == f"faster-whisper-{low}":
                found = _find_whisper_dir_inside(entry)
                if found is not None:
                    return str(found), True

    # Fallback: legacy cache/hf/whisper/
    legacy_root = settings.resolved_cache_dir / "hf" / "whisper"
    if legacy_root.is_dir():
        for entry in sorted(legacy_root.iterdir(), key=lambda p: p.name.lower()):
            if low in entry.name.lower():
                found = _find_whisper_dir_inside(entry)
                if found is not None:
                    return str(found), True

    return clean, False


def get_whisper_target_dir(model_id: str) -> Path:
    return get_category_dir("whisper") / model_id.strip()


def list_installed_whisper_ids() -> list[str]:
    found: list[str] = []
    for mid in WHISPER_KNOWN_REPOS:
        _, is_local = resolve_whisper_model_source(mid)
        if is_local and mid not in found:
            found.append(mid)
    whisper_dir = get_category_dir("whisper")
    if whisper_dir.is_dir():
        for entry in sorted(whisper_dir.iterdir(), key=lambda p: p.name.lower()):
            if not entry.is_dir() or entry.name.startswith("."):
                continue
            if _find_whisper_dir_inside(entry) is None:
                continue
            norm = entry.name.removeprefix("faster-whisper-")
            if norm not in found:
                found.append(norm if norm in WHISPER_KNOWN_REPOS else entry.name)
    return found


def list_custom_whisper_models() -> list[dict[str, Any]]:
    """Return manually dropped custom Whisper model folders inside models/whisper/."""
    whisper_dir = get_category_dir("whisper")
    customs: list[dict[str, Any]] = []
    known_names = set(WHISPER_KNOWN_REPOS.keys()) | {f"faster-whisper-{k}" for k in WHISPER_KNOWN_REPOS}
    if not whisper_dir.is_dir():
        return customs
    for entry in sorted(whisper_dir.iterdir(), key=lambda p: p.name.lower()):
        if not entry.is_dir() or entry.name.startswith("."):
            continue
        if entry.name.lower() in {n.lower() for n in known_names}:
            continue
        if _find_whisper_dir_inside(entry) is not None:
            customs.append({"id": entry.name, "label": f"{entry.name} (Custom)", "vram_hint": "Local"})
    return customs


def is_valid_chatterbox_dir(path: Path) -> bool:
    if not path.is_dir():
        return False
    return all((path / fname).is_file() for fname in CHATTERBOX_REQUIRED_FILES)


def get_chatterbox_target_dir() -> Path:
    return get_category_dir("voice") / "chatterbox-main"


def resolve_chatterbox_local_dir() -> Path | None:
    """Resolve Chatterbox Main 500M weights: models/voice/ first, then legacy cache/hf/hub/."""
    voice_dir = get_category_dir("voice")
    preferred = voice_dir / "chatterbox-main"
    if is_valid_chatterbox_dir(preferred):
        return preferred
    if voice_dir.is_dir():
        for entry in sorted(voice_dir.iterdir(), key=lambda p: p.name.lower()):
            if entry.is_dir() and is_valid_chatterbox_dir(entry):
                return entry

    legacy_snaps = settings.resolved_cache_dir / "hf" / "hub" / "models--ResembleAI--chatterbox" / "snapshots"
    if legacy_snaps.is_dir():
        for snap in sorted(legacy_snaps.iterdir(), key=lambda p: p.name, reverse=True):
            if is_valid_chatterbox_dir(snap):
                return snap
    return None


def resolve_voice_model_dir(folder_name: str, required_files: tuple[str, ...] | list[str]) -> Path | None:
    """Resolve a portable voice model folder inside models/voice/<folder_name>/ containing required_files."""
    voice_dir = get_category_dir("voice")
    clean = (folder_name or "").strip()
    if clean and "/" not in clean and "\\" not in clean and ".." not in clean:
        preferred = voice_dir / clean
        if preferred.is_dir() and all((preferred / f).is_file() for f in required_files):
            return preferred
    if voice_dir.is_dir():
        for entry in sorted(voice_dir.iterdir(), key=lambda p: p.name.lower()):
            if entry.is_dir() and not entry.name.startswith("."):
                if all((entry / f).is_file() for f in required_files):
                    return entry
    return None
