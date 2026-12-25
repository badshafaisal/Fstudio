import os
from pathlib import Path
import time
from urllib.parse import urlsplit, urlunsplit
import uuid
from fastapi import HTTPException
from backend.app.core.database import get_active_projects_dir
from backend.app.core.project_mounts import classify_storage_type, list_project_mounts

ALLOWED_PROXY_SCHEMES = {"http", "https", "socks4", "socks4a", "socks5", "socks5h"}


def get_projects_root() -> Path:
    """Resolve and ensure the currently active default projects root directory exists."""
    root = get_active_projects_dir().resolve()
    try:
        root.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot access projects directory '{root}': {exc}",
        ) from exc
    return root


def _split_clean_parts(rel_path: str) -> tuple[str, ...]:
    cleaned = (rel_path or "").strip().replace("\\", "/").strip("/")
    if not cleaned:
        return ()
    parts = Path(cleaned).parts
    if any(p in {".", ".."} for p in parts):
        raise HTTPException(status_code=400, detail="Invalid relative path traversal blocked.")
    return parts


def _lookup_external_mount(project_key: str) -> Path | None:
    mounts = list_project_mounts()
    rec = mounts.get(project_key)
    if not rec:
        return None
    mount_path = Path(rec["abs_path"])
    try:
        if not mount_path.is_dir():
            raise HTTPException(
                status_code=503,
                detail=f"Project '{project_key}' is currently offline/unmounted ({mount_path}). Mount your drive/rclone and refresh.",
            )
        return mount_path.resolve()
    except HTTPException:
        raise
    except OSError as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Cannot access external project '{project_key}' at '{mount_path}': {exc}",
        ) from exc


def to_project_rel(target: Path) -> str:
    """Convert any absolute workspace path (default root OR external/rclone project) to logical POSIX path."""
    resolved = target.resolve()
    # 1. Check registered external / rclone project mounts first
    for key, rec in list_project_mounts().items():
        try:
            mp = Path(rec["abs_path"]).resolve()
        except OSError:
            continue
        if resolved == mp:
            return key
        if mp in resolved.parents:
            sub = resolved.relative_to(mp).as_posix()
            return f"{key}/{sub}"

    # 2. Check active default projects root
    base = get_projects_root()
    if resolved == base:
        return ""
    if base in resolved.parents:
        return resolved.relative_to(base).as_posix()

    raise HTTPException(status_code=400, detail="Path is outside registered Fstudio project directories.")


def resolve_safe_path(rel_path: str, allow_root: bool = False) -> Path:
    """Resolve a logical path strictly inside default projects root OR a registered external project mount."""
    parts = _split_clean_parts(rel_path)
    if not parts:
        if allow_root:
            return get_projects_root()
        raise HTTPException(status_code=400, detail="Path cannot be empty.")

    # Check if top-level project lives in a custom / rclone mount
    ext_root = _lookup_external_mount(parts[0])
    if ext_root is not None:
        if len(parts) == 1:
            return ext_root
        target = (ext_root / Path(*parts[1:])).resolve()
        if target != ext_root and ext_root not in target.parents:
            raise HTTPException(status_code=400, detail="Access outside mounted project directory is blocked.")
        return target

    base = get_projects_root()
    target = (base / Path(*parts)).resolve()
    if target == base:
        if allow_root:
            return base
        raise HTTPException(status_code=400, detail="Operation on projects root is not allowed.")

    if base not in target.parents:
        raise HTTPException(status_code=400, detail="Access outside projects directory is blocked.")

    return target


def resolve_safe_dir(target_folder: str = "", create_subfolder: str = "") -> tuple[Path, Path]:
    """Resolve a destination folder strictly inside default root OR external project mount.

    Returns (effective_base, target_dir) where effective_base is the mount's parent for external
    projects (so target_dir.relative_to(effective_base) yields '<project_key>/...' seamlessly!).
    """
    parts = _split_clean_parts(target_folder)
    ext_root = _lookup_external_mount(parts[0]) if parts else None

    if ext_root is not None:
        base_root = ext_root
        effective_base = ext_root.parent
        target = ext_root if len(parts) == 1 else (ext_root / Path(*parts[1:])).resolve()
        if target != base_root and base_root not in target.parents:
            raise HTTPException(status_code=400, detail="Access outside mounted project directory is blocked.")
    else:
        base_root = get_projects_root()
        effective_base = base_root
        target = (base_root / Path(*parts)).resolve() if parts else base_root
        if target != base_root and base_root not in target.parents:
            raise HTTPException(status_code=400, detail="Access outside projects directory is blocked.")

    sub_parts = _split_clean_parts(create_subfolder)
    if sub_parts:
        target = (target / Path(*sub_parts)).resolve()
        if target != base_root and base_root not in target.parents:
            raise HTTPException(status_code=400, detail="Subfolder escapes project directory.")

    if target.is_file():
        raise HTTPException(status_code=400, detail="Target destination is a file, not a folder.")

    return effective_base, target


def safe_write_bytes(target: Path, data: bytes) -> None:
    """Write bytes safely on BOTH local SSDs (atomic tmp+replace) and rclone/FUSE mounts (direct write).

    On remote FUSE mounts like `rclone mount --vfs-cache-mode writes`, creating hidden `.tmp`
    dotfiles and immediately calling `os.replace()` triggers extra Drive API calls and can fail
    with EIO/EXDEV/EBUSY. Writing directly to `target` in one sequential write is native to VFS.
    """
    target.parent.mkdir(parents=True, exist_ok=True)
    is_remote = classify_storage_type(target.parent) != "local"
    if not is_remote:
        tmp = target.with_name(f".{target.name}.{uuid.uuid4().hex[:6]}.tmp")
        try:
            tmp.write_bytes(data)
            os.replace(tmp, target)
            return
        except OSError:
            if tmp.exists():
                try:
                    tmp.unlink()
                except OSError:
                    pass
            # Fallback to direct write below if filesystem rejects atomic rename
        finally:
            if tmp.exists():
                try:
                    tmp.unlink()
                except OSError:
                    pass

    last_exc: OSError | None = None
    for attempt in range(2):
        try:
            with target.open("wb") as fh:
                fh.write(data)
            return
        except OSError as exc:
            last_exc = exc
            if attempt == 0:
                time.sleep(0.2)
    assert last_exc is not None
    raise last_exc


def safe_write_text(target: Path, text: str, encoding: str = "utf-8") -> None:
    safe_write_bytes(target, (text or "").encode(encoding))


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
