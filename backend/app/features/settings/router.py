from fastapi import APIRouter, Query
from .schemas import CreateDirectoryRequest, UpdatePreferencesRequest
from .service import (
    browse_directories_service,
    create_directory_service,
    get_preferences_payload,
    update_preferences_service,
)

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("/preferences")
def get_preferences() -> dict:
    return get_preferences_payload()


@router.put("/preferences")
def update_preferences(payload: UpdatePreferencesRequest) -> dict:
    return update_preferences_service(payload)


@router.get("/browse-dirs")
def browse_directories(
    path: str = Query(""),
    show_hidden: bool = Query(False),
) -> dict:
    return browse_directories_service(path=path, show_hidden=show_hidden)


@router.post("/create-dir")
def create_directory(payload: CreateDirectoryRequest) -> dict:
    return create_directory_service(payload)
