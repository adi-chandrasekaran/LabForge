"""Preview and apply model-proposed changes through one database transaction."""
from datetime import datetime, timedelta, timezone
import logging
from typing import Any
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from ..models import AgentChangeOperation, AgentChangeSet, AgentConversation, AgentRun, AgentToolCall, User
from ..sync import ensure_sync_state
from .action_catalog import Operation, apply_operation
from .transactions import change_set_transaction

logger = logging.getLogger(__name__)


class Proposal(BaseModel):
    model_config = ConfigDict(extra="forbid")

    summary: str = Field(min_length=1, max_length=200)
    operations: list[Operation] = Field(min_length=1, max_length=60)
    notes: list[str] = Field(default_factory=list, max_length=20, description="Missing values, assumptions, and uncertainties for the reviewer.")
    evidence_tool_call_ids: list[str] = Field(default_factory=list, max_length=40)


class OperationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    position: int
    preview: dict[str, Any]
    result: dict[str, Any] | None


class ChangeSetRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    owner_id: str
    conversation_id: str
    run_id: str
    summary: str
    notes: list[str]
    evidence: list[str]
    status: str
    failure_detail: str | None
    reviewer_id: str | None
    expires_at: datetime
    created_at: datetime
    decided_at: datetime | None
    operations: list[OperationRead]


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _lock(db: Session):
    if db.get_bind().dialect.name != "sqlite":
        raise HTTPException(501, "Atomic agent changes currently require the SQLite notebook backend")
    db.execute(text("BEGIN IMMEDIATE"))


def _version(db: Session) -> str:
    state = ensure_sync_state(db)
    return state.last_local_write_at.isoformat() if state.last_local_write_at else "initial"


def _scoped(db: Session, actor: User):
    return select(AgentChangeSet).where(
        AgentChangeSet.owner_id == actor.id, AgentChangeSet.lab_id == actor.lab_id,
    ).options(selectinload(AgentChangeSet.operations))


def get_change_set(db: Session, actor: User, change_set_id: str) -> AgentChangeSet:
    change = db.scalar(_scoped(db, actor).where(AgentChangeSet.id == change_set_id))
    if change is None:
        raise HTTPException(404, "Change set not found")
    return change


def list_change_sets(db: Session, actor: User, conversation_id: str | None = None):
    query = _scoped(db, actor)
    if conversation_id:
        query = query.where(AgentChangeSet.conversation_id == conversation_id)
    return list(db.scalars(query.order_by(AgentChangeSet.created_at.desc(), AgentChangeSet.id.desc()).limit(60)))


def _execute(db: Session, actor: User, operations: list[Operation]) -> list[dict]:
    aliases: dict[str, dict] = {}
    output = []
    with change_set_transaction(db):
        for position, operation in enumerate(operations, 1):
            try:
                output.append(apply_operation(db, actor, operation, aliases))
                db.flush()
            except HTTPException as error:
                raise HTTPException(error.status_code, f"Operation {position} ({operation.action}): {error.detail}") from error
            except IntegrityError as error:
                raise HTTPException(422, f"Operation {position} conflicts with an existing record or required field") from error
    return output


def create_change_set(db: Session, actor: User, proposal: Proposal, run_id: str, conversation_id: str) -> AgentChangeSet:
    _lock(db)
    try:
        db.refresh(actor)
        if not actor.is_active:
            raise HTTPException(403, "This LabForge account is inactive")
        owned_run = db.scalar(select(AgentRun.id).join(AgentConversation).where(
            AgentRun.id == run_id, AgentRun.conversation_id == conversation_id,
            AgentConversation.owner_id == actor.id,
        ))
        if owned_run is None:
            raise HTTPException(404, "Agent run not found")
        if db.scalar(select(AgentChangeSet.id).where(AgentChangeSet.run_id == run_id)):
            raise HTTPException(409, "A change set already exists for this turn")
        cited = set(proposal.evidence_tool_call_ids)
        valid = set(db.scalars(select(AgentToolCall.id).where(
            AgentToolCall.run_id == run_id, AgentToolCall.id.in_(cited), AgentToolCall.status == "completed",
        )))
        if not cited.issubset(valid):
            raise HTTPException(422, "Use successful evidence IDs from this turn")
        version = _version(db)
        preview = db.begin_nested()
        try:
            results = _execute(db, actor, proposal.operations)
        finally:
            preview.rollback()
        change = AgentChangeSet(
            id=f"change-{uuid4().hex}", owner_id=actor.id, lab_id=actor.lab_id, run_id=run_id,
            conversation_id=conversation_id, summary=proposal.summary, notes=proposal.notes,
            evidence=proposal.evidence_tool_call_ids, resource_version=version,
            expires_at=_now() + timedelta(hours=24),
            operations=[
                AgentChangeOperation(position=index, specification=op.model_dump(mode="json"), preview=result)
                for index, (op, result) in enumerate(zip(proposal.operations, results), 1)
            ],
        )
        db.add(change)
        db.commit()
        return change
    except Exception:
        db.rollback()
        raise


def decide_change_set(db: Session, actor: User, change_set_id: str, *, approve: bool) -> AgentChangeSet:
    # The write lock covers the read, permission and stale checks, and the entire apply.
    # A repeated confirmation observes the result from the first committed request.
    _lock(db)
    db.refresh(actor)
    if not actor.is_active:
        raise HTTPException(403, "This LabForge account is inactive")
    change = get_change_set(db, actor, change_set_id)
    if change.status != "pending":
        return change
    change.reviewer_id = actor.id
    change.decided_at = _now()
    if change.expires_at.replace(tzinfo=None) <= change.decided_at:
        change.status = "expired"
        change.failure_detail = "The review window expired. Ask the assistant to prepare the changes again."
    elif not approve:
        change.status = "rejected"
    elif _version(db) != change.resource_version:
        change.status = "stale"
        change.failure_detail = "Notebook records changed after this preview. Ask the assistant to prepare an updated change set."
    else:
        try:
            with db.begin_nested():
                results = _execute(db, actor, [Operation.model_validate(op.specification) for op in change.operations])
                for operation, result in zip(change.operations, results):
                    operation.result = result
                change.status = "applied"
        except HTTPException as error:
            change.status = "failed"
            change.failure_detail = str(error.detail)
        except Exception:
            logger.exception("change_set_failed id=%s", change.id)
            change.status = "failed"
            change.failure_detail = "The transaction failed and no notebook changes were applied."
    db.commit()
    return change
