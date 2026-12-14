from backend.app.core.database import (
    delete_app_setting,
    get_active_projects_dir,
    get_app_setting,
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
