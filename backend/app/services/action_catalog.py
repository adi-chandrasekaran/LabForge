"""Application operations exposed to the assistant for reviewable proposals."""
from dataclasses import dataclass
import re
from typing import Any, Callable

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..collaboration import ENABLED as COLLABORATION_ENABLED
from .. import nmr_domain_routes as domain_reads, nmr_spectral_routes as spectral_reads
from ..sync import record_local_change
from . import experiments, lab_access, lab_members, nmr_domain, nmr_spectral, projects, workflows
from .transactions import save_changes


class Operation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: str = Field(min_length=1, max_length=80)
    target: str | None = Field(default=None, max_length=140, description="Existing resource ID or $alias from an earlier operation.")
    alias: str | None = Field(default=None, pattern=r"^[a-zA-Z][a-zA-Z0-9_]{0,39}$")
    fields: dict[str, Any] = Field(default_factory=dict)
    explanation: str = Field(default="", max_length=500)
    source_notes: list[str] = Field(
        default_factory=list, max_length=12,
        description="Identify values copied from sources, interpretations, or missing values. Include asset ID and page when applicable.",
    )


class ProjectPlanCreate(s.ProjectCreate):
    create_initial_workflow: bool = Field(
        default=True, description="Keep the default blank workflow. Set false when adding a named workflow in the same change set.",
    )


def _create_agent_project(db, payload: ProjectPlanCreate):
    brief = s.ProjectCreate.model_validate(payload.model_dump())
    return projects.create_project(payload=brief, db=db, create_initial_workflow=payload.create_initial_workflow)


class AppendExperimentNote(BaseModel):
    model_config = ConfigDict(extra="forbid")
    note: str = Field(min_length=1, max_length=12_000)


def _append_experiment_note(db, experiment_id, payload: AppendExperimentNote):
    record = experiments._get_experiment(db, experiment_id)
    text = "\n\n".join(value for value in (record.notes, payload.note) if value)
    return experiments.update_experiment(experiment_id=experiment_id, payload=s.ExperimentUpdate(notes=text), db=db)


def _create_agent_workflow(db, payload: s.WorkflowCreate):
    if not payload.project_id:
        raise HTTPException(422, "Choose the workflow's project or create one earlier in this change set")
    if "standardized" not in payload.tags and "experimental" not in payload.tags:
        payload = payload.model_copy(update={"tags": ["experimental", *payload.tags]})
    return workflows.create_workflow(payload=payload, db=db)


