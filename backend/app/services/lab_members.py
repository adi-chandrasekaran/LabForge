from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import User, UserRole
from ..sync import record_local_change
from .lab_access import member
from .transactions import save_changes


class MemberCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str = Field(min_length=1, max_length=150)
    email: str = Field(pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$", max_length=254)
    role: UserRole = UserRole.student


class MemberUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str | None = Field(default=None, min_length=1, max_length=150)
    email: str | None = Field(default=None, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$", max_length=254)
    role: UserRole | None = None
    is_active: bool | None = None


def require_professor(actor: User) -> None:
    if actor.role != UserRole.professor or not actor.is_active:
        raise HTTPException(403, "Lab administration requires an active professor")


def create_member(db: Session, actor: User, payload: MemberCreate) -> User:
    require_professor(actor)
    email = payload.email.lower()
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(409, "This email already belongs to a LabForge account")
    record = User(id=f"user-{uuid4().hex}", lab_id=actor.lab_id, **payload.model_dump(exclude={"email"}), email=email)
    db.add(record)
    record_local_change(db, "lab_member.create")
    save_changes(db)
    return record


def update_member(db: Session, actor: User, user_id: str, payload: MemberUpdate) -> User:
    require_professor(actor)
    record = member(db, actor, user_id, active=False)
    updates = payload.model_dump(exclude_none=True)
    if "email" in updates:
        updates["email"] = updates["email"].lower()
        if db.scalar(select(User.id).where(func.lower(User.email) == updates["email"], User.id != user_id)):
            raise HTTPException(409, "This email already belongs to a LabForge account")
    active = updates.get("is_active", record.is_active)
    role = updates.get("role", record.role)
    if not active and actor.id == record.id:
        raise HTTPException(403, "You cannot deactivate your own account")
    if record.is_active and record.role == UserRole.professor and (not active or role != UserRole.professor):
        another_professor = db.scalar(select(User.id).where(
            User.lab_id == actor.lab_id, User.role == UserRole.professor, User.is_active.is_(True), User.id != record.id,
        ).limit(1))
        if another_professor is None:
            raise HTTPException(409, "The lab must keep at least one active professor")
    for key, value in updates.items():
        setattr(record, key, value)
    record_local_change(db, "lab_member.update")
    save_changes(db)
    return record
