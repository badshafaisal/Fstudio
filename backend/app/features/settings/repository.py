from backend.app.core.database import (
    delete_app_setting,
    get_active_projects_dir,
    get_app_setting,
    get_default_downloads_dir,
    get_global_inbox_dir,
    set_app_setting,
)


def get_saved_projects_root() -> str:
    return get_app_setting("projects_root_dir", "").strip()


def save_projects_root(value: str) -> None:
    set_app_setting("projects_root_dir", value)


def clear_projects_root() -> None:
    delete_app_setting("projects_root_dir")


def resolve_active_projects_root():
    return get_active_projects_dir()


def get_saved_global_inbox() -> str:
    return get_app_setting("global_inbox_dir", "").strip()


def save_global_inbox(value: str) -> None:
    set_app_setting("global_inbox_dir", value)


def clear_global_inbox() -> None:
    delete_app_setting("global_inbox_dir")


def resolve_active_global_inbox():
    return get_global_inbox_dir()


def resolve_default_downloads():
    return get_default_downloads_dir()