class TransferOwnership(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_id: str


class ExperimentStepChange(s.ExperimentStepRunUpdate):
    workflow_run_id: str
    step_run_id: str


class MemberSnapshot(s.LabMemberRead):
    is_active: bool


@dataclass(frozen=True)
class Action:
    group: str
    resource: str
    handler: Callable
    schema: type[BaseModel] | None = None
    target_arg: str | None = None
    reader: Callable | None = None
    destructive: bool = False
    merge_fields: bool = False
    created_child: str | None = None


def _read_project(db, actor, record_id):
    return projects.serialize_project(db, lab_access.project(db, actor, db.get(m.Project, record_id)))


def _read_workflow(db, actor, record_id):
    return workflows._serialize_workflow(db, lab_access.workflow(db, actor, db.get(m.Workflow, record_id)))


def _read_experiment(db, actor, record_id):
    return experiments._serialize_experiment(db, lab_access.experiment(db, actor, db.get(m.Experiment, record_id)))


def _read_member(db, actor, record_id):
    lab_members.require_professor(actor)
    return MemberSnapshot.model_validate(lab_access.member(db, actor, record_id, active=False))


def _member_create(db, actor, payload):
    return MemberSnapshot.model_validate(lab_members.create_member(db, actor, payload))


def _member_update(db, actor, user_id, payload):
    return MemberSnapshot.model_validate(lab_members.update_member(db, actor, user_id, payload))


def _transfer_project(db: Session, project_id: str, payload: TransferOwnership):
    actor = projects.get_current_user(db)
    record = lab_access.project(db, actor, db.get(m.Project, project_id), edit=True)
    _transfer_owner(db, actor, record, payload.user_id, m.ProjectMember, m.ProjectMember.project_id)
    projects._upsert_project_owner_membership(db, record)
    record_local_change(db, "project.transfer_owner")
    save_changes(db)
    return projects.serialize_project(db, record)


def _transfer_workflow(db: Session, workflow_id: str, payload: TransferOwnership):
    actor = workflows.get_current_user(db)
    record = lab_access.workflow(db, actor, db.get(m.Workflow, workflow_id), edit=True)
    _transfer_owner(db, actor, record, payload.user_id, m.WorkflowMember, m.WorkflowMember.workflow_id)
    workflows._upsert_workflow_owner_membership(db, record)
    record_local_change(db, "workflow.transfer_owner")
    save_changes(db)
    return workflows._serialize_workflow(db, record)


def _transfer_owner(db, actor, record, user_id, membership, parent_column):
    if record.owner_id != actor.id:
        raise HTTPException(403, "Only the current owner can transfer ownership")
    recipient = lab_access.member(db, actor, user_id)
    if recipient.id == actor.id:
        return
    new_member = db.scalar(select(membership).where(parent_column == record.id, membership.user_id == recipient.id))
    if new_member is None or new_member.role not in {"viewer", "commenter", "editor"}:
        raise HTTPException(422, "Add the recipient as a member before transferring ownership")
    old_member = db.scalar(select(membership).where(parent_column == record.id, membership.user_id == actor.id))
    if old_member is not None:
        old_member.role = "editor"
    record.owner_id = recipient.id


def _nmr_action(service, entity, schema, model_reader, *, read_with_db):
    getter = getattr(service, f"get_{entity}")
    creator = getattr(service, f"create_{entity}")
    updater = getattr(service, f"update_{entity}")

    def serialize(db, record):
        return model_reader(db, record) if read_with_db else model_reader(record)

    def read(db, actor, record_id):
        return serialize(db, getter(db, actor, record_id))

    def create(db, actor, payload):
        return serialize(db, creator(db, actor, payload))

    def update(db, actor, item_id, payload):
        return serialize(db, updater(db, actor, item_id, payload))

    return {
        f"{entity}.create": Action("NMR", entity, create, schema),
        f"{entity}.update": Action("NMR", entity, update, schema, "item_id", read, merge_fields=True),
    }


def _update_experiment_step(db, experiment_id, payload: ExperimentStepChange):
    values = s.ExperimentStepRunUpdate.model_validate(payload.model_dump())
    return experiments.update_experiment_step_run(
        experiment_id=experiment_id, workflow_run_id=payload.workflow_run_id,
        step_run_id=payload.step_run_id, payload=values, db=db,
    )


class StepUpdate(s.WorkflowStepUpdate):
    step_id: str


class BranchUpdate(s.WorkflowBranchUpdate):
    branch_id: str


class StepTarget(BaseModel):
    model_config = ConfigDict(extra="forbid")
    step_id: str


class BranchTarget(BaseModel):
    model_config = ConfigDict(extra="forbid")
    branch_id: str


class BranchStepCreate(s.WorkflowBranchStepCreate):
    branch_id: str


def _workflow_step_update(db, workflow_id, payload: StepUpdate):
    values = s.WorkflowStepUpdate.model_validate(payload.model_dump())
    return workflows.update_workflow_step(workflow_id=workflow_id, step_id=payload.step_id, payload=values, db=db)


def _workflow_step_delete(db, workflow_id, payload: StepTarget):
    return workflows.delete_workflow_step(workflow_id=workflow_id, step_id=payload.step_id, db=db)


def _workflow_branch_update(db, workflow_id, payload: BranchUpdate):
    values = s.WorkflowBranchUpdate.model_validate(payload.model_dump())
    return workflows.update_workflow_branch(workflow_id=workflow_id, branch_id=payload.branch_id, payload=values, db=db)


def _workflow_branch_delete(db, workflow_id, payload: BranchTarget):
    return workflows.delete_workflow_branch(workflow_id=workflow_id, branch_id=payload.branch_id, db=db)


def _workflow_branch_step_create(db, workflow_id, payload: BranchStepCreate):
    values = s.WorkflowBranchStepCreate.model_validate(payload.model_dump())
    return workflows.create_branch_step(workflow_id=workflow_id, branch_id=payload.branch_id, payload=values, db=db)


ACTIONS: dict[str, Action] = {
    "project.create": Action("Projects", "project", _create_agent_project, ProjectPlanCreate),
    "project.update": Action("Projects", "project", projects.update_project, s.ProjectUpdate, "project_id", _read_project),
    "project.transfer_owner": Action("Projects", "project", _transfer_project, TransferOwnership, "project_id", _read_project),
    "project.delete": Action("Projects", "project", projects.delete_project, target_arg="project_id", reader=_read_project, destructive=True),
    "workflow.create": Action("Workflows", "workflow", _create_agent_workflow, s.WorkflowCreate),
    "workflow.update": Action("Workflows", "workflow", workflows.update_workflow, s.WorkflowUpdate, "workflow_id", _read_workflow),
    "workflow.transfer_owner": Action("Workflows", "workflow", _transfer_workflow, TransferOwnership, "workflow_id", _read_workflow),
    "workflow.delete": Action("Workflows", "workflow", workflows.delete_workflow, target_arg="workflow_id", reader=_read_workflow, destructive=True),
    "workflow.publish": Action("Workflows", "workflow", workflows.publish_workflow, target_arg="workflow_id", reader=_read_workflow),
    "workflow.standardize": Action("Workflows", "workflow", workflows.standardize_workflow, s.WorkflowStandardizeRequest, "workflow_id", _read_workflow),
    "workflow.insert_standardized": Action("Workflows", "workflow", workflows.insert_standardized_workflow, s.WorkflowInsertStandardizedRequest, "workflow_id", _read_workflow),
    "workflow.add_step": Action("Workflows", "workflow", workflows.create_workflow_step, s.WorkflowStepCreate, "workflow_id", _read_workflow, created_child="step"),
    "workflow.update_step": Action("Workflows", "workflow", _workflow_step_update, StepUpdate, "workflow_id", _read_workflow),
    "workflow.delete_step": Action("Workflows", "workflow", _workflow_step_delete, StepTarget, "workflow_id", _read_workflow, destructive=True),
    "workflow.reorder_steps": Action("Workflows", "workflow", workflows.reorder_workflow_steps, s.WorkflowStepReorderRequest, "workflow_id", _read_workflow),
    "workflow.add_branch": Action("Workflows", "workflow", workflows.create_workflow_branch, s.WorkflowBranchCreate, "workflow_id", _read_workflow, created_child="branch"),
    "workflow.update_branch": Action("Workflows", "workflow", _workflow_branch_update, BranchUpdate, "workflow_id", _read_workflow),
    "workflow.delete_branch": Action("Workflows", "workflow", _workflow_branch_delete, BranchTarget, "workflow_id", _read_workflow, destructive=True),
    "workflow.add_branch_step": Action("Workflows", "workflow", _workflow_branch_step_create, BranchStepCreate, "workflow_id", _read_workflow, created_child="step"),
    "experiment.create": Action("Experiments", "experiment", experiments.create_experiment, s.ExperimentCreate),
    "experiment.instantiate": Action("Experiments", "experiment", experiments.instantiate_experiment, s.ExperimentInstantiateRequest),
    "experiment.append_note": Action("Experiments", "experiment", _append_experiment_note, AppendExperimentNote, "experiment_id", _read_experiment),
    "experiment.update": Action("Experiments", "experiment", experiments.update_experiment, s.ExperimentUpdate, "experiment_id", _read_experiment),
    "experiment.update_step": Action("Experiments", "experiment", _update_experiment_step, ExperimentStepChange, "experiment_id", _read_experiment),
    "lab_member.create": Action("Lab members", "lab_member", _member_create, lab_members.MemberCreate),
    "lab_member.update": Action("Lab members", "lab_member", _member_update, lab_members.MemberUpdate, "user_id", _read_member),
    **_nmr_action(nmr_domain, "sample", s.SampleCreate, domain_reads._sample, read_with_db=True),
    **_nmr_action(nmr_domain, "protein", s.ProteinCreate, domain_reads._protein, read_with_db=True),
    **_nmr_action(nmr_domain, "ligand", s.LigandCreate, domain_reads._ligand, read_with_db=False),
    **_nmr_action(nmr_domain, "residue", s.ResidueCreate, domain_reads._residue, read_with_db=False),
    **_nmr_action(nmr_spectral, "spectrum", s.SpectrumCreate, spectral_reads._spectrum, read_with_db=True),
    **_nmr_action(nmr_spectral, "peak", s.PeakCreate, spectral_reads._peak, read_with_db=True),
    **_nmr_action(nmr_spectral, "assignment", s.AssignmentCreate, spectral_reads._assignment, read_with_db=False),
    **_nmr_action(nmr_spectral, "shift", s.ChemicalShiftCreate, spectral_reads._shift, read_with_db=False),
}


def describe_actions(names: list[str]) -> list[dict]:
    if any(name not in ACTIONS for name in names):
        raise HTTPException(422, "Unknown action. Call describe_actions without names to list available actions.")
    return [
        {"action": name, "group": item.group, "target": item.target_arg, "destructive": item.destructive,
         **({"fields_schema": item.schema.model_json_schema()} if names and item.schema else {})}
        for name, item in ACTIONS.items()
        if (not names or name in names)
        and (COLLABORATION_ENABLED or (
            not name.startswith("lab_member.")
            and name not in {"project.transfer_owner", "workflow.transfer_owner"}
        ))
    ]


REFERENCE = re.compile(r"\$([a-zA-Z][a-zA-Z0-9_]*)(?:\.([a-zA-Z0-9_.]+))?")


def resolve(value, aliases: dict[str, dict]):
    if isinstance(value, list):
        return [resolve(item, aliases) for item in value]
    if isinstance(value, dict):
        return {key: resolve(item, aliases) for key, item in value.items()}
    match = REFERENCE.fullmatch(value) if isinstance(value, str) else None
    if not match:
        return value
    name, path = match.groups()
    try:
        result = aliases[name]
        for field in (path or "id").split("."):
            result = result[int(field)] if isinstance(result, list) else result[field]
        return result
    except (KeyError, IndexError, ValueError, TypeError) as error:
        raise HTTPException(422, f"Unresolved operation reference {value}") from error


def _validate_fields(schema, values):
    if schema is None:
        if values:
            raise HTTPException(422, "This action has no fields")
        return None
    unknown = values.keys() - schema.model_fields.keys()
    if unknown:
        raise HTTPException(422, f"Unknown fields: {', '.join(sorted(unknown))}")
    try:
        return schema.model_validate(values)
    except ValidationError as error:
        details = "; ".join(f"{'.'.join(map(str, item['loc']))}: {item['msg']}" for item in error.errors(include_input=False))
        raise HTTPException(422, details) from error


def _check_access(db, actor, name, action, target, before, fields):
    if action.resource == "project" and target:
        record = lab_access.project(db, actor, db.get(m.Project, target), edit=True)
        if (name == "project.delete" or "members" in fields) and record.owner_id != actor.id:
            raise HTTPException(403, "Only the project owner can delete the project or change its membership")
    if name == "project.delete":
        related_workflows = db.scalars(select(m.Workflow).where(m.Workflow.project_id == target)).all()
        related_experiments = db.scalars(select(m.Experiment).where(m.Experiment.project_id == target)).all()
        for record in related_workflows:
            lab_access.workflow(db, actor, record, edit=True)
        for record in related_experiments:
            lab_access.experiment(db, actor, record, edit=True)
        if any(db.scalar(select(entity.id).where(entity.project_id == target).limit(1)) for entity in (m.Sample, m.Protein, m.Ligand)):
            raise HTTPException(409, "The project has linked NMR data. Archive it or move its NMR records first.")
    if action.resource == "workflow" and target:
        record = lab_access.workflow(db, actor, db.get(m.Workflow, target), edit=True)
        if (name == "workflow.delete" or "members" in fields) and record.owner_id != actor.id:
            raise HTTPException(403, "Only the workflow owner can delete the workflow or change its membership")
    if action.resource == "experiment" and target:
        lab_access.experiment(db, actor, db.get(m.Experiment, target), edit=True)
    for project_id in {fields.get("project_id"), before.get("project_id") if before else None} - {None}:
        lab_access.project(db, actor, db.get(m.Project, project_id), edit="project_id" in fields and action.group != "NMR")
    for source_id in [*fields.get("workflow_ids", []), fields.get("standardized_workflow_id")]:
        if source_id:
            source = lab_access.workflow(db, actor, db.get(m.Workflow, source_id))
            if name == "workflow.insert_standardized" and (source.library_state != "published" or "standardized" not in source.tags):
                raise HTTPException(422, "Select a published standardized workflow")
    if any(fields.get(key) == value for key, value in (("visibility", "library"), ("library_state", "published"))) or name in {"workflow.standardize", "workflow.publish"}:
        if actor.role not in workflows.PUBLISHER_ROLES:
            raise HTTPException(403, "Current role cannot publish workflows")
    for entry in fields.get("members") or []:
        lab_access.member(db, actor, entry.user_id)
        if entry.role not in {"editor", "commenter", "viewer"}:
            raise HTTPException(422, "Membership roles must be editor, commenter, or viewer. Use ownership transfer for the owner role.")


def _public_values(record):
    if not isinstance(record, BaseModel):
        return None
    values = record.model_dump(mode="json")

    def sanitize(data):
        if isinstance(data, dict):
            return {key: sanitize(value) for key, value in data.items() if key not in {
                "local_path", "remote_url", "created_at", "updated_at",
            }}
        if isinstance(data, list):
            return [sanitize(value) for value in data]
        return data

    return sanitize(values)


def _workflow_children(record, kind):
    steps = record.get("steps", [])
    branches = [branch for step in steps for branch in step.get("branch_tracks", [])]
    return branches if kind == "branch" else [*steps, *(step for branch in branches for step in branch["steps"])]


def apply_operation(db: Session, actor: m.User, operation: Operation, aliases: dict[str, dict]) -> dict:
    if not COLLABORATION_ENABLED and (
        operation.action.startswith("lab_member.")
        or operation.action in {"project.transfer_owner", "workflow.transfer_owner"}
        or "members" in operation.fields
    ):
        raise HTTPException(404, "Collaboration is unavailable")
    action = ACTIONS.get(operation.action)
    if action is None:
        raise HTTPException(422, f"Unsupported action {operation.action}")
    target = resolve(operation.target, aliases)
    if (action.target_arg and not isinstance(target, str)) or (not action.target_arg and target is not None):
        raise HTTPException(422, "The action target does not match the action schema")
    if operation.alias in aliases:
        raise HTTPException(422, "The operation alias is already in use")
    before = _public_values(action.reader(db, actor, target)) if action.reader else None
    if operation.action == "project.delete":
        before["linked_workflows"] = [entry.title for entry in db.scalars(select(m.Workflow).where(m.Workflow.project_id == target))]
        before["linked_experiments"] = [entry.title for entry in db.scalars(select(m.Experiment).where(m.Experiment.project_id == target))]
    fields = resolve(operation.fields, aliases)
    if action.merge_fields and before:
        fields = {**{key: before[key] for key in action.schema.model_fields if key in before}, **fields}
    if operation.action in {"workflow.update_step", "experiment.update_step"}:
        if action.resource == "workflow":
            records = _workflow_children(before, "step")
        else:
            records = [step for run in before["workflow_runs"] if run["id"] == fields.get("workflow_run_id") for step in run["step_runs"]]
        current = next((item for item in records if item["id"] == fields.get("step_id", fields.get("step_run_id"))), None)
        if current is None:
            raise HTTPException(404, "The step does not belong to the selected record")
        fields = {**{key: current[key] for key in action.schema.model_fields if key in current}, **fields}
    payload = _validate_fields(action.schema, fields)
    supplied = {key: getattr(payload, key) for key in payload.model_fields_set} if payload else {}
    _check_access(db, actor, operation.action, action, target, before, supplied)
    arguments = {"db": db}
    if action.target_arg:
        arguments[action.target_arg] = target
    if payload is not None:
        arguments["payload"] = payload
    if action.group in {"Lab members", "NMR"}:
        arguments["actor"] = actor
    after = _public_values(action.handler(**arguments))
    if operation.action == "project.create" and payload.create_initial_workflow:
        after["initial_workflow"] = f"{after['title']} Experimental Workflow"
    selected = after
    if after and action.created_child:
        prior = {item["id"] for item in _workflow_children(before, action.created_child)}
        selected = next(item for item in _workflow_children(after, action.created_child) if item["id"] not in prior)
    if operation.alias:
        if selected is None:
            raise HTTPException(422, "This action does not return a record to reference")
        aliases[operation.alias] = selected
    return {
        "action": operation.action, "group": action.group, "resource": action.resource,
        "target": target, "result_id": after["id"] if after else None, "before": before, "after": after,
        "destructive": action.destructive, "explanation": operation.explanation, "source_notes": operation.source_notes,
    }


def read_record(db: Session, actor: m.User, resource: str, record_id: str) -> dict:
    action = next((item for item in ACTIONS.values() if item.resource == resource and item.reader is not None), None)
    if action is None:
        raise HTTPException(404, "Record type not found")
    return _public_values(action.reader(db, actor, record_id))
