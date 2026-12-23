from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from .collaboration import ENABLED as COLLABORATION_ENABLED
from sqlalchemy.orm import Session

from .database import get_db
from .schemas import (
    ProjectCreate,
    ProjectRead,
    ProjectUpdate,
)
from .services import projects as service


router = APIRouter(prefix="/api/v1/projects", tags=["projects"])



@router.get("", response_model=list[ProjectRead])
def list_projects(db: Session = Depends(get_db)) -> list[ProjectRead]:
    return service.list_projects(db=db)


@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)) -> ProjectRead:
    return service.create_project(payload=payload, db=db)


@router.get("/{project_id}", response_model=ProjectRead)
def read_project(project_id: str, db: Session = Depends(get_db)) -> ProjectRead:
    return service.read_project(project_id=project_id, db=db)


@router.patch("/{project_id}", response_model=ProjectRead)
def update_project(project_id: str, payload: ProjectUpdate, db: Session = Depends(get_db)) -> ProjectRead:
    if not COLLABORATION_ENABLED and payload.members is not None:
        raise HTTPException(404, "Project sharing is unavailable")
    return service.update_project(project_id=project_id, payload=payload, db=db)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_project(project_id: str, db: Session = Depends(get_db)) -> Response:
    return service.delete_project(project_id=project_id, db=db)
