from pathlib import Path
from urllib.parse import urlsplit, urlunsplit
from fastapi import HTTPException
from backend.app.core.database import get_active_projects_dir

ALLOWED_PROXY_SCHEMES = {"http", "https", "socks4", "socks4a", "socks5", "socks5h"}


def get_projects_root() -> Path:
    """Resolve and ensure the currently active projects root directory exists."""
    root = get_active_projects_dir().resolve()
    try:
        root.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot access projects directory '{root}': {exc}",
        ) from exc
    return root


def resolve_safe_path(rel_path: str, allow_root: bool = False) -> Path:
    """Resolve a relative path strictly inside the active projects root (blocks .. and root .)."""
    base = get_projects_root()
    cleaned = (rel_path or "").strip().strip("/\\")

    if not cleaned:
        if allow_root:
            return base
        raise HTTPException(status_code=400, detail="Path cannot be empty.")

    target = (base / cleaned).resolve()
    if target == base:
        if allow_root:
            return base
        raise HTTPException(status_code=400, detail="Operation on projects root is not allowed.")

    if base not in target.parents:
        raise HTTPException(status_code=400, detail="Access outside projects directory is blocked.")

    return target


def resolve_safe_dir(target_folder: str = "", create_subfolder: str = "") -> tuple[Path, Path]:
    """Resolve a destination folder (and optional nested subfolder) strictly inside projects root."""
    base = get_projects_root()
    cleaned_target = (target_folder or "").strip().strip("/\\")
    target = (base / cleaned_target).resolve() if cleaned_target else base
    if target != base and base not in target.parents:
        raise HTTPException(status_code=400, detail="Access outside projects directory is blocked.")

    cleaned_sub = (create_subfolder or "").strip().strip("/\\")
    if cleaned_sub:
        if any(part in {".", ".."} for part in Path(cleaned_sub.replace("\\", "/")).parts):
            raise HTTPException(status_code=400, detail="Invalid subfolder name.")
        target = (target / cleaned_sub).resolve()
        if target != base and base not in target.parents:
            raise HTTPException(status_code=400, detail="Subfolder escapes projects directory.")

    if target.is_file():
        raise HTTPException(status_code=400, detail="Target destination is a file, not a folder.")

    return base, target


def validate_proxy_url(raw_proxy: str) -> str:
    cleaned = (raw_proxy or "").strip()
    if not cleaned:
        return ""
    parsed = urlsplit(cleaned)
    if parsed.scheme.lower() not in ALLOWED_PROXY_SCHEMES or not parsed.hostname:
        raise HTTPException(
            status_code=400,
            detail="Invalid proxy URL. Use http://, https://, socks5://, or socks5h:// with host:port.",
        )
    return cleaned


def mask_proxy_url(proxy: str) -> str:
    if not proxy:
        return ""
    try:
        parsed = urlsplit(proxy)
        if parsed.username or parsed.password:
            host = parsed.hostname or ""
            port = f":{parsed.port}" if parsed.port else ""
            netloc = f"***:***@{host}{port}"
            return urlunsplit((parsed.scheme, netloc, parsed.path, parsed.query, parsed.fragment))
        return proxy
    except Exception:
        return "***"
