from collections.abc import Generator
from hashlib import sha256
import os
from pathlib import Path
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
_account_sessions = {}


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
            if os.getenv("NMR_LAB_SEED_SHOWCASE") == "1" and not (db.scalar(select(models.User.id).limit(1)) or db.scalar(select(models.Project.id).limit(1))):
                seed_reference_data(db)
        ensure_sync_state(db)
        db.commit()


def get_db(request: Request) -> Generator[Session, None, None]:
    if SessionLocal is None:
        configure_database()
    session_factory = SessionLocal
    account_user_id = None
    if get_settings().auth_backend == "local" and not request.url.path.startswith("/api/v1/auth/"):
        from .models import LocalSession, User
        token = request.cookies.get("labforge_session")
        if token:
            with SessionLocal() as account_index:
                active = account_index.get(LocalSession, sha256(token.encode()).hexdigest())
                if active and active.user_id != get_settings().mock_user_id:
                    user = account_index.get(User, active.user_id)
                    if user and user.is_active:
                        account_user_id = user.id
                        session_factory = account_session_factory(user)
    db = session_factory()
    db.info["request"] = request
    if account_user_id:
        db.info["account_user_id"] = account_user_id
    try:
        yield db
    finally:
        db.close()


def account_session_factory(user):
    """Keep independent account notebooks in separate SQLite files."""
    from .models import User, SyncState
    from .sync import SYNC_STATE_ID

    account_dir = get_settings().data_dir / "accounts" / user.id
    account_dir.mkdir(parents=True, exist_ok=True)
    path = account_dir / "notebook.sqlite3"
    key = str(path)
    if key not in _account_sessions:
        account_engine = create_engine(f"sqlite:///{path}", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=account_engine)
        factory = sessionmaker(bind=account_engine, autoflush=False, autocommit=False)
        with factory() as account_db:
            if account_db.get(User, user.id) is None:
                account_db.add(User(id=user.id, email=user.email, display_name=user.display_name,
                                    role=user.role, lab_id=user.lab_id, is_active=user.is_active))
            if account_db.get(SyncState, SYNC_STATE_ID) is None:
                account_db.add(SyncState(id=SYNC_STATE_ID))
            account_db.commit()
        _account_sessions[key] = factory
    return _account_sessions[key]
