from pydantic import BaseModel


class UpdatePreferencesRequest(BaseModel):
    projects_dir: str = ""
    create_if_missing: bool = True


class CreateDirectoryRequest(BaseModel):
    parent_path: str
    name: str
