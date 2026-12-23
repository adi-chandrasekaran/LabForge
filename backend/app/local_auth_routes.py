from __future__ import annotations

from datetime import datetime, timedelta, timezone
from hashlib import scrypt, sha256
from hmac import compare_digest
import secrets
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import get_settings
from .database import get_db
from .deps import get_current_user
from .models import LocalCredential, LocalSession, Project, User, UserRole
from .schemas import UserRead

router = APIRouter(prefix="/api/v1/auth", tags=["local-auth"])
COOKIE = "labforge_session"
SESSION_DAYS = 14


def _require_local() -> None:
    if get_settings().auth_backend != "local":
        raise HTTPException(404, "Local accounts are not enabled")


def _hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${salt.hex()}${digest.hex()}"


def _valid_password(password: str, stored: str) -> bool:
    try:
        _, salt, _ = stored.split("$")
        return compare_digest(_hash_password(password, bytes.fromhex(salt)), stored)
    except (ValueError, TypeError):
        return False


def _session(db: Session, response: Response, user: User, request: Request) -> None:
    token = secrets.token_urlsafe(32)
    db.add(LocalSession(
        token_hash=sha256(token.encode()).hexdigest(), user_id=user.id,
        expires_at=datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS),
    ))
    db.commit()
    response.set_cookie(COOKIE, token, max_age=SESSION_DAYS * 86400,
                        httponly=True, secure=request.url.scheme == "https", samesite="strict", path="/")


