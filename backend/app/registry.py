import importlib
from pathlib import Path
from fastapi import FastAPI

# Central feature plugin list (add/remove in 1 line; deleted folders are safely skipped)
FEATURE_REGISTRY: list[str] = [
    "system",
    "settings",
    "projects",
    "files",
    "scripts",
    "inbox",
    "downloader",
    "tools",
    "voice",
    "subtitles",
    "ai_chat",
]

LOADED_FEATURES: list[str] = []


def register_features(app: FastAPI, enabled: list[str] | None = None) -> list[str]:
    """Mount isolated vertical feature slices cleanly; missing feature folders never crash startup."""
    LOADED_FEATURES.clear()
    features_dir = Path(__file__).parent / "features"
    targets = enabled if enabled is not None else FEATURE_REGISTRY

    # Also auto-include any newly dropped vertical-slice folder exposing router.py
    discovered = list(targets)
    if enabled is None and features_dir.is_dir():
        for entry in sorted(features_dir.iterdir(), key=lambda p: p.name):
            if entry.is_dir() and not entry.name.startswith("_") and (entry / "router.py").is_file():
                if entry.name not in discovered:
                    discovered.append(entry.name)

    for feature_name in discovered:
        router_file = features_dir / feature_name / "router.py"
        if not router_file.is_file():
            continue
        module = importlib.import_module(f"backend.app.features.{feature_name}.router")
        router = getattr(module, "router", None)
        if router is not None:
            app.include_router(router)
            LOADED_FEATURES.append(feature_name)

    return list(LOADED_FEATURES)
