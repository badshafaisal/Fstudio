from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.app.core.about import ABOUT_META
from backend.app.core.config import settings
from backend.app.core.database import get_active_projects_dir, init_db
from backend.app.core.job_queue import job_queue
from backend.app.core.terminal_ui import install_clean_terminal_logging, terminal_ui
from backend.app.features.analytics.service import run_startup_hygiene
from backend.app.features.analytics.usage_repository import record_finished_job
from backend.app.registry import register_features, run_module_startup_hooks
from backend.app.shared.model_resolver import ensure_model_category_dirs


@asynccontextmanager
async def lifespan(_app: FastAPI):
    install_clean_terminal_logging()
    settings.resolved_data_dir.mkdir(parents=True, exist_ok=True)
    settings.resolved_cache_dir.mkdir(parents=True, exist_ok=True)
    settings.resolved_modules_dir.mkdir(parents=True, exist_ok=True)
    init_db()
    job_queue.add_terminal_listener(record_finished_job)
    run_startup_hygiene()
    try:
        get_active_projects_dir().mkdir(parents=True, exist_ok=True)
    except OSError:
        pass
    try:
        ensure_model_category_dirs()
    except OSError:
        pass
    run_module_startup_hooks()
    yield
    terminal_ui.clear_line()


def create_app(enabled_features: list[str] | None = None) -> FastAPI:
    install_clean_terminal_logging()
    application = FastAPI(
        title="Fstudio API",
        description=str(ABOUT_META["tagline"]),
        version=settings.core_version,
        contact={"name": str(ABOUT_META["author"]), "url": str(ABOUT_META["github_url"])},
        license_info={"name": str(ABOUT_META["license"]), "url": str(ABOUT_META["license_url"])},
        lifespan=lifespan,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_features(application, enabled=enabled_features)
    return application


app = create_app()
