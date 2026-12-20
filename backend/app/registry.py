import importlib
import importlib.util
import json
from pathlib import Path
import re
import sys
import types
from typing import Any
from fastapi import FastAPI
from backend.app.core.config import settings
from backend.app.core.database import get_connection, get_db_path, run_module_migrations

# Always-present Fstudio Core vertical slices
CORE_FEATURES: list[str] = [
    "system",
    "settings",
    "projects",
    "files",
    "manager",
    "analytics",
]

# Legacy bundled optional slices (all 7 official tools now live in ./modules/)
LEGACY_BUNDLED_FEATURES: list[str] = []

FEATURE_REGISTRY: list[str] = [*CORE_FEATURES, *LEGACY_BUNDLED_FEATURES]

LOADED_FEATURES: list[str] = []
MOUNTED_MODULES: dict[str, dict[str, Any]] = {}
FAILED_MODULES: dict[str, str] = {}

_MODULE_ID_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
_NAMESPACE_ROOT = "fstudio_modules"


def _ensure_namespace_package(name: str, path: Path | None = None) -> types.ModuleType:
    existing = sys.modules.get(name)
    if existing is not None:
        if path is not None:
            pkg_paths = list(getattr(existing, "__path__", []))
            p_str = str(path)
            if p_str not in pkg_paths:
                existing.__path__ = [p_str, *pkg_paths]  # type: ignore[attr-defined]
        return existing

    pkg = types.ModuleType(name)
    pkg.__package__ = name
    pkg.__path__ = [str(path)] if path is not None else []  # type: ignore[attr-defined]
    if path is not None:
        pkg.__file__ = str(path / "__init__.py")
    sys.modules[name] = pkg
    return pkg


def _load_py_module(full_name: str, file_path: Path) -> types.ModuleType:
    spec = importlib.util.spec_from_file_location(full_name, str(file_path))
    if spec is None or spec.loader is None:
        raise ImportError(f"Could not create module spec for {file_path}")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[full_name] = mod
    spec.loader.exec_module(mod)
    return mod


def _purge_module_namespace(module_id: str) -> None:
    prefix = f"{_NAMESPACE_ROOT}.{module_id}"
    for name in list(sys.modules.keys()):
        if name == prefix or name.startswith(prefix + "."):
            sys.modules.pop(name, None)


def _get_disabled_module_ids() -> set[str]:
    if not get_db_path().is_file():
        return set()
    try:
        with get_connection() as conn:
            tbl = conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='installed_modules'"
            ).fetchone()
            if tbl is None:
                return set()
            rows = conn.execute("SELECT id FROM installed_modules WHERE enabled = 0").fetchall()
            return {str(r["id"]) for r in rows}
    except Exception:
        return set()


def discover_installed_module_dirs(modules_dir: Path | None = None) -> list[Path]:
    root = (modules_dir or settings.resolved_modules_dir)
    if not root.is_dir():
        return []
    found: list[Path] = []
    for entry in sorted(root.iterdir(), key=lambda p: p.name):
        if entry.is_dir() and not entry.name.startswith(("_", ".")) and (entry / "module.json").is_file():
            found.append(entry)
    return found


def load_module_manifest(mod_dir: Path) -> dict[str, Any]:
    manifest_path = mod_dir / "module.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Missing module.json in {mod_dir}")
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("module.json must contain a JSON object")
    mod_id = str(data.get("id") or "").strip()
    if not _MODULE_ID_RE.match(mod_id):
        raise ValueError(f"Invalid module id '{mod_id}'")
    if mod_dir.name != mod_id:
        raise ValueError(f"Module folder '{mod_dir.name}' must match manifest id '{mod_id}'")
    return data


def _mounted_prefixes() -> set[str]:
    return {
        str(info.get("api_prefix") or "").rstrip("/")
        for info in MOUNTED_MODULES.values()
        if info.get("api_prefix")
    }


def _sync_loaded_features_list() -> None:
    for mod_id in sorted(MOUNTED_MODULES.keys()):
        if mod_id not in LOADED_FEATURES:
            LOADED_FEATURES.append(mod_id)


