from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
from typing import Any
import urllib.request
from backend.app.core.config import ROOT_DIR, settings
from backend.app.core.database import get_app_setting, get_connection, set_app_setting
from backend.app.registry import (
    FAILED_MODULES,
    MOUNTED_MODULES,
    discover_installed_module_dirs,
    load_module_manifest,
)
from backend.app.shared.gpu_detect import has_physical_nvidia_gpu, probe_nvidia_gpu
from .model_scanner import path_size_bytes

DEFAULT_REMOTE_CATALOG_URL = (
    "https://github.com/badshafaisal/Fstudio-modules/releases/download/modules-latest/modules_catalog.json"
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _cached_catalog_path() -> Path:
    return settings.resolved_cache_dir / "modules_catalog.json"


def parse_version(raw: str) -> tuple[int, ...]:
    parts: list[int] = []
    for tok in str(raw or "0").strip().lstrip("v").split("."):
        digits = "".join(ch for ch in tok if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    return tuple(parts or [0])


def load_catalog_entries() -> list[dict[str, Any]]:
    """Load merged catalog (bundled + cached remote); stale cache never downgrades a newer bundled entry."""
    merged: dict[str, dict[str, Any]] = {}
    local_file = settings.resolved_catalog_dir / "modules_catalog.json"
    cache_file = _cached_catalog_path()
    for is_cache, path in ((False, local_file), (True, cache_file)):
        if not path.is_file():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            for item in data.get("modules") or []:
                if not isinstance(item, dict) or not item.get("id"):
                    continue
                mid = str(item["id"])
                prev = merged.get(mid)
                if is_cache and prev is not None:
                    if parse_version(str(item.get("version", "0"))) < parse_version(str(prev.get("version", "0"))):
                        continue
                merged[mid] = item
        except Exception:
            continue
    return list(merged.values())


def refresh_remote_catalog() -> dict[str, Any]:
    """Fetch the latest official modules catalog JSON and cache it locally."""
    url = (
        get_app_setting("modules_catalog_url", "").strip()
        or settings.modules_catalog_url.strip()
        or DEFAULT_REMOTE_CATALOG_URL
    )
    proxy = get_app_setting("download_proxy", "").strip() or settings.download_proxy.strip()
    handlers: list[Any] = []
    if proxy:
        handlers.append(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
    opener = urllib.request.build_opener(*handlers)
    req = urllib.request.Request(url, headers={"User-Agent": f"Fstudio/{settings.core_version}"})
    with opener.open(req, timeout=15) as resp:
        raw = resp.read().decode("utf-8")
    data = json.loads(raw)
    if not isinstance(data, dict) or not isinstance(data.get("modules"), list):
        raise ValueError("Remote catalog JSON is missing a 'modules' list.")
    cache_path = _cached_catalog_path()
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(data, indent=2), encoding="utf-8")
    synced_at = _now_iso()
    try:
        set_app_setting("last_catalog_sync", synced_at)
    except Exception:
        pass
    return {"refreshed": True, "url": url, "count": len(data["modules"]), "synced_at": synced_at}


def get_installed_db_map() -> dict[str, dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM installed_modules").fetchall()
        out: dict[str, dict[str, Any]] = {}
        for r in rows:
            try:
                pkgs = json.loads(r["python_packages_json"] or "[]")
            except Exception:
                pkgs = []
            out[str(r["id"])] = {
                "id": str(r["id"]),
                "name": str(r["name"]),
                "version": str(r["version"]),
                "enabled": bool(r["enabled"]),
                "source": str(r["source"]),
                "python_env": str(r["python_env"]),
                "python_packages": pkgs if isinstance(pkgs, list) else [],
                "installed_at": str(r["installed_at"]),
                "updated_at": str(r["updated_at"]),
            }
        return out


def upsert_installed_module(
    mod_id: str,
    name: str,
    version: str,
    source: str,
    python_env: str,
    python_packages: list[str],
    enabled: bool = True,
) -> None:
    now = _now_iso()
    with get_connection() as conn:
        existing = conn.execute("SELECT installed_at FROM installed_modules WHERE id = ?", (mod_id,)).fetchone()
        installed_at = str(existing["installed_at"]) if existing and existing["installed_at"] else now
        conn.execute(
            """
            INSERT OR REPLACE INTO installed_modules
            (id, name, version, enabled, source, python_env, python_packages_json, installed_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (mod_id, name, version, 1 if enabled else 0, source, python_env, json.dumps(python_packages), installed_at, now),
        )


def delete_installed_module_row(mod_id: str) -> None:
    with get_connection() as conn:
        conn.execute("DELETE FROM installed_modules WHERE id = ?", (mod_id,))


def set_module_enabled_row(mod_id: str, enabled: bool) -> None:
    with get_connection() as conn:
        conn.execute(
            "UPDATE installed_modules SET enabled = ?, updated_at = ? WHERE id = ?",
            (1 if enabled else 0, _now_iso(), mod_id),
        )


def has_pending_cleanup() -> bool:
    p = settings.pending_cleanup_file
    if not p.is_file():
        return False
    try:
        items = json.loads(p.read_text(encoding="utf-8"))
        return isinstance(items, list) and len(items) > 0
    except Exception:
        return False


def list_modules_overview() -> dict[str, Any]:
    """Return unified view of catalog + installed ./modules/* + runtime state."""
    catalog_map = {str(m["id"]): m for m in load_catalog_entries()}
    db_map = get_installed_db_map()

    disk_map: dict[str, tuple[Path, dict[str, Any] | None, str]] = {}
    for mod_dir in discover_installed_module_dirs():
        try:
            manifest = load_module_manifest(mod_dir)
            disk_map[str(manifest["id"])] = (mod_dir, manifest, "")
        except Exception as exc:
            disk_map[mod_dir.name] = (mod_dir, None, str(exc))

    all_ids = sorted(set(catalog_map.keys()) | set(disk_map.keys()))
    gpu_info = probe_nvidia_gpu()
    physical_gpu = has_physical_nvidia_gpu() if not gpu_info.get("eligible") else True
    gpu_block_msg = (
        "Launched in CPU mode — restart with run_gpu to install, or use Voice Studio Lite (CPU)."
        if (not gpu_info.get("eligible") and gpu_info.get("reason") == "cpu_mode" and physical_gpu)
        else "No NVIDIA GPU detected — install Voice Studio Lite (CPU) instead."
    )
    disk = shutil.disk_usage(str(ROOT_DIR))
    legacy_dir = ROOT_DIR / "backend" / "app" / "features"

    items: list[dict[str, Any]] = []
    for mod_id in all_ids:
        cat = catalog_map.get(mod_id) or {}
        disk_entry = disk_map.get(mod_id)
        db_row = db_map.get(mod_id)

        installed = disk_entry is not None
        mod_dir = disk_entry[0] if disk_entry else None
        disk_manifest = disk_entry[1] if disk_entry else None
        manifest_err = disk_entry[2] if disk_entry else ""

        base = {**cat, **(disk_manifest or {})}
        installed_version = str(disk_manifest.get("version", "1.0.0")) if disk_manifest else ""
        catalog_version = str(cat.get("version", installed_version or "1.0.0"))
        update_available = bool(
            installed and cat and parse_version(catalog_version) > parse_version(installed_version)
        )
        req_core = str((cat if (not installed or update_available) else base).get("min_core_version") or "0.0.0")
        core_incompatible = parse_version(req_core) > parse_version(settings.core_version)
        incompatible_reason = (
            f"Requires Fstudio Core v{req_core}+ (installed v{settings.core_version}). Update Core first."
            if core_incompatible
            else ""
        )

        # Auto-record manually dropped modules so uninstall/toggle works seamlessly
        if installed and disk_manifest and db_row is None:
            deps = disk_manifest.get("dependencies") or {}
            upsert_installed_module(
                mod_id=mod_id,
                name=str(disk_manifest.get("name") or mod_id),
                version=installed_version,
                source="local",
                python_env=str(deps.get("python_env") or "core"),
                python_packages=list(deps.get("python_packages") or []),
                enabled=True,
            )
            db_row = get_installed_db_map().get(mod_id)

        fe_cfg = base.get("frontend") if isinstance(base.get("frontend"), dict) else {}
        prod_rel = str(fe_cfg.get("prod_entry") or "frontend/dist/index.mjs")
        has_prod_bundle = bool(mod_dir and (mod_dir / prod_rel).is_file())
        has_frontend = bool(mod_dir and ((mod_dir / "frontend" / "index.jsx").is_file() or (mod_dir / "frontend" / "index.js").is_file() or has_prod_bundle))

        legacy_name = str(cat.get("legacy_feature") or "")
        is_legacy_bundled = bool(legacy_name and (legacy_dir / legacy_name / "router.py").is_file())

        err = manifest_err or FAILED_MODULES.get(mod_id, "")
        enabled = bool(db_row["enabled"]) if db_row is not None else installed
        mounted = mod_id in MOUNTED_MODULES
        if installed and enabled and not mounted and not err:
            if (base.get("backend") or {}).get("entry"):
                err = "Backend route is not mounted. Try Disable then Enable, or reinstall."

        items.append(
            {
                **base,
                "id": mod_id,
                "installed": installed,
                "enabled": enabled,
                "mounted": mounted,
                "has_frontend": has_frontend,
                "has_prod_bundle": has_prod_bundle,
                "is_legacy_bundled": is_legacy_bundled,
                "installed_version": installed_version,
                "catalog_version": catalog_version,
                "update_available": update_available,
                "update_changelog": str(cat.get("changelog") or ""),
                "core_incompatible": core_incompatible,
                "incompatible_reason": incompatible_reason,
                "in_catalog": bool(cat),
                "source": db_row["source"] if db_row else ("catalog" if cat else "local"),
                "disk_bytes": path_size_bytes(mod_dir) if mod_dir else 0,
                "error": err,
                "gpu_blocked": bool(base.get("requires_gpu")) and not bool(gpu_info.get("eligible")),
                "gpu_block_reason": (
                    gpu_block_msg if (bool(base.get("requires_gpu")) and not bool(gpu_info.get("eligible"))) else ""
                ),
            }
        )

    items.sort(key=lambda m: (int(m.get("order", 100)), str(m.get("name", m["id"])).lower()))
    update_count = sum(1 for m in items if m.get("update_available"))
    dev_git_mode = (settings.resolved_modules_dir / ".git").exists()
    return {
        "core_version": settings.core_version,
        "modules_dir": str(settings.resolved_modules_dir),
        "dev_git_mode": dev_git_mode,
        "update_count": update_count,
        "last_catalog_sync": get_app_setting("last_catalog_sync", ""),
        "disk_free_bytes": int(disk.free),
        "disk_total_bytes": int(disk.total),
        "gpu": gpu_info,
        "restart_required": has_pending_cleanup(),
        "modules": items,
    }
