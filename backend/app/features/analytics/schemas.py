from typing import Literal
from pydantic import BaseModel, Field


CacheTarget = Literal[
    "previews",
    "tmp",
    "uv",
    "npm",
    "hf_legacy",
    "stale_tmp",
    "project_previews",
]


class HeartbeatRequest(BaseModel):
    project_path: str = Field(default="", max_length=260)
    tool_id: str = Field(default="workspace", max_length=80)
    seconds: int = Field(default=30, ge=1, le=120)


class ClearCacheRequest(BaseModel):
    targets: list[CacheTarget] = Field(default_factory=list)
    project_path: str = Field(default="", max_length=260)


class AnalyticsPrefsRequest(BaseModel):
    auto_clean_tmp_on_boot: bool | None = None
    preview_cache_cap_mb: int | None = Field(default=None, ge=0, le=20480)