def mount_module(app: FastAPI, mod_dir: Path, *, call_startup: bool = False) -> dict[str, Any]:
    """Dynamically load and mount a self-contained module from ./modules/<id>/ under fstudio_modules.<id>.*."""
    mod_dir = mod_dir.resolve()
    manifest = load_module_manifest(mod_dir)
    mod_id = str(manifest["id"])

    if mod_id in MOUNTED_MODULES:
        unmount_module(app, mod_id)

    backend_cfg = manifest.get("backend") if isinstance(manifest.get("backend"), dict) else {}
    entry_rel = str(backend_cfg.get("entry") or "").strip()
    hooks_rel = str(backend_cfg.get("hooks") or "").strip()
    api_prefix = str(backend_cfg.get("api_prefix") or "").strip()

    _purge_module_namespace(mod_id)
    importlib.invalidate_caches()

    _ensure_namespace_package(_NAMESPACE_ROOT, mod_dir.parent)
    _ensure_namespace_package(f"{_NAMESPACE_ROOT}.{mod_id}", mod_dir)

    backend_dir = mod_dir / "backend"
    if backend_dir.is_dir():
        _ensure_namespace_package(f"{_NAMESPACE_ROOT}.{mod_id}.backend", backend_dir)

    hooks_mod: types.ModuleType | None = None
    hooks_ran = False
    added_route_ids: set[int] = set()

    try:
        if hooks_rel:
            hooks_path = (mod_dir / hooks_rel).resolve()
            if mod_dir in hooks_path.parents and hooks_path.is_file():
                hooks_name = f"{_NAMESPACE_ROOT}.{mod_id}.{hooks_rel.removesuffix('.py').replace('/', '.')}"
                hooks_mod = _load_py_module(hooks_name, hooks_path)
                if call_startup:
                    _invoke_module_startup(mod_id, hooks_mod)
                    hooks_ran = True

        if entry_rel:
            entry_path = (mod_dir / entry_rel).resolve()
            if mod_dir not in entry_path.parents or not entry_path.is_file():
                raise FileNotFoundError(f"Backend entry not found: {entry_rel}")
            entry_name = f"{_NAMESPACE_ROOT}.{mod_id}.{entry_rel.removesuffix('.py').replace('/', '.')}"
            router_mod = _load_py_module(entry_name, entry_path)
            router = getattr(router_mod, "router", None)
            if router is None:
                raise AttributeError(f"{entry_rel} does not expose a FastAPI 'router'")
            before_ids = {id(r) for r in app.router.routes}
            app.include_router(router)
            added_route_ids = {id(r) for r in app.router.routes if id(r) not in before_ids}
            app.openapi_schema = None
            if not api_prefix:
                api_prefix = str(getattr(router, "prefix", "") or "")
    except Exception:
        if added_route_ids:
            app.router.routes[:] = [r for r in app.router.routes if id(r) not in added_route_ids]
            app.openapi_schema = None
        _purge_module_namespace(mod_id)
        raise

    record = {
        "id": mod_id,
        "dir": str(mod_dir),
        "manifest": manifest,
        "api_prefix": api_prefix,
        "route_ids": added_route_ids,
        "hooks_module": hooks_mod,
        "hooks_ran": hooks_ran,
    }
    MOUNTED_MODULES[mod_id] = record
    FAILED_MODULES.pop(mod_id, None)
    if mod_id not in LOADED_FEATURES:
        LOADED_FEATURES.append(mod_id)
    return record


def unmount_module(app: FastAPI, module_id: str) -> bool:
    """Remove a dynamically mounted module's FastAPI routes and clear its Python namespace."""
    record = MOUNTED_MODULES.pop(module_id, None)
    FAILED_MODULES.pop(module_id, None)
    if module_id in LOADED_FEATURES and module_id not in CORE_FEATURES:
        LOADED_FEATURES[:] = [f for f in LOADED_FEATURES if f != module_id]

    if record is None:
        _purge_module_namespace(module_id)
        return False

    hooks_mod = record.get("hooks_module")
    if hooks_mod is not None:
        on_shutdown = getattr(hooks_mod, "on_shutdown", None)
        if callable(on_shutdown):
            try:
                on_shutdown()
            except Exception:
                pass

    route_ids: set[int] = record.get("route_ids") or set()
    if route_ids:
        app.router.routes[:] = [r for r in app.router.routes if id(r) not in route_ids]
        app.openapi_schema = None

    _purge_module_namespace(module_id)
    importlib.invalidate_caches()
    return True


