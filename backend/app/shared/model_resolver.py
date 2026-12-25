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

CHATTERBOX_TURBO_REQUIRED_FILES: tuple[str, ...] = (
    "ve.safetensors",
    "t3_turbo_v1.safetensors",
    "s3gen_meanflow.safetensors",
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


def is_valid_chatterbox_turbo_dir(path: Path) -> bool:
    if not path.is_dir():
        return False
    if not all((path / fname).is_file() for fname in CHATTERBOX_TURBO_REQUIRED_FILES):
        return False
    return any((path / tok).is_file() for tok in ("tokenizer.json", "vocab.json", "tokenizer_config.json"))


def get_chatterbox_turbo_target_dir() -> Path:
    return get_category_dir("voice") / "chatterbox-turbo"


def resolve_chatterbox_turbo_local_dir() -> Path | None:
    """Resolve Chatterbox Turbo 350M weights: models/voice/ first, then legacy cache/hf/hub/."""
    voice_dir = get_category_dir("voice")
    preferred = voice_dir / "chatterbox-turbo"
    if is_valid_chatterbox_turbo_dir(preferred):
        return preferred
    if voice_dir.is_dir():
        for entry in sorted(voice_dir.iterdir(), key=lambda p: p.name.lower()):
            if entry.is_dir() and not entry.name.startswith(".") and is_valid_chatterbox_turbo_dir(entry):
                return entry

    legacy_snaps = settings.resolved_cache_dir / "hf" / "hub" / "models--ResembleAI--chatterbox-turbo" / "snapshots"
    if legacy_snaps.is_dir():
        for snap in sorted(legacy_snaps.iterdir(), key=lambda p: p.name, reverse=True):
            if is_valid_chatterbox_turbo_dir(snap):
                return snap
    return None


def list_installed_chatterbox_models() -> list[dict[str, Any]]:
    """ComfyUI-style scanner returning ONLY currently installed Chatterbox models (Main, Turbo & custom)."""
    voice_dir = get_category_dir("voice")
    models_root_resolved = voice_dir.resolve()
    items: list[dict[str, Any]] = []
    seen_paths: set[Path] = set()

    def _add(mid: str, variant: str, label: str, folder: Path, is_custom: bool) -> None:
        rp = folder.resolve()
        if rp in seen_paths:
            return
        seen_paths.add(rp)
        in_models = rp == models_root_resolved or models_root_resolved in rp.parents
        items.append(
            {
                "id": mid,
                "variant": variant,
                "label": label,
                "folder_name": folder.name,
                "path": str(folder),
                "source": "models" if in_models else "legacy_cache",
                "is_custom": is_custom,
                "supports_expression_tags": variant == "turbo",
                "supports_cfg_exaggeration": variant == "main",
            }
        )

    def _legacy_snap(repo_folder: str, validator) -> Path | None:
        snaps = settings.resolved_cache_dir / "hf" / "hub" / repo_folder / "snapshots"
        if snaps.is_dir():
            for snap in sorted(snaps.iterdir(), key=lambda p: p.name, reverse=True):
                if validator(snap):
                    return snap
        return None

    main_pref = voice_dir / "chatterbox-main"
    main_dir = main_pref if is_valid_chatterbox_dir(main_pref) else _legacy_snap("models--ResembleAI--chatterbox", is_valid_chatterbox_dir)
    if main_dir is not None:
        _add("chatterbox-main", "main", "Chatterbox Main (500M)", main_dir, False)

    turbo_pref = voice_dir / "chatterbox-turbo"
    turbo_dir = turbo_pref if is_valid_chatterbox_turbo_dir(turbo_pref) else _legacy_snap("models--ResembleAI--chatterbox-turbo", is_valid_chatterbox_turbo_dir)
    if turbo_dir is not None:
        _add("chatterbox-turbo", "turbo", "Chatterbox Turbo (350M)", turbo_dir, False)

    if voice_dir.is_dir():
        for entry in sorted(voice_dir.iterdir(), key=lambda p: p.name.lower()):
            if not entry.is_dir() or entry.name.startswith(".") or entry.resolve() in seen_paths:
                continue
            if is_valid_chatterbox_turbo_dir(entry):
                _add(f"custom:{entry.name}", "turbo", f"{entry.name} (Custom Turbo)", entry, True)
            elif is_valid_chatterbox_dir(entry):
                _add(f"custom:{entry.name}", "main", f"{entry.name} (Custom Main)", entry, True)
    return items


def list_installed_custom_onnx_voice_models(known_folders: set[str]) -> list[dict[str, Any]]:
    """Discover manually dropped custom Kokoro or Piper ONNX models inside models/voice/."""
    voice_dir = get_category_dir("voice")
    if not voice_dir.is_dir():
        return []
    known_low = {k.lower() for k in known_folders} | {"chatterbox-main", "chatterbox-turbo"}
    items: list[dict[str, Any]] = []

    for entry in sorted(voice_dir.iterdir(), key=lambda p: p.name.lower()):
        if entry.name.startswith(".") or entry.name.endswith(".tmp"):
            continue
        if entry.is_dir():
            if entry.name.lower() in known_low:
                continue
            onnx_files = sorted(f for f in entry.iterdir() if f.is_file() and f.suffix.lower() == ".onnx")
            if not onnx_files:
                continue
            model_file = onnx_files[0]
            voices_bin = next(
                (f for f in sorted(entry.iterdir()) if f.is_file() and f.suffix.lower() == ".bin" and "voice" in f.name.lower()),
                None,
            )
            piper_cfg = entry / f"{model_file.name}.json"
            if voices_bin is not None:
                items.append(
                    {
                        "id": f"custom:{entry.name}",
                        "backend": "kokoro",
                        "label": f"{entry.name} (Custom Kokoro)",
                        "short_label": entry.name,
                        "model_file_path": str(model_file),
                        "voices_file_path": str(voices_bin),
                        "config_file_path": "",
                        "default_voice": "af_heart",
                        "ram_hint": "Custom RAM",
                        "is_custom": True,
                    }
                )
            elif piper_cfg.is_file():
                items.append(
                    {
                        "id": f"custom:{entry.name}",
                        "backend": "piper",
                        "label": f"{entry.name} (Custom Piper)",
                        "short_label": entry.name,
                        "model_file_path": str(model_file),
                        "voices_file_path": "",
                        "config_file_path": str(piper_cfg),
                        "default_voice": model_file.stem,
                        "ram_hint": "~0.3 GB RAM",
                        "is_custom": True,
                    }
                )
        elif entry.is_file() and entry.suffix.lower() == ".onnx":
            piper_cfg = voice_dir / f"{entry.name}.json"
            if piper_cfg.is_file():
                items.append(
                    {
                        "id": f"custom:{entry.stem}",
                        "backend": "piper",
                        "label": f"{entry.stem} (Custom Piper)",
                        "short_label": entry.stem,
                        "model_file_path": str(entry),
                        "voices_file_path": "",
                        "config_file_path": str(piper_cfg),
                        "default_voice": entry.stem,
                        "ram_hint": "~0.3 GB RAM",
                        "is_custom": True,
                    }
                )
    return items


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


def is_valid_voxcpm_dir(path: Path) -> bool:
    if not path.is_dir():
        return False
    if not ((path / "config.json").is_file() and (path / "audiovae.pth").is_file()):
        return False
    return (path / "model.safetensors").is_file() or any(path.glob("*.safetensors")) or (path / "pytorch_model.bin").is_file()


def get_voxcpm_target_dir(variant: str = "voxcpm2") -> Path:
    folder = "voxcpm1.5" if str(variant).strip().lower() in {"voxcpm1.5", "1.5", "v1.5"} else "voxcpm2"
    return get_category_dir("voice") / folder


def list_installed_voxcpm_models() -> list[dict[str, Any]]:
    """ComfyUI-style scanner returning ONLY currently installed VoxCPM2 / VoxCPM1.5 / custom models."""
    voice_dir = get_category_dir("voice")
    models_root_resolved = voice_dir.resolve()
    items: list[dict[str, Any]] = []
    seen_paths: set[Path] = set()

    def _add(mid: str, variant: str, label: str, folder: Path, is_custom: bool, sr: int) -> None:
        rp = folder.resolve()
        if rp in seen_paths:
            return
        seen_paths.add(rp)
        in_models = rp == models_root_resolved or models_root_resolved in rp.parents
        items.append(
            {
                "id": mid,
                "variant": variant,
                "label": label,
                "folder_name": folder.name,
                "path": str(folder),
                "source": "models" if in_models else "legacy_cache",
                "is_custom": is_custom,
                "sample_rate": sr,
                "supports_reference_clone": variant == "voxcpm2",
                "supports_voice_design": variant == "voxcpm2",
            }
        )

    def _legacy_snap(repo_folder: str) -> Path | None:
        snaps = settings.resolved_cache_dir / "hf" / "hub" / repo_folder / "snapshots"
        if snaps.is_dir():
            for snap in sorted(snaps.iterdir(), key=lambda p: p.name, reverse=True):
                if is_valid_voxcpm_dir(snap):
                    return snap
        return None

    v2_pref = voice_dir / "voxcpm2"
    v2_dir = v2_pref if is_valid_voxcpm_dir(v2_pref) else _legacy_snap("models--openbmb--VoxCPM2")
    if v2_dir is not None:
        _add("voxcpm2", "voxcpm2", "VoxCPM2 (2B · 48kHz · 30 Langs)", v2_dir, False, 48000)

    v15_pref = voice_dir / "voxcpm1.5"
    v15_dir = v15_pref if is_valid_voxcpm_dir(v15_pref) else _legacy_snap("models--openbmb--VoxCPM1.5")
    if v15_dir is not None:
        _add("voxcpm1.5", "voxcpm1.5", "VoxCPM 1.5 (800M · 44.1kHz · Fast)", v15_dir, False, 44100)

    if voice_dir.is_dir():
        for entry in sorted(voice_dir.iterdir(), key=lambda p: p.name.lower()):
            if not entry.is_dir() or entry.name.startswith(".") or entry.resolve() in seen_paths:
                continue
            if is_valid_voxcpm_dir(entry):
                is_v2 = (entry / "tokenization_voxcpm2.py").is_file() or "2" in entry.name
                _add(
                    f"custom:{entry.name}",
                    "voxcpm2" if is_v2 else "voxcpm1.5",
                    f"{entry.name} (Custom VoxCPM)",
                    entry,
                    True,
                    48000 if is_v2 else 44100,
                )
    return items
