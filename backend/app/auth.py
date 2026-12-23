from __future__ import annotations

from typing import Protocol
from datetime import datetime, timezone
from hashlib import sha256
from fastapi import Request
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from .config import get_settings
from .models import LocalSession, User


class AuthProvider(Protocol):
    backend_name: str

    def get_current_user(self, db: Session) -> User:
        ...


class MockAuthProvider:
    backend_name = "mock"

    def get_current_user(self, db: Session) -> User:
        settings = get_settings()
        user = db.get(User, settings.mock_user_id)
        if user:
            if not user.is_active:
                raise HTTPException(status_code=403, detail="This LabForge account is inactive")
            return user

        user = User(
            id=settings.mock_user_id,
            email="chen@nmr-lab.local",
            display_name="Chen, Y.",
            role=settings.mock_user_role,
            lab_id="local-lab",
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        return user


class SupabaseAuthProvider:
    backend_name = "supabase"

    def get_current_user(self, db: Session) -> User:
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail="Supabase auth is not implemented yet. Use local mock auth for now.",
        )


class LocalAuthProvider:
    backend_name = "local"

    def get_current_user(self, db: Session) -> User:
        account_user_id = db.info.get("account_user_id")
        if account_user_id:
            user = db.get(User, account_user_id)
            if user and user.is_active:
                return user
            raise HTTPException(status_code=401, detail="This LabForge account is unavailable")
        request: Request | None = db.info.get("request")
        token = request.cookies.get("labforge_session") if request else None
        session = db.get(LocalSession, sha256(token.encode()).hexdigest()) if token else None
        if not session or session.expires_at.replace(tzinfo=timezone.utc) <= datetime.now(timezone.utc):
            raise HTTPException(status_code=401, detail="Sign in to LabForge")
        user = db.get(User, session.user_id)
        if not user or not user.is_active:
            raise HTTPException(status_code=401, detail="This LabForge account is unavailable")
        return user


def get_auth_provider() -> AuthProvider:
    settings = get_settings()
    if settings.auth_backend == "local":
        return LocalAuthProvider()
    if settings.auth_backend == "supabase":
        return SupabaseAuthProvider()
    return MockAuthProvider()
