from collections.abc import Generator
from typing import Optional
from fastapi import Request
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from .config import get_settings


class Base(DeclarativeBase):
    pass


def _connect_args(database_url: str) -> dict[str, object]:
    if database_url.startswith("sqlite"):
        return {"check_same_thread": False}
    return {}


settings = get_settings()
settings.data_dir.mkdir(parents=True, exist_ok=True)
settings.uploads_dir.mkdir(parents=True, exist_ok=True)

engine = None
SessionLocal = None


def configure_database(database_url: Optional[str] = None) -> None:
    global engine, SessionLocal

    url = database_url or settings.database_url
    if engine is not None:
        engine.dispose()
    engine = create_engine(url, connect_args=_connect_args(url))
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


def _apply_schema_updates() -> None:
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())

    if "users" in tables:
        user_columns = {column["name"] for column in inspector.get_columns("users")}
        if "is_active" not in user_columns:
            with engine.begin() as connection:
                connection.execute(text("ALTER TABLE users ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE"))

    for table, fields in {
        "agent_conversations": {"archived": "BOOLEAN NOT NULL DEFAULT FALSE"},
        "agent_runs": {"asset_manifest": "JSON NOT NULL DEFAULT '[]'", "citations": "JSON NOT NULL DEFAULT '[]'"},
    }.items():
        if table in tables:
            existing = {column["name"] for column in inspector.get_columns(table)}
            for column, ddl in fields.items():
                if column not in existing:
                    with engine.begin() as connection:
                        connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))

    if "workflow_steps" in tables:
        columns = {column["name"] for column in inspector.get_columns("workflow_steps")}
        if "workflow_branch_id" not in columns:
            with engine.begin() as connection:
                connection.execute(text("ALTER TABLE workflow_steps ADD COLUMN workflow_branch_id VARCHAR"))

    if "workflows" in tables:
        columns = {column["name"] for column in inspector.get_columns("workflows")}
        if "project_id" not in columns:
            with engine.begin() as connection:
                connection.execute(text("ALTER TABLE workflows ADD COLUMN project_id VARCHAR"))


configure_database()


def init_db() -> None:
    from . import models
    from .seed import seed_reference_data
    from .sync import SYNC_STATE_ID, ensure_sync_state

    Base.metadata.create_all(bind=engine)
    _apply_schema_updates()
    with SessionLocal() as db:
        if db.get(models.SyncState, SYNC_STATE_ID) is None:
            # An existing notebook may predate sync. Its records also establish it as initialized.
            if not (db.scalar(select(models.User.id).limit(1)) or db.scalar(select(models.Project.id).limit(1))):
                seed_reference_data(db)
        ensure_sync_state(db)
        db.commit()


def get_db(request: Request) -> Generator[Session, None, None]:
    if SessionLocal is None:
        configure_database()
    db = SessionLocal()
    db.info["request"] = request
    try:
        yield db
    finally:
        db.close()
