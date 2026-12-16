"""Access checks for tools that expose data to a model or apply its proposals."""
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Experiment, Project, ProjectMember, User, Workflow, WorkflowMember

EDIT_ROLES = {"owner", "editor"}


def member(db: Session, actor: User, user_id: str, *, active: bool = True) -> User:
    user = db.get(User, user_id)
    if user is None or user.lab_id != actor.lab_id or (active and not user.is_active):
        raise HTTPException(404, "Lab member is unavailable")
    return user


def project(db: Session, actor: User, record: Project | None, *, edit: bool = False) -> Project:
    owner = db.get(User, record.owner_id) if record and record.owner_id else None
    if owner is None or owner.lab_id != actor.lab_id:
        raise HTTPException(404, "Project not found")
    if edit and record.owner_id != actor.id:
        role = db.scalar(select(ProjectMember.role).where(
            ProjectMember.project_id == record.id, ProjectMember.user_id == actor.id,
        ))
        if role not in EDIT_ROLES:
            raise HTTPException(403, "Current user cannot edit this project")
    return record


def workflow(db: Session, actor: User, record: Workflow | None, *, edit: bool = False) -> Workflow:
    if record is None:
        raise HTTPException(404, "Workflow not found")
    owner = db.get(User, record.owner_id) if record.owner_id else None
    if owner is None or owner.lab_id != actor.lab_id:
        raise HTTPException(404, "Workflow not found")
    if record.project_id:
        project(db, actor, db.get(Project, record.project_id))
    if edit and record.owner_id != actor.id:
        role = db.scalar(select(WorkflowMember.role).where(
            WorkflowMember.workflow_id == record.id, WorkflowMember.user_id == actor.id,
        ))
        if role not in EDIT_ROLES:
            raise HTTPException(403, "Current user cannot edit this workflow")
    return record


def experiment(db: Session, actor: User, record: Experiment | None, *, edit: bool = False) -> Experiment:
    if record is None:
        raise HTTPException(404, "Experiment not found")
    operator = db.get(User, record.operator_id) if record.operator_id else None
    if operator is not None and operator.lab_id != actor.lab_id:
        raise HTTPException(404, "Experiment not found")
    if record.project_id:
        project(db, actor, db.get(Project, record.project_id), edit=edit and record.operator_id != actor.id)
    elif operator is None or (edit and record.operator_id != actor.id):
        raise HTTPException(404, "Experiment not found")
    return record


def same_lab_records(db: Session, actor: User, records, check):
    visible = []
    for record in records:
        try:
            visible.append(check(db, actor, record))
        except HTTPException as error:
            if error.status_code != 404:
                raise
    return visible
