from __future__ import annotations

import asyncio
import json
from threading import Event
from typing import Any

import anyio
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import or_, select

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import ValidationError
from sqlalchemy.orm import Session

from .agent_research import (
    AgentConversationCreate,
    AgentConversationRead,
    AgentRunDetailRead,
    AgentRunCreate,
    AgentRunRead,
    AgentExecutionErrorRead,
    AgentExecutionException,
    AgentStatusRead,
    assistant_status,
    provider_diagnostic,
    AgentProviderDiagnosticRead,
    create_conversation,
    execute_run,
    get_conversation,
    get_run,
    list_runs,
    serialize_conversation,
    serialize_run,
)
from .agent_tools import AgentToolCatalogRead, ToolInvocationException, ToolInvocationRequest, ToolInvocationResponse, catalog, error_response, invoke
from . import database
from .config import get_settings
from .database import get_db
from .deps import get_current_user
from .models import AgentConversation, AgentRun, User
from .services import research_assets


router = APIRouter(prefix="/api/v1/agent", tags=["agent-tools"])


@router.get("/status", response_model=AgentStatusRead)
def get_agent_status(db: Session = Depends(get_db)) -> AgentStatusRead:
    get_current_user(db)
    return assistant_status()


@router.post("/provider-diagnostic", response_model=AgentProviderDiagnosticRead)
def run_provider_diagnostic(db: Session = Depends(get_db)) -> AgentProviderDiagnosticRead:
    get_current_user(db)
    return provider_diagnostic()


@router.post("/conversations", response_model=AgentConversationRead, status_code=201)
def create_agent_conversation(
    payload: AgentConversationCreate,
    db: Session = Depends(get_db),
) -> AgentConversationRead:
    return serialize_conversation(create_conversation(db, get_current_user(db), payload))


class ConversationUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    archived: bool | None = None


class ConsentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    allowed: bool


@router.get("/hosted-consent")
def get_hosted_consent(db: Session = Depends(get_db)):
    user = get_current_user(db)
    provider = get_settings().agent_provider
    return {"provider": provider, "allowed": research_assets.has_consent(db, user, provider)}


@router.put("/hosted-consent")
def put_hosted_consent(payload: ConsentRequest, db: Session = Depends(get_db)):
    user = get_current_user(db)
    provider = get_settings().agent_provider
    if provider not in {"gemini", "openai"}:
        raise HTTPException(422, "The configured provider does not use hosted consent")
    research_assets.set_consent(db, user, provider, payload.allowed)
    return {"provider": provider, "allowed": payload.allowed}


@router.get("/conversations", response_model=list[AgentConversationRead])
def list_agent_conversations(
    q: str = Query(default="", max_length=160), archived: bool = False, db: Session = Depends(get_db),
):
    actor = get_current_user(db)
    query = select(AgentConversation).where(AgentConversation.owner_id == actor.id, AgentConversation.archived == archived)
    if q.strip():
        matches = q.strip()
        query = query.where(or_(
            AgentConversation.title.icontains(matches, autoescape=True),
            AgentConversation.runs.any(or_(AgentRun.user_request.icontains(matches, autoescape=True), AgentRun.final_answer.icontains(matches, autoescape=True))),
        ))
    return list(db.scalars(query.order_by(AgentConversation.updated_at.desc()).limit(60)))


@router.patch("/conversations/{conversation_id}", response_model=AgentConversationRead)
def edit_agent_conversation(conversation_id: str, payload: ConversationUpdate, db: Session = Depends(get_db)):
    conversation = get_conversation(db, get_current_user(db), conversation_id)
    for key, value in payload.model_dump(exclude_none=True).items():
        setattr(conversation, key, value)
    db.commit()
    return serialize_conversation(conversation)


@router.get("/conversations/{conversation_id}", response_model=AgentConversationRead)
def read_agent_conversation(conversation_id: str, db: Session = Depends(get_db)) -> AgentConversationRead:
    return serialize_conversation(get_conversation(db, get_current_user(db), conversation_id))


@router.get("/conversations/{conversation_id}/runs", response_model=list[AgentRunRead])
def list_agent_runs(conversation_id: str, db: Session = Depends(get_db)) -> list[AgentRunRead]:
    return [serialize_run(run) for run in list_runs(db, get_current_user(db), conversation_id)]


