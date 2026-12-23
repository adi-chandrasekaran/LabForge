from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request, HTTPException
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session
from .agent_change_routes import records_router, router as agent_change_router
from .research_asset_routes import router as research_asset_router
from .agent_routes import router as agent_router
from .workflow_draft_routes import router as workflow_draft_router
from .ai_routes import router as ai_router
from .attachment_routes import router as attachment_router
from .chat_routes import router as chat_router
from .collaboration import ENABLED as COLLABORATION_ENABLED
from .local_auth_routes import router as local_auth_router
from .config import get_settings
from . import database
from .database import get_db, init_db
from .deps import get_or_create_mock_user, get_current_user
from .docs_routes import router as docs_router
from .experiment_routes import router as experiment_router
from .project_routes import router as project_router
from .schemas import HealthResponse, UserRead
from .summary_routes import router as summary_router
from .sync_routes import router as sync_router
from .user_routes import router as user_router
from .workflow_routes import router as workflow_router
from .nmr_domain_routes import router as nmr_domain_router
from .nmr_spectral_routes import router as nmr_spectral_router
from .nmr_analysis_routes import router as nmr_analysis_router
from .nmr_import_routes import router as nmr_import_router


settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="Local-first API for the NMR lab notebook.",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_origin_regex=settings.allowed_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def protect_local_cookie_writes(request: Request, call_next):
    if not COLLABORATION_ENABLED and request.url.path.startswith("/api/v1/auth/members"):
        return JSONResponse({"detail": "Not Found"}, status_code=404)
    if get_settings().auth_backend == "local" and request.url.path.startswith("/api/v1/"):
        if request.method not in {"GET", "HEAD", "OPTIONS"} and request.headers.get("X-LabForge-Request") != "1":
            return JSONResponse({"detail": "Missing LabForge request header"}, status_code=403)
        public = {"/api/v1/health", "/api/v1/auth/status", "/api/v1/auth/login",
                  "/api/v1/auth/bootstrap", "/api/v1/auth/register", "/api/v1/auth/logout"}
        if request.method != "OPTIONS" and request.url.path not in public and not request.url.path.startswith("/api/v1/docs"):
            with database.SessionLocal() as db:
                db.info["request"] = request
                try:
                    get_current_user(db)
                except HTTPException as error:
                    return JSONResponse({"detail": error.detail}, status_code=error.status_code)
    return await call_next(request)
app.include_router(workflow_router)
app.include_router(experiment_router)
app.include_router(attachment_router)
if COLLABORATION_ENABLED:
    app.include_router(chat_router)
app.include_router(local_auth_router)
app.include_router(project_router)
app.include_router(user_router)
app.include_router(docs_router)
app.include_router(summary_router)
app.include_router(sync_router)
app.include_router(ai_router)
app.include_router(agent_router)
app.include_router(research_asset_router)
app.include_router(agent_change_router)
app.include_router(records_router)
app.include_router(workflow_draft_router)
app.include_router(nmr_domain_router)
app.include_router(nmr_spectral_router)
app.include_router(nmr_analysis_router)
app.include_router(nmr_import_router)


@app.get(f"{settings.api_prefix}/health", response_model=HealthResponse, tags=["system"])
def health() -> HealthResponse:
    with database.engine.connect() as conn:
        conn.execute(text("select 1"))
    return HealthResponse(status="ok", app=settings.app_name, database="reachable")


@app.get(f"{settings.api_prefix}/me", response_model=UserRead, tags=["users"])
def read_me(db: Session = Depends(get_db)) -> UserRead:
    return get_or_create_mock_user(db)
