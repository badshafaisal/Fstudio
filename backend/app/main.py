from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.app.core.config import settings
from backend.app.core.database import get_active_projects_dir, init_db
from backend.app.registry import register_features


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.resolved_data_dir.mkdir(parents=True, exist_ok=True)
    settings.resolved_cache_dir.mkdir(parents=True, exist_ok=True)
    init_db()
    try:
        get_active_projects_dir().mkdir(parents=True, exist_ok=True)
    except OSError:
        pass
    yield


def create_app(enabled_features: list[str] | None = None) -> FastAPI:
    application = FastAPI(title="StudioOS API", version="0.2.0", lifespan=lifespan)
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
