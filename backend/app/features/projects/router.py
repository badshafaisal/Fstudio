from fastapi import APIRouter, File, Form, Query, UploadFile
from fastapi.responses import FileResponse
from .schemas import (
    CreateItemRequest,
    CreateProjectRequest,
    LinkProjectRequest,
    MoveItemRequest,
    RenameItemRequest,
)
from .service import (
    create_file_service,
    create_folder_service,
    create_project_service,
    delete_item_service,
    get_templates_service,
    get_tree_service,
    link_project_service,
    move_item_service,
    rename_item_service,
    resolve_raw_file,
    unlink_project_service,
    upload_files_service,
)

router = APIRouter(prefix="/api/projects", tags=["projects"])


@router.get("/tree")
def get_projects_tree() -> dict:
    return get_tree_service()


@router.get("/templates")
def get_project_templates() -> dict:
    return get_templates_service()


@router.post("/create")
def create_project(payload: CreateProjectRequest) -> dict:
    return create_project_service(payload)


@router.post("/link")
def link_project(payload: LinkProjectRequest) -> dict:
    return link_project_service(payload)


@router.delete("/unlink")
def unlink_project(path: str = Query(...)) -> dict:
    return unlink_project_service(path)


@router.post("/folder")
def create_folder(payload: CreateItemRequest) -> dict:
    return create_folder_service(payload)


@router.post("/file")
def create_file(payload: CreateItemRequest) -> dict:
    return create_file_service(payload)


@router.post("/upload")
def upload_files(
    folder: str = Form(""),
    files: list[UploadFile] = File(...),
) -> dict:
    return upload_files_service(folder=folder, files=files)


@router.patch("/rename")
def rename_item(payload: RenameItemRequest) -> dict:
    return rename_item_service(payload)


@router.patch("/move")
def move_item(payload: MoveItemRequest) -> dict:
    return move_item_service(payload)


@router.delete("/item")
def delete_item(path: str = Query(...)) -> dict:
    return delete_item_service(path)


@router.get("/raw")
def read_raw_file(path: str = Query(...)):
    return FileResponse(resolve_raw_file(path))
