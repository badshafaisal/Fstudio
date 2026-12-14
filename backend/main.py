from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.core.config import settings
from backend.core.database import get_active_projects_dir, init_db
from backend.features import register_features


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.resolved_data_dir.mkdir(parents=True, exist_ok=True)
    settings.resolved_cache_dir.mkdir(parents=True, exist_ok=True)
    init_db()
    try:
        get_active_projects_dir().mkdir(parents=True, exist_ok=True)
    except OSError:
        # Allow app to boot so user can pick a valid folder in Settings if a drive is unavailable
        pass
    yield


app = FastAPI(title="StudioOS API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_features(app)