def _invoke_module_startup(mod_id: str, hooks_mod: types.ModuleType | None) -> None:
    if hooks_mod is None:
        return
    migrations = getattr(hooks_mod, "MIGRATIONS", None)
    if isinstance(migrations, (list, tuple)) and migrations:
        run_module_migrations(mod_id, list(migrations))
    on_startup = getattr(hooks_mod, "on_startup", None)
    if callable(on_startup):
        on_startup()


def run_module_startup_hooks() -> None:
    """Run pending module migrations & on_startup() hooks once DB & directories are initialized."""
    for mod_id, record in list(MOUNTED_MODULES.items()):
        if record.get("hooks_ran"):
            continue
        try:
            _invoke_module_startup(mod_id, record.get("hooks_module"))
        except Exception as exc:
            FAILED_MODULES[mod_id] = f"Startup hook failed: {exc}"
        record["hooks_ran"] = True


def register_features(
    app: FastAPI,
    enabled: list[str] | None = None,
    include_modules: bool = True,
) -> list[str]:
    """Mount Core slices, any remaining legacy bundled slices, and dynamic ./modules/* plugins."""
    LOADED_FEATURES.clear()
    MOUNTED_MODULES.clear()
    FAILED_MODULES.clear()

    features_dir = Path(__file__).parent / "features"
    targets = list(enabled) if enabled is not None else list(CORE_FEATURES)

    # 1. Mount Core slices first
    for feature_name in targets:
        router_file = features_dir / feature_name / "router.py"
        if not router_file.is_file():
            continue
        module = importlib.import_module(f"backend.app.features.{feature_name}.router")
        router = getattr(module, "router", None)
        if router is not None:
            app.include_router(router)
            LOADED_FEATURES.append(feature_name)

    if enabled is not None:
        return list(LOADED_FEATURES)

    # 2. Mount dynamic self-contained modules from ./modules/* (isolated try/except per module)
    if include_modules:
        disabled_ids = _get_disabled_module_ids()
        for mod_dir in discover_installed_module_dirs():
            if mod_dir.name in disabled_ids:
                continue
            try:
                mount_module(app, mod_dir, call_startup=False)
            except Exception as exc:
                FAILED_MODULES[mod_dir.name] = str(exc)

    # 3. Mount any remaining legacy bundled feature folders (not yet migrated to ./modules/)
    mounted_prefixes = _mounted_prefixes()
    legacy_candidates = list(LEGACY_BUNDLED_FEATURES)
    if features_dir.is_dir():
        for entry in sorted(features_dir.iterdir(), key=lambda p: p.name):
            if entry.is_dir() and not entry.name.startswith("_") and (entry / "router.py").is_file():
                if entry.name not in CORE_FEATURES and entry.name not in legacy_candidates:
                    legacy_candidates.append(entry.name)

    for feature_name in legacy_candidates:
        if feature_name in MOUNTED_MODULES:
            continue
        router_file = features_dir / feature_name / "router.py"
        if not router_file.is_file():
            continue
        try:
            module = importlib.import_module(f"backend.app.features.{feature_name}.router")
            router = getattr(module, "router", None)
            if router is None:
                continue
            prefix = str(getattr(router, "prefix", "") or "").rstrip("/")
            if prefix and prefix in mounted_prefixes:
                continue
            app.include_router(router)
            LOADED_FEATURES.append(feature_name)
        except Exception as exc:
            FAILED_MODULES[feature_name] = str(exc)

    _sync_loaded_features_list()
    return list(LOADED_FEATURES)
