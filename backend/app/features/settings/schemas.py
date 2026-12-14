from pydantic import BaseModel


class UpdatePreferencesRequest(BaseModel):
    projects_dir: str | None = None
    global_inbox_dir: str | None = None
    create_if_missing: bool = True


class CreateDirectoryRequest(BaseModel):
    parent_path: str
    name: str
