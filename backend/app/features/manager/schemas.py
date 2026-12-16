from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field


class ExtensibleSchema(BaseModel):
    model_config = ConfigDict(extra="allow")


class InstallModuleRequest(BaseModel):
    module_id: str = Field(..., min_length=1, max_length=64)
    install_models: list[str] = Field(default_factory=list)
    source_url: str = ""
    local_path: str = ""
    hf_token: str = ""
    proxy: str = ""
    force: bool = False


class UpdateAllModulesRequest(BaseModel):
    force: bool = False


class UninstallModuleRequest(BaseModel):
    module_id: str = Field(..., min_length=1, max_length=64)
    remove_python_deps: bool = True
    remove_models: bool = False
    remove_data: bool = False


class ToggleModuleRequest(BaseModel):
    module_id: str = Field(..., min_length=1, max_length=64)
    enabled: bool = True


class InstallCatalogModelRequest(BaseModel):
    model_id: str = Field(..., min_length=1, max_length=120)
    hf_token: str = ""
    proxy: str = ""


class ImportExternalModelRequest(BaseModel):
    source_type: Literal["huggingface", "url"] = "huggingface"
    source: str = Field(..., min_length=2, max_length=1000)
    category: str = Field(default="custom", max_length=40)
    folder_name: str = Field(..., min_length=1, max_length=100)
    allow_patterns: list[str] = Field(default_factory=list)
    hf_token: str = ""
    proxy: str = ""


class DeleteModelRequest(BaseModel):
    category: str = Field(..., min_length=1, max_length=40)
    folder_name: str = Field(..., min_length=1, max_length=160)


class SetModelsDirRequest(BaseModel):
    path: str = Field(..., min_length=1, max_length=500)


class OpenFolderRequest(BaseModel):
    category: str = ""
    folder_name: str = ""
    scope: Literal["models", "modules", "root", "projects"] = "models"


class ClearCacheRequest(BaseModel):
    targets: list[Literal["previews", "tmp", "uv", "npm", "hf_legacy"]] = Field(default_factory=list)


class ModuleManifest(ExtensibleSchema):
    schema_version: str = "fstudio.module.v1"
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=80)
    version: str = "1.0.0"
    category: str = "Utilities"
    tagline: str = ""
    description: str = ""
    changelog: str = ""
    icon: str = "Puzzle"
    accent: str = "text-accent"
    order: int = 100
    requires_gpu: bool = False
    min_core_version: str = "0.3.0"
    ui_slots: dict[str, Any] = Field(default_factory=dict)
    backend: dict[str, Any] = Field(default_factory=dict)
    frontend: dict[str, Any] = Field(default_factory=dict)
    dependencies: dict[str, Any] = Field(default_factory=dict)
    size_estimates_mb: dict[str, float] = Field(default_factory=dict)
    models: list[dict[str, Any]] = Field(default_factory=list)
    db_tables: list[str] = Field(default_factory=list)
    restart_on_uninstall: str = "if_loaded_native"
