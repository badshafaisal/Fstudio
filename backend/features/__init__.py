import importlib
from pathlib import Path
from fastapi import FastAPI

LOADED_FEATURES: list[str] = []


def register_features(app: FastAPI) -> list[str]:
    """Auto-discover and mount any feature module inside backend/features/ exposing a router."""
    LOADED_FEATURES.clear()
    features_dir = Path(__file__).parent

    for file_path in sorted(features_dir.glob("*.py")):
        if file_path.name.startswith("_"):
            continue
        module_name = f"backend.features.{file_path.stem}"
        module = importlib.import_module(module_name)
        router = getattr(module, "router", None)
        if router is not None:
            app.include_router(router)
            LOADED_FEATURES.append(file_path.stem)

    return LOADED_FEATURES
