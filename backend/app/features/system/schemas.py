from pydantic import BaseModel


class SystemHealthResponse(BaseModel):
    status: str
    compute_device: str
    configured_compute_device: str
    cuda_devices: int
    root_dir: str
    database_ready: bool
    schema_version: int
    loaded_features: list[str]
