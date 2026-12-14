from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.core.config import settings
from backend.core.database import init_db
from backend.features import register_features


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.resolved_projects_dir.mkdir(parents=True, exist_ok=True)
    settings.resolved_data_dir.mkdir(parents=True, exist_ok=True)
    settings.resolved_cache_dir.mkdir(parents=True, exist_ok=True)
    init_db()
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
