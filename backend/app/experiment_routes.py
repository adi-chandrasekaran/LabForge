from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from .database import get_db
from .schemas import (
    ExperimentCreate,
    ExperimentInstantiateRequest,
    ExperimentRead,
    ExperimentStepRunUpdate,
    ExperimentUpdate,
)
from .services import experiments as service


router = APIRouter(prefix="/api/v1/experiments", tags=["experiments"])



@router.get("", response_model=list[ExperimentRead])
def list_experiments(
    project_id: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
) -> list[ExperimentRead]:
    return service.list_experiments(project_id=project_id, db=db)


@router.post("", response_model=ExperimentRead, status_code=status.HTTP_201_CREATED)
def create_experiment(payload: ExperimentCreate, db: Session = Depends(get_db)) -> ExperimentRead:
    return service.create_experiment(payload=payload, db=db)


@router.post("/instantiate", response_model=ExperimentRead, status_code=status.HTTP_201_CREATED)
def instantiate_experiment(payload: ExperimentInstantiateRequest, db: Session = Depends(get_db)) -> ExperimentRead:
    return service.instantiate_experiment(payload=payload, db=db)


@router.get("/{experiment_id}", response_model=ExperimentRead)
def get_experiment(experiment_id: str, db: Session = Depends(get_db)) -> ExperimentRead:
    return service.get_experiment(experiment_id=experiment_id, db=db)


@router.patch("/{experiment_id}", response_model=ExperimentRead)
def update_experiment(experiment_id: str, payload: ExperimentUpdate, db: Session = Depends(get_db)) -> ExperimentRead:
    return service.update_experiment(experiment_id=experiment_id, payload=payload, db=db)


@router.delete("/{experiment_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_experiment(experiment_id: str, db: Session = Depends(get_db)) -> Response:
    return service.delete_experiment(experiment_id=experiment_id, db=db)


@router.patch("/{experiment_id}/workflow-runs/{workflow_run_id}/steps/{step_run_id}", response_model=ExperimentRead)
def update_experiment_step_run(
    experiment_id: str,
    workflow_run_id: str,
    step_run_id: str,
    payload: ExperimentStepRunUpdate,
    db: Session = Depends(get_db),
) -> ExperimentRead:
    return service.update_experiment_step_run(experiment_id=experiment_id, workflow_run_id=workflow_run_id, step_run_id=step_run_id, payload=payload, db=db)
