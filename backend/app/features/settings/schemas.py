from pydantic import BaseModel


class UpdatePreferencesRequest(BaseModel):
    projects_dir: str | None = None
    global_inbox_dir: str | None = None
    create_if_missing: bool = True
    preferred_compute_device: str | None = None
    cpu_threads: int | None = None
    low_priority_cpu: bool | None = None


class CreateDirectoryRequest(BaseModel):
    parent_path: str
    name: str