class BootstrapBody(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=12, max_length=256)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str) -> str:
        value = value.strip().lower()
        if value.count("@") != 1 or not value.split("@", 1)[0] or "." not in value.rsplit("@", 1)[1]:
            raise ValueError("Enter a valid email address")
        return value

    @field_validator("display_name")
    @classmethod
    def valid_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter a name")
        return value

    @field_validator("password")
    @classmethod
    def valid_password(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Enter a password")
        return value


class LoginBody(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=256)


class MemberBody(BootstrapBody):
    role: UserRole = UserRole.phd


class PasswordBody(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=12, max_length=256)


class MemberStatusBody(BaseModel):
    is_active: bool


@router.get("/status")
def auth_status(db: Session = Depends(get_db)) -> dict[str, bool | str]:
    backend = get_settings().auth_backend
    return {"backend": backend, "setup_required": backend == "local" and
            not bool(db.scalar(select(LocalCredential.user_id).limit(1)))}


@router.post("/bootstrap", response_model=UserRead)
def bootstrap(payload: BootstrapBody, response: Response, request: Request,
              db: Session = Depends(get_db)) -> User:
    _require_local()
    if (request.client is None or request.client.host not in {"127.0.0.1", "::1", "testclient"}
            or request.url.hostname not in {"127.0.0.1", "localhost", "testserver", "::1"}
            or request.headers.get("x-forwarded-for") or request.headers.get("forwarded")):
        raise HTTPException(403, "Initial account setup must run on the server itself")
    if db.scalar(select(LocalCredential.user_id).limit(1)):
        raise HTTPException(409, "LabForge has already been set up")
    legacy = db.get(User, get_settings().mock_user_id)
    if legacy and db.scalar(select(func.count()).select_from(Project)):
        if payload.email.strip().lower() != "adi.chandrasekaran@gmail.com":
            raise HTTPException(403, "Existing notebook data belongs to its original account")
    user = legacy
    if user is None:
        user = User(id=get_settings().mock_user_id, email=payload.email.strip().lower(),
                    display_name=payload.display_name.strip(), role="professor", lab_id="local-lab")
        db.add(user)
    else:
        duplicate = db.scalar(select(User).where(func.lower(User.email) == payload.email.strip().lower(), User.id != user.id))
        if duplicate:
            raise HTTPException(409, "Email already belongs to another record")
        user.email = payload.email.strip().lower()
        user.display_name = payload.display_name.strip()
        user.role = "professor"
    db.add(LocalCredential(user_id=user.id, password_hash=_hash_password(payload.password)))
    db.flush()
    _session(db, response, user, request)
    return user


@router.post("/register", response_model=UserRead, status_code=201)
def register(payload: BootstrapBody, response: Response, request: Request,
             db: Session = Depends(get_db)) -> User:
    _require_local()
    if not db.scalar(select(LocalCredential.user_id).limit(1)):
        raise HTTPException(409, "Create the first local account before adding another")
    email = payload.email.strip().lower()
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(409, "An account with this email already exists")
    user_id = f"user-{uuid4().hex}"
    user = User(id=user_id, email=email, display_name=payload.display_name.strip(),
                role="professor", lab_id=f"notebook-{user_id}")
    db.add(user)
    db.add(LocalCredential(user_id=user_id, password_hash=_hash_password(payload.password)))
    db.flush()
    _session(db, response, user, request)
    return user


@router.post("/login", response_model=UserRead)
def login(payload: LoginBody, response: Response, request: Request,
          db: Session = Depends(get_db)) -> User:
    _require_local()
    user = db.scalar(select(User).where(func.lower(User.email) == payload.email.strip().lower()))
    credential = db.get(LocalCredential, user.id) if user else None
    if not user or not user.is_active or not credential or not _valid_password(payload.password, credential.password_hash):
        raise HTTPException(401, "Email or password is incorrect")
    _session(db, response, user, request)
    return user


@router.post("/logout")
def logout(response: Response, request: Request, db: Session = Depends(get_db)) -> dict[str, bool]:
    _require_local()
    token = request.cookies.get(COOKIE)
    if token:
        session = db.get(LocalSession, sha256(token.encode()).hexdigest())
        if session:
            db.delete(session)
            db.commit()
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@router.post("/members", response_model=UserRead, status_code=201)
def create_member(payload: MemberBody, db: Session = Depends(get_db)) -> User:
    _require_local()
    current = get_current_user(db)
    if current.role != "professor":
        raise HTTPException(403, "Only the lab owner can add members")
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(func.lower(User.email) == email))
    if user and (user.lab_id != current.lab_id or db.get(LocalCredential, user.id)):
        raise HTTPException(409, "Email already belongs to an account")
    if user is None:
        user = User(id=f"user-{uuid4().hex}", email=email,
                    display_name=payload.display_name.strip(), role=payload.role.value, lab_id=current.lab_id)
        db.add(user)
    else:
        user.display_name = payload.display_name.strip()
        user.role = payload.role.value
        user.is_active = True
    db.add(LocalCredential(user_id=user.id, password_hash=_hash_password(payload.password)))
    db.commit()
    db.refresh(user)
    return user


@router.post("/password")
def change_password(payload: PasswordBody, db: Session = Depends(get_db)) -> dict[str, bool]:
    _require_local()
    current = get_current_user(db)
    credential = db.get(LocalCredential, current.id)
    if not credential or not _valid_password(payload.current_password, credential.password_hash):
        raise HTTPException(401, "Current password is incorrect")
    credential.password_hash = _hash_password(payload.new_password)
    for session in db.scalars(select(LocalSession).where(LocalSession.user_id == current.id)).all():
        db.delete(session)
    db.commit()
    return {"ok": True}


@router.patch("/members/{member_id}")
def set_member_status(member_id: str, payload: MemberStatusBody,
                      db: Session = Depends(get_db)) -> dict[str, bool]:
    _require_local()
    current = get_current_user(db)
    if current.role != "professor":
        raise HTTPException(403, "Only the lab owner can manage members")
    member = db.get(User, member_id)
    if not member or member.lab_id != current.lab_id:
        raise HTTPException(404, "Lab member not found")
    if member.id == current.id:
        raise HTTPException(400, "You cannot deactivate your own account")
    member.is_active = payload.is_active
    if not payload.is_active:
        for session in db.scalars(select(LocalSession).where(LocalSession.user_id == member.id)).all():
            db.delete(session)
    db.commit()
    return {"ok": True}
