from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .database import get_db
from .deps import get_current_user
from .services.action_catalog import read_record
from .services.change_sets import ChangeSetRead, decide_change_set, get_change_set, list_change_sets

records_router = APIRouter(prefix="/api/v1/records", tags=["records"])


@records_router.get("/{resource}/{record_id}")
def inspect_record(resource: str, record_id: str, db: Session = Depends(get_db)):
    return read_record(db, get_current_user(db), resource, record_id)


router = APIRouter(prefix="/api/v1/agent/change-sets", tags=["agent-change-sets"])


@router.get("", response_model=list[ChangeSetRead])
def list_proposals(conversation_id: str | None = None, db: Session = Depends(get_db)):
    return list_change_sets(db, get_current_user(db), conversation_id)


@router.get("/{change_set_id}", response_model=ChangeSetRead)
def read_proposal(change_set_id: str, db: Session = Depends(get_db)):
    return get_change_set(db, get_current_user(db), change_set_id)


@router.post("/{change_set_id}/confirm", response_model=ChangeSetRead)
def confirm_proposal(change_set_id: str, db: Session = Depends(get_db)):
    return decide_change_set(db, get_current_user(db), change_set_id, approve=True)


@router.post("/{change_set_id}/reject", response_model=ChangeSetRead)
def reject_proposal(change_set_id: str, db: Session = Depends(get_db)):
    return decide_change_set(db, get_current_user(db), change_set_id, approve=False)