@router.get("/conversations/{conversation_id}/runs/{run_id}", response_model=AgentRunDetailRead)
def read_agent_run(conversation_id: str, run_id: str, db: Session = Depends(get_db)) -> AgentRunDetailRead:
    return serialize_run(get_run(db, get_current_user(db), conversation_id, run_id), include_tool_calls=True)


@router.post("/conversations/{conversation_id}/runs", response_model=AgentRunDetailRead)
def create_agent_run(
    conversation_id: str,
    payload: AgentRunCreate,
    db: Session = Depends(get_db),
) -> AgentRunDetailRead | JSONResponse:
    try:
        run = execute_run(db, get_current_user(db), conversation_id, payload)
        return serialize_run(run, include_tool_calls=True)
    except AgentExecutionException as error:
        return JSONResponse(
            status_code=error.status_code,
            content=AgentExecutionErrorRead(code=error.code, message=error.message, run_id=error.run_id).model_dump(),
        )


@router.post("/conversations/{conversation_id}/stream", response_class=StreamingResponse)
def stream_agent_run(conversation_id: str, payload: AgentRunCreate, db: Session = Depends(get_db)):
    actor = get_current_user(db)
    get_conversation(db, actor, conversation_id)
    actor_id = actor.id
    db.rollback()

    async def events():
        loop = asyncio.get_running_loop()
        updates: asyncio.Queue = asyncio.Queue()
        disconnected = Event()

        def emit(event, value):
            if not disconnected.is_set():
                loop.call_soon_threadsafe(updates.put_nowait, (event, value))

        def execute():
            try:
                with database.SessionLocal() as session:
                    user = session.get(User, actor_id)
                    if not user or not user.is_active:
                        raise HTTPException(403, "This LabForge account is inactive")
                    run = execute_run(
                        session, user, conversation_id, payload,
                        progress=lambda stage: emit("stage", {"label": stage}), cancelled=disconnected.is_set,
                        preview_answer=lambda answer: emit("answer", {"text": answer}),
                    )
                    emit("complete", serialize_run(run, include_tool_calls=True).model_dump(mode="json"))
            except AgentExecutionException as error:
                emit("error", {"message": error.message, "code": error.code, "run_id": error.run_id})
            except HTTPException as error:
                emit("error", {"message": str(error.detail)})
            except Exception:
                emit("error", {"message": "The assistant could not complete this request. Please try again."})

        task = asyncio.create_task(anyio.to_thread.run_sync(execute, abandon_on_cancel=True))
        try:
            while True:
                try:
                    event, value = await asyncio.wait_for(updates.get(), timeout=12)
                except TimeoutError:
                    yield ": keepalive\n\n"
                    continue
                yield f"event: {event}\ndata: {json.dumps(value)}\n\n"
                if event in {"complete", "error"}:
                    break
        finally:
            disconnected.set()
            if not task.done():
                task.cancel()

    return StreamingResponse(events(), media_type="text/event-stream", headers={
        "Cache-Control": "no-store", "X-Accel-Buffering": "no",
    })


@router.get("/tools", response_model=AgentToolCatalogRead)
def list_agent_tools(db: Session = Depends(get_db)) -> AgentToolCatalogRead:
    get_current_user(db)
    return catalog()


@router.post("/tools/{tool_name}/invoke", response_model=ToolInvocationResponse)
def invoke_agent_tool(
    tool_name: str,
    payload: Any = Body(...),
    db: Session = Depends(get_db),
) -> ToolInvocationResponse | JSONResponse:
    user: User = get_current_user(db)
    try:
        request = ToolInvocationRequest.model_validate(payload)
    except ValidationError as error:
        response = error_response(
            tool_name,
            ToolInvocationException(
                422,
                "invalid_invocation",
                "The invocation envelope must contain valid arguments and confirmed fields.",
                [{"loc": list(item["loc"]), "msg": item["msg"], "type": item["type"]} for item in error.errors()],
            ),
        )
        return JSONResponse(status_code=422, content=response.model_dump(mode="json"))
    try:
        return invoke(db, user, tool_name, request)
    except ToolInvocationException as error:
        response = error_response(tool_name, error)
        return JSONResponse(status_code=error.status_code, content=response.model_dump(mode="json"))
