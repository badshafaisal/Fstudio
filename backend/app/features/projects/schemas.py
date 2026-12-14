from pydantic import BaseModel


class CreateItemRequest(BaseModel):
    path: str
    content: str = ""


class CreateProjectRequest(BaseModel):
    name: str
    template: str = "youtube"


class RenameItemRequest(BaseModel):
    old_path: str
    new_name: str


class MoveItemRequest(BaseModel):
    source_path: str
    target_folder: str
