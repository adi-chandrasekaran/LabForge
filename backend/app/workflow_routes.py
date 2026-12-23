from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from .collaboration import ENABLED as COLLABORATION_ENABLED
from sqlalchemy.orm import Session

from .database import get_db
from .schemas import (
    WorkflowBranchCreate,
    WorkflowBranchStepCreate,
    WorkflowBranchUpdate,
    WorkflowCreate,
    WorkflowInsertStandardizedRequest,
    WorkflowRead,
    WorkflowStandardizeRequest,
    WorkflowStepCreate,
    WorkflowStepReorderRequest,
    WorkflowStepUpdate,
    WorkflowUpdate,
)
from .services import workflows as service


router = APIRouter(prefix="/api/v1/workflows", tags=["workflows"])



@router.get("", response_model=list[WorkflowRead])
def list_workflows(
    tag: Optional[str] = Query(default=None),
    library_state: Optional[str] = Query(default=None),
    visibility: Optional[str] = Query(default=None),
    project_id: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
) -> list[WorkflowRead]:
    return service.list_workflows(tag=tag, library_state=library_state, visibility=visibility, project_id=project_id, db=db)


@router.post("", response_model=WorkflowRead, status_code=status.HTTP_201_CREATED)
def create_workflow(payload: WorkflowCreate, db: Session = Depends(get_db)) -> WorkflowRead:
    if not COLLABORATION_ENABLED and payload.members:
        raise HTTPException(404, "Workflow sharing is unavailable")
    return service.create_workflow(payload=payload, db=db)


@router.get("/{workflow_id}", response_model=WorkflowRead)
def get_workflow(workflow_id: str, db: Session = Depends(get_db)) -> WorkflowRead:
    return service.get_workflow(workflow_id=workflow_id, db=db)


@router.patch("/{workflow_id}", response_model=WorkflowRead)
def update_workflow(workflow_id: str, payload: WorkflowUpdate, db: Session = Depends(get_db)) -> WorkflowRead:
    if not COLLABORATION_ENABLED and payload.members is not None:
        raise HTTPException(404, "Workflow sharing is unavailable")
    return service.update_workflow(workflow_id=workflow_id, payload=payload, db=db)


@router.delete("/{workflow_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_workflow(workflow_id: str, db: Session = Depends(get_db)) -> Response:
    return service.delete_workflow(workflow_id=workflow_id, db=db)


@router.post("/{workflow_id}/publish", response_model=WorkflowRead)
def publish_workflow(workflow_id: str, db: Session = Depends(get_db)) -> WorkflowRead:
    return service.publish_workflow(workflow_id=workflow_id, db=db)


@router.post("/{workflow_id}/standardize", response_model=WorkflowRead, status_code=status.HTTP_201_CREATED)
def standardize_workflow(
    workflow_id: str,
    payload: WorkflowStandardizeRequest,
    db: Session = Depends(get_db),
) -> WorkflowRead:
    if not COLLABORATION_ENABLED and payload.members:
        raise HTTPException(404, "Workflow sharing is unavailable")
    return service.standardize_workflow(workflow_id=workflow_id, payload=payload, db=db)


@router.post("/{workflow_id}/insert-standardized", response_model=WorkflowRead)
def insert_standardized_workflow(
    workflow_id: str,
    payload: WorkflowInsertStandardizedRequest,
    db: Session = Depends(get_db),
) -> WorkflowRead:
    return service.insert_standardized_workflow(workflow_id=workflow_id, payload=payload, db=db)


@router.post("/{workflow_id}/steps", response_model=WorkflowRead, status_code=status.HTTP_201_CREATED)
def create_workflow_step(workflow_id: str, payload: WorkflowStepCreate, db: Session = Depends(get_db)) -> WorkflowRead:
    return service.create_workflow_step(workflow_id=workflow_id, payload=payload, db=db)


@router.patch("/{workflow_id}/steps/{step_id}", response_model=WorkflowRead)
def update_workflow_step(
    workflow_id: str,
    step_id: str,
    payload: WorkflowStepUpdate,
    db: Session = Depends(get_db),
) -> WorkflowRead:
    return service.update_workflow_step(workflow_id=workflow_id, step_id=step_id, payload=payload, db=db)


@router.delete("/{workflow_id}/steps/{step_id}", response_model=WorkflowRead)
def delete_workflow_step(workflow_id: str, step_id: str, db: Session = Depends(get_db)) -> WorkflowRead:
    return service.delete_workflow_step(workflow_id=workflow_id, step_id=step_id, db=db)


@router.post("/{workflow_id}/steps/reorder", response_model=WorkflowRead)
def reorder_workflow_steps(
    workflow_id: str,
    payload: WorkflowStepReorderRequest,
    db: Session = Depends(get_db),
) -> WorkflowRead:
    return service.reorder_workflow_steps(workflow_id=workflow_id, payload=payload, db=db)


@router.post("/{workflow_id}/branches", response_model=WorkflowRead, status_code=status.HTTP_201_CREATED)
def create_workflow_branch(workflow_id: str, payload: WorkflowBranchCreate, db: Session = Depends(get_db)) -> WorkflowRead:
    return service.create_workflow_branch(workflow_id=workflow_id, payload=payload, db=db)


@router.patch("/{workflow_id}/branches/{branch_id}", response_model=WorkflowRead)
def update_workflow_branch(
    workflow_id: str,
    branch_id: str,
    payload: WorkflowBranchUpdate,
    db: Session = Depends(get_db),
) -> WorkflowRead:
    return service.update_workflow_branch(workflow_id=workflow_id, branch_id=branch_id, payload=payload, db=db)


@router.delete("/{workflow_id}/branches/{branch_id}", response_model=WorkflowRead)
def delete_workflow_branch(workflow_id: str, branch_id: str, db: Session = Depends(get_db)) -> WorkflowRead:
    return service.delete_workflow_branch(workflow_id=workflow_id, branch_id=branch_id, db=db)


@router.post("/{workflow_id}/branches/{branch_id}/steps", response_model=WorkflowRead, status_code=status.HTTP_201_CREATED)
def create_branch_step(
    workflow_id: str,
    branch_id: str,
    payload: WorkflowBranchStepCreate,
    db: Session = Depends(get_db),
) -> WorkflowRead:
    return service.create_branch_step(workflow_id=workflow_id, branch_id=branch_id, payload=payload, db=db)
