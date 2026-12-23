import { useEffect, useMemo, useState } from "react";
import { CornerDownRight, Pencil, Plus, Trash2, X } from "lucide-react";
import ConfirmDialog from "../components/ConfirmDialog";
import WorkflowTypeNavigator from "../components/WorkflowTypeNavigator";
import {
  createMainWorkflowStep,
  createWorkflowBranchStep,
  createWorkflow,
  createProject,
  createWorkflowBranch,
  deleteWorkflow,
  deleteWorkflowBranch,
  deleteWorkflowStep,
  fetchProjects,
  fetchWorkflows,
  insertStandardizedWorkflow,
  standardizeWorkflow,
  updateWorkflowStep,
  type ProjectRecord,
  type WorkflowRecord,
} from "../api";
import type { BranchTrack, IOItem, Param, StepStatus, WorkflowStep } from "../types";

type AddTarget = { workflowId: string; afterStepId: string | null };
type BranchTarget = { workflowId: string; anchorStepId: string };
type BranchStepTarget = { workflowId: string; branchId: string; branchLabel: string };
type DeleteTarget =
  | { kind: "workflow"; workflowId: string; label: string }
  | { kind: "step"; workflowId: string; stepId: string; label: string }
  | { kind: "branch"; workflowId: string; branchId: string; label: string };

const statusClass: Record<StepStatus, string> = {
  complete: "text-brand-ink",
  running: "text-brand-ink",
  pending: "text-muted-foreground",
  error: "text-foreground",
};

function csv(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function blankStep(label: string, sublabel = ""): WorkflowStep {
  return {
    id: `draft-${Date.now()}`,
    index: 0,
    label,
    sublabel: sublabel || undefined,
    status: "pending",
    duration: "-",
    procedureMarkdown: "",
    inputs: [],
    parameters: [],
    outputs: [],
    notes: "",
  };
}

function emptyDraftStep(): WorkflowStep {
  return blankStep("", "");
}

function itemsToText(items: IOItem[]): string {
  return items.map((item) => [item.type, item.name, item.value ?? "", item.note ?? ""].join(" | ")).join("\n");
}

function paramsToText(params: Param[]): string {
  return params.map((param) => `${param.label} | ${param.value}`).join("\n");
}

function parseItems(text: string): IOItem[] {
  return text
    .split("\n")
    .map((line, index) => {
      const [type = "sample", name = "", value = "", note = ""] = line.split("|").map((part) => part.trim());
      if (!name) return null;
      return {
        id: `item-${index}-${name}`,
        type: type as IOItem["type"],
        name,
        value: value || undefined,
        note: note || undefined,
      };
    })
    .filter(Boolean) as IOItem[];
}

function parseParams(text: string): Param[] {
  return text
    .split("\n")
    .map((line, index) => {
      const [label = "", value = ""] = line.split("|").map((part) => part.trim());
      if (!label) return null;
      return { id: `param-${index}-${label}`, label, value };
    })
    .filter(Boolean) as Param[];
}

function StepDraftFields({
  step,
  inputs,
  outputs,
  params,
  onStepChange,
  onInputsChange,
  onOutputsChange,
  onParamsChange,
}: {
  step: WorkflowStep;
  inputs: string;
  outputs: string;
  params: string;
  onStepChange: (step: WorkflowStep) => void;
  onInputsChange: (value: string) => void;
  onOutputsChange: (value: string) => void;
  onParamsChange: (value: string) => void;
}) {
  return (
    <div className="space-y-3">
      <label className="block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
        Step name
        <input
          data-testid="step-label-input"
          className="mt-2 w-full rounded border border-[#007a6c] bg-secondary p-2 text-sm text-foreground"
          value={step.label}
          onChange={(event) => onStepChange({ ...step, label: event.target.value })}
        />
      </label>
      <label className="block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
        Sublabel
        <input
          data-testid="step-sublabel-input"
          className="mt-2 w-full rounded border border-border bg-secondary p-2 text-sm text-foreground"
          value={step.sublabel ?? ""}
          onChange={(event) => onStepChange({ ...step, sublabel: event.target.value })}
          placeholder="Technique, condition, or short context"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
          Status
          <select
            data-testid="step-status-input"
            className="mt-2 w-full rounded border border-border bg-secondary p-2 text-sm text-foreground"
            value={step.status}
            onChange={(event) => onStepChange({ ...step, status: event.target.value as StepStatus })}
          >
            <option value="pending">pending</option>
            <option value="running">running</option>
            <option value="complete">complete</option>
            <option value="error">error</option>
          </select>
        </label>
        <label className="block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
          Duration
          <input
            data-testid="step-duration-input"
            className="mt-2 w-full rounded border border-border bg-secondary p-2 text-sm text-foreground"
            value={step.duration ?? ""}
            onChange={(event) => onStepChange({ ...step, duration: event.target.value })}
            placeholder="45 min, overnight, 2 hr"
          />
        </label>
      </div>
      <label className="block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
        Procedure
        <textarea
          data-testid="step-procedure-input"
          className="mt-2 min-h-[90px] w-full rounded border border-border bg-secondary p-2 text-sm text-foreground"
          value={step.procedureMarkdown ?? ""}
          onChange={(event) => onStepChange({ ...step, procedureMarkdown: event.target.value })}
          placeholder="Write the exact procedure for this step."
        />
      </label>
      <label className="block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
        Inputs
        <textarea
          data-testid="step-inputs-input"
          className="mt-2 min-h-[80px] w-full rounded border border-border bg-secondary p-2 text-xs text-foreground"
          value={inputs}
          onChange={(event) => onInputsChange(event.target.value)}
          placeholder="type | name | value | note"
        />
      </label>
      <label className="block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
        Parameters
        <textarea
          data-testid="step-parameters-input"
          className="mt-2 min-h-[70px] w-full rounded border border-border bg-secondary p-2 text-xs text-foreground"
          value={params}
          onChange={(event) => onParamsChange(event.target.value)}
          placeholder="label | value"
        />
      </label>
      <label className="block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
        Outputs
        <textarea
          data-testid="step-outputs-input"
          className="mt-2 min-h-[80px] w-full rounded border border-border bg-secondary p-2 text-xs text-foreground"
          value={outputs}
          onChange={(event) => onOutputsChange(event.target.value)}
          placeholder="type | name | value | note"
        />
      </label>
      <label className="block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
        Notes
        <textarea
          data-testid="step-notes-input"
          className="mt-2 min-h-[70px] w-full rounded border border-border bg-secondary p-2 text-sm text-foreground"
          value={step.notes ?? ""}
          onChange={(event) => onStepChange({ ...step, notes: event.target.value })}
          placeholder="Expected vs actual outcome, observations, decisions."
        />
      </label>
    </div>
  );
}

function ItemList({ title, items }: { title: string; items: IOItem[] }) {
  return (
    <div>
      <div className="mb-3 border-b border-border pb-2 text-[14px] font-bold uppercase tracking-[0.22em] text-muted-foreground">
        {title}
      </div>
      <div className="space-y-3">
        {items.length === 0 ? <p className="text-xs text-muted-foreground">No entries yet.</p> : null}
        {items.map((item) => (
          <div key={item.id} className="relative pl-4 text-sm">
            <span className="absolute left-0 top-1.5 h-2 w-2 rounded-full bg-[#00c9a7]" />
            <div className="font-bold text-foreground">
              {item.name} {item.value ? <span className="text-brand-ink">{item.value}</span> : null}
            </div>
            <div className="mt-0.5 text-[14px] uppercase tracking-[0.18em] text-muted-foreground">{item.type}</div>
            {item.note ? <div className="mt-1 text-xs italic text-muted-foreground">{item.note}</div> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function StepDetail({ step }: { step: WorkflowStep }) {
  return (
    <div className="mx-8 mb-4 rounded border border-border bg-background p-5">
      <div className="mb-4 text-[14px] font-bold uppercase tracking-[0.28em] text-muted-foreground">
        Inner schematic - Step {String(step.index).padStart(2, "0")} / {step.label}
      </div>
      {step.procedureMarkdown ? (
        <div className="mb-5 rounded border border-border bg-card p-3 text-xs leading-relaxed text-muted-foreground">
          <div className="mb-1 text-[14px] uppercase tracking-[0.2em] text-muted-foreground">Procedure</div>
          {step.procedureMarkdown}
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_160px_1fr]">
        <ItemList title="Inputs" items={step.inputs} />
        <div className="flex flex-col items-center justify-center gap-3 text-brand-ink">
          <div>-&gt;</div>
          <div className="w-full rounded border border-[#007a6c] bg-card p-4 text-center">
            <div className="text-[14px] uppercase tracking-[0.2em] text-muted-foreground">Process</div>
            <div className="mt-2 text-sm font-bold text-brand-ink">{step.label}</div>
            <div className="mt-3 border-t border-[#1b403d] pt-3 text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
              Duration
            </div>
            <div className="text-sm text-foreground">{step.duration || "-"}</div>
          </div>
          <div>-&gt;</div>
        </div>
        <ItemList title="Outputs" items={step.outputs} />
      </div>
      {step.parameters.length ? (
        <div className="mt-5 border-t border-border pt-4">
          <div className="mb-2 text-[14px] uppercase tracking-[0.2em] text-muted-foreground">Parameters</div>
          <div className="flex flex-wrap gap-2">
            {step.parameters.map((param) => (
              <span key={param.id} className="rounded border border-border bg-secondary px-2 py-1 text-[15px] text-muted-foreground">
                {param.label}: <b className="text-foreground">{param.value}</b>
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {step.notes ? <div className="mt-4 border-t border-border pt-4 text-xs text-muted-foreground">{step.notes}</div> : null}
    </div>
  );
}

function StepCard({
  step,
  expanded,
  onToggle,
  onAdd,
  onBranch,
  onEdit,
  onDelete,
  onAddBranchStep,
  onEditBranchStep,
  onDeleteBranchStep,
  onDeleteBranch,
}: {
  step: WorkflowStep;
  expanded: boolean;
  onToggle: () => void;
  onAdd: () => void;
  onBranch: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onAddBranchStep: (branch: BranchTrack) => void;
  onEditBranchStep: (branchStep: WorkflowStep) => void;
  onDeleteBranchStep: (branchStep: WorkflowStep) => void;
  onDeleteBranch: (branch: BranchTrack) => void;
}) {
  return (
    <div className="group relative">
      <div className="absolute -left-3 top-1/2 hidden -translate-y-1/2 flex-col gap-1 group-hover:flex">
        <button className="rounded border border-[#00c9a7]/50 bg-card p-1 text-brand-ink" title="Add step" onClick={onAdd}>
          <Plus size={13} />
        </button>
        <button className="rounded border border-[#b88700]/50 bg-secondary p-1 text-brand-ink" title="Diverge branch" onClick={onBranch}>
          <CornerDownRight size={13} />
        </button>
      </div>
      <div
        data-testid={`workflow-step-${step.id}`}
        className={`flex cursor-pointer items-center gap-4 rounded border bg-background px-4 py-4 ${
          expanded ? "border-[#007a6c] bg-secondary" : "border-border"
        }`}
        onClick={onToggle}
      >
        <span className="text-xs text-muted-foreground">{String(step.index).padStart(2, "0")}</span>
        <span className="h-2 w-2 rounded-full bg-[#00c9a7]" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-foreground">
            {step.label} {step.sublabel ? <span className="font-normal text-muted-foreground">{step.sublabel}</span> : null}
            <span className={`ml-2 text-[14px] uppercase ${statusClass[step.status]}`}>{step.status}</span>
          </div>
          <div className="text-xs text-muted-foreground">{step.duration || "-"}</div>
        </div>
        <div className="hidden gap-2 group-hover:flex" onClick={(event) => event.stopPropagation()}>
          <button className="text-muted-foreground hover:text-brand-ink" title="Edit step" onClick={onEdit}>
            <Pencil size={14} />
          </button>
          <button className="text-muted-foreground hover:text-foreground" title="Delete step" onClick={onDelete}>
            <Trash2 size={14} />
          </button>
        </div>
        <span className="text-muted-foreground">{expanded ? "v" : ">"}</span>
      </div>
      {expanded ? <StepDetail step={step} /> : null}
      {expanded && step.branchTracks?.length ? (
        <div className="ml-8 space-y-3 border-l border-[#9b7500] pl-4">
          {step.branchTracks.map((branch) => (
            <div key={branch.id} className="rounded border border-[#4d3a00] bg-secondary p-3">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-brand-ink">
                <span>Branch: {branch.label}</span>
                <div className="flex items-center gap-3">
                  <button className="text-brand-ink" onClick={() => onAddBranchStep(branch)}>
                    + Add branch step
                  </button>
                  <button className="text-foreground" onClick={() => onDeleteBranch(branch)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
              {branch.steps.length ? (
                <div className="space-y-2">
                  {branch.steps.map((branchStep) => (
                    <div key={branchStep.id} data-testid={`workflow-branch-step-${branchStep.id}`} className="group/branch flex items-center gap-3 rounded border border-border bg-background px-3 py-2 text-xs text-foreground">
                      <button className="min-w-0 flex-1 text-left" onClick={() => onEditBranchStep(branchStep)}>
                        {branchStep.label}
                        {branchStep.duration ? <span className="ml-2 text-muted-foreground">{branchStep.duration}</span> : null}
                      </button>
                      <button className="hidden text-foreground group-hover/branch:block" onClick={() => onDeleteBranchStep(branchStep)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded border border-dashed border-[#3a2d07] p-3 text-center text-xs text-muted-foreground">No steps yet.</div>
              )}
              <div className="mt-2 text-center text-[14px] text-muted-foreground">returns to main flow</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function WorkflowColumn({
  workflow,
  expanded,
  onToggle,
  onAdd,
  onBranch,
  onEdit,
  onAddBranchStep,
  onDeleteStep,
  onDeleteBranchStep,
  onDeleteBranch,
  onDeleteWorkflow,
  onStandardize,
}: {
  workflow: WorkflowRecord;
  expanded: Set<string>;
  onToggle: (stepId: string) => void;
  onAdd: (target: AddTarget) => void;
  onBranch: (target: BranchTarget) => void;
  onEdit: (workflow: WorkflowRecord, step: WorkflowStep) => void;
  onAddBranchStep: (target: BranchStepTarget) => void;
  onDeleteStep: (target: DeleteTarget) => void;
  onDeleteBranchStep: (target: DeleteTarget) => void;
  onDeleteBranch: (target: DeleteTarget) => void;
  onDeleteWorkflow: (target: DeleteTarget) => void;
  onStandardize: (workflow: WorkflowRecord) => void;
}) {
  const done = workflow.steps.filter((step) => step.status === "complete").length;
  const percent = workflow.steps.length ? Math.round((done / workflow.steps.length) * 100) : 0;
  return (
    <section className="space-y-3">
      <div className="rounded border border-border bg-background p-4">
        <div className="text-[14px] uppercase tracking-[0.3em] text-muted-foreground">Experimental workflow</div>
        <div className="mt-2 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-foreground">{workflow.title}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{workflow.description}</p>
          </div>
          <div className="text-right text-xs text-muted-foreground">
            {done}/{workflow.steps.length} done
            <div className="mt-1 text-brand-ink">{percent}%</div>
          </div>
        </div>
        <div className="mt-4 h-1 rounded bg-secondary">
          <div className="h-1 rounded bg-[#00c9a7]" style={{ width: `${percent}%` }} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button data-testid={`workflow-add-step-${workflow.id}`} className="rounded border border-[#00c9a7]/50 px-3 py-2 text-[14px] font-bold uppercase text-brand-ink" onClick={() => onAdd({ workflowId: workflow.id, afterStepId: null })}>
            + Add step
          </button>
          <button data-testid={`workflow-standardize-${workflow.id}`} className="rounded border border-[#00c9a7]/50 px-3 py-2 text-[14px] font-bold uppercase text-brand-ink" onClick={() => onStandardize(workflow)}>
            Standardize
          </button>
          <button className="rounded border border-[#ff6b6b]/40 px-3 py-2 text-[14px] font-bold uppercase text-foreground" onClick={() => onDeleteWorkflow({ kind: "workflow", workflowId: workflow.id, label: workflow.title })}>
            Delete workflow
          </button>
        </div>
      </div>
      {workflow.steps.map((step) => (
        <StepCard
          key={step.id}
          step={step}
          expanded={expanded.has(step.id)}
          onToggle={() => onToggle(step.id)}
          onAdd={() => onAdd({ workflowId: workflow.id, afterStepId: step.id })}
          onBranch={() => onBranch({ workflowId: workflow.id, anchorStepId: step.id })}
          onEdit={() => onEdit(workflow, step)}
          onDelete={() => onDeleteStep({ kind: "step", workflowId: workflow.id, stepId: step.id, label: step.label })}
          onAddBranchStep={(branch) => onAddBranchStep({ workflowId: workflow.id, branchId: branch.id, branchLabel: branch.label })}
          onEditBranchStep={(branchStep) => onEdit(workflow, branchStep)}
          onDeleteBranchStep={(branchStep) => onDeleteBranchStep({ kind: "step", workflowId: workflow.id, stepId: branchStep.id, label: branchStep.label })}
          onDeleteBranch={(branch) => onDeleteBranch({ kind: "branch", workflowId: workflow.id, branchId: branch.id, label: branch.label })}
        />
      ))}
      {workflow.steps.length === 0 ? (
        <button className="w-full rounded border border-dashed border-border bg-background p-8 text-sm text-muted-foreground" onClick={() => onAdd({ workflowId: workflow.id, afterStepId: null })}>
          Blank workflow - add the first step.
        </button>
      ) : null}
    </section>
  );
}

function AddStepModal({
  target,
  standardized,
  onClose,
  onSubmit,
}: {
  target: AddTarget | null;
  standardized: WorkflowRecord[];
  onClose: () => void;
  onSubmit: (target: AddTarget, payload: { source: "manual" | "standardized"; step: WorkflowStep; standardizedWorkflowId: string }) => void;
}) {
  const [source, setSource] = useState<"manual" | "standardized">("manual");
  const [step, setStep] = useState<WorkflowStep>(() => emptyDraftStep());
  const [inputs, setInputs] = useState("");
  const [outputs, setOutputs] = useState("");
  const [params, setParams] = useState("");
  const [standardizedWorkflowId, setStandardizedWorkflowId] = useState("");

  useEffect(() => {
    if (target) {
      setSource("manual");
      setStep(emptyDraftStep());
      setInputs("");
      setOutputs("");
      setParams("");
      setStandardizedWorkflowId(standardized[0]?.id ?? "");
    }
  }, [target, standardized]);

  if (!target) return null;
  return (
    <div data-testid="add-step-modal" className="fixed inset-0 z-50 grid place-items-center bg-black/70">
      <div className="max-h-[86vh] w-[560px] overflow-y-auto rounded border border-border bg-background p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold uppercase tracking-[0.12em] text-foreground">Add new step</h3>
          <button onClick={onClose}><X size={16} /></button>
        </div>
        <label className="mb-3 block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
          Source
          <select data-testid="add-step-source" className="mt-2 w-full rounded border border-border bg-secondary p-2 text-sm text-foreground" value={source} onChange={(event) => setSource(event.target.value as "manual" | "standardized")}>
            <option value="manual">Manual step</option>
            <option value="standardized">Standardized workflow</option>
          </select>
        </label>
        {source === "standardized" ? (
          <label className="mb-3 block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">
            Standardized workflow
            <select data-testid="add-step-standardized-workflow" className="mt-2 w-full rounded border border-border bg-secondary p-2 text-sm text-foreground" value={standardizedWorkflowId} onChange={(event) => setStandardizedWorkflowId(event.target.value)}>
              {standardized.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.title}</option>)}
            </select>
          </label>
        ) : (
          <StepDraftFields
            step={step}
            inputs={inputs}
            outputs={outputs}
            params={params}
            onStepChange={setStep}
            onInputsChange={setInputs}
            onOutputsChange={setOutputs}
            onParamsChange={setParams}
          />
        )}
        <div className="mt-4 flex gap-2">
          <button className="flex-1 rounded border border-border py-2 text-xs uppercase text-muted-foreground" onClick={onClose}>Cancel</button>
          <button className="flex-1 rounded bg-[#00c9a7] py-2 text-xs font-bold uppercase text-[#080c12]" onClick={() => onSubmit(target, {
            source,
            step: {
              ...step,
              label: step.label.trim(),
              sublabel: step.sublabel?.trim() || undefined,
              inputs: parseItems(inputs),
              outputs: parseItems(outputs),
              parameters: parseParams(params),
            },
            standardizedWorkflowId,
          })}>
            Insert step
          </button>
        </div>
      </div>
    </div>
  );
}

function AddBranchStepModal({
  target,
  onClose,
  onSubmit,
}: {
  target: BranchStepTarget | null;
  onClose: () => void;
  onSubmit: (target: BranchStepTarget, step: WorkflowStep) => void;
}) {
  const [step, setStep] = useState<WorkflowStep>(() => emptyDraftStep());
  const [inputs, setInputs] = useState("");
  const [outputs, setOutputs] = useState("");
  const [params, setParams] = useState("");

  useEffect(() => {
    if (target) {
      setStep(emptyDraftStep());
      setInputs("");
      setOutputs("");
      setParams("");
    }
  }, [target]);

  if (!target) return null;
  return (
    <div data-testid="add-branch-step-modal" className="fixed inset-0 z-50 grid place-items-center bg-black/70">
      <div className="max-h-[86vh] w-[560px] overflow-y-auto rounded border border-[#4d3a00] bg-background p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-[0.12em] text-foreground">Add branch step</h3>
            <p className="mt-1 text-xs text-muted-foreground">{target.branchLabel}</p>
          </div>
          <button onClick={onClose}><X size={16} /></button>
        </div>
        <StepDraftFields
          step={step}
          inputs={inputs}
          outputs={outputs}
          params={params}
          onStepChange={setStep}
          onInputsChange={setInputs}
          onOutputsChange={setOutputs}
          onParamsChange={setParams}
        />
        <div className="mt-4 flex gap-2">
          <button className="flex-1 rounded border border-border py-2 text-xs uppercase text-muted-foreground" onClick={onClose}>Cancel</button>
          <button className="flex-1 rounded bg-[#9b7500] py-2 text-xs font-bold uppercase text-[#080c12]" onClick={() => onSubmit(target, {
            ...step,
            label: step.label.trim(),
            sublabel: step.sublabel?.trim() || undefined,
            inputs: parseItems(inputs),
            outputs: parseItems(outputs),
            parameters: parseParams(params),
          })}>
            Add branch step
          </button>
        </div>
      </div>
    </div>
  );
}

function BranchModal({
  target,
  standardized,
  onClose,
  onSubmit,
}: {
  target: BranchTarget | null;
  standardized: WorkflowRecord[];
  onClose: () => void;
  onSubmit: (target: BranchTarget, payload: { source: "manual" | "standardized"; label: string; standardizedWorkflowId: string }) => void;
}) {
  const [source, setSource] = useState<"manual" | "standardized">("manual");
  const [label, setLabel] = useState("");
  const [standardizedWorkflowId, setStandardizedWorkflowId] = useState("");
  useEffect(() => {
    if (target) {
      setSource("manual");
      setLabel("");
      setStandardizedWorkflowId(standardized[0]?.id ?? "");
    }
  }, [target, standardized]);
  if (!target) return null;
  return (
    <div data-testid="branch-modal" className="fixed inset-0 z-50 grid place-items-center bg-black/70">
      <div className="w-[440px] rounded border border-border bg-background p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold uppercase tracking-[0.12em] text-foreground">Diverge branch</h3>
          <button onClick={onClose}><X size={16} /></button>
        </div>
        <label className="mb-3 block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">Source
          <select data-testid="branch-source" className="mt-2 w-full rounded border border-border bg-secondary p-2 text-sm text-foreground" value={source} onChange={(event) => setSource(event.target.value as "manual" | "standardized")}>
            <option value="manual">Manual branch</option>
            <option value="standardized">Standardized workflow</option>
          </select>
        </label>
        <label className="mb-3 block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">Branch label
          <input className="mt-2 w-full rounded border border-[#b88700] bg-secondary p-2 text-sm text-foreground" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Troubleshooting branch" />
        </label>
        {source === "standardized" ? (
          <label className="mb-3 block text-[14px] uppercase tracking-[0.2em] text-muted-foreground">Standardized workflow
            <select data-testid="branch-standardized-workflow" className="mt-2 w-full rounded border border-border bg-secondary p-2 text-sm text-foreground" value={standardizedWorkflowId} onChange={(event) => setStandardizedWorkflowId(event.target.value)}>
              {standardized.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.title}</option>)}
            </select>
          </label>
        ) : null}
        <div className="mt-4 flex gap-2">
          <button className="flex-1 rounded border border-border py-2 text-xs uppercase text-muted-foreground" onClick={onClose}>Cancel</button>
          <button className="flex-1 rounded bg-[#9b7500] py-2 text-xs font-bold uppercase text-[#080c12]" onClick={() => onSubmit(target, { source, label, standardizedWorkflowId })}>
            Create branch
          </button>
        </div>
      </div>
    </div>
  );
}

function EditStepModal({
  editing,
  onClose,
  onSave,
}: {
  editing: { workflow: WorkflowRecord; step: WorkflowStep } | null;
  onClose: () => void;
  onSave: (workflowId: string, step: WorkflowStep) => void;
}) {
  const [step, setStep] = useState<WorkflowStep | null>(null);
  const [inputs, setInputs] = useState("");
  const [outputs, setOutputs] = useState("");
  const [params, setParams] = useState("");
  useEffect(() => {
    if (editing) {
      setStep({ ...editing.step });
      setInputs(itemsToText(editing.step.inputs));
      setOutputs(itemsToText(editing.step.outputs));
      setParams(paramsToText(editing.step.parameters));
    }
  }, [editing]);
  if (!editing || !step) return null;
  return (
    <div className="fixed inset-y-0 right-0 z-50 w-[480px] border-l border-border bg-background p-5 shadow-2xl">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-bold uppercase tracking-[0.12em] text-foreground">Edit step</h3>
        <button onClick={onClose}><X size={16} /></button>
      </div>
      <div className="space-y-3 overflow-y-auto pb-20">
        <input aria-label="Edit step name" className="w-full rounded border border-[#007a6c] bg-secondary p-2 text-sm text-foreground" value={step.label} onChange={(event) => setStep({ ...step, label: event.target.value })} />
        <input className="w-full rounded border border-border bg-secondary p-2 text-sm text-foreground" value={step.sublabel ?? ""} onChange={(event) => setStep({ ...step, sublabel: event.target.value })} placeholder="Sublabel" />
        <div className="grid grid-cols-2 gap-2">
          <select className="rounded border border-border bg-secondary p-2 text-sm text-foreground" value={step.status} onChange={(event) => setStep({ ...step, status: event.target.value as StepStatus })}>
            <option value="pending">pending</option>
            <option value="running">running</option>
            <option value="complete">complete</option>
            <option value="error">error</option>
          </select>
          <input className="rounded border border-border bg-secondary p-2 text-sm text-foreground" value={step.duration ?? ""} onChange={(event) => setStep({ ...step, duration: event.target.value })} placeholder="Duration" />
        </div>
        <textarea className="min-h-[90px] w-full rounded border border-border bg-secondary p-2 text-sm text-foreground" value={step.procedureMarkdown ?? ""} onChange={(event) => setStep({ ...step, procedureMarkdown: event.target.value })} placeholder="Procedure" />
        <textarea className="min-h-[100px] w-full rounded border border-border bg-secondary p-2 text-xs text-foreground" value={inputs} onChange={(event) => setInputs(event.target.value)} placeholder="Inputs: type | name | value | note" />
        <textarea className="min-h-[80px] w-full rounded border border-border bg-secondary p-2 text-xs text-foreground" value={params} onChange={(event) => setParams(event.target.value)} placeholder="Parameters: label | value" />
        <textarea className="min-h-[100px] w-full rounded border border-border bg-secondary p-2 text-xs text-foreground" value={outputs} onChange={(event) => setOutputs(event.target.value)} placeholder="Outputs: type | name | value | note" />
        <textarea className="min-h-[80px] w-full rounded border border-border bg-secondary p-2 text-sm text-foreground" value={step.notes ?? ""} onChange={(event) => setStep({ ...step, notes: event.target.value })} placeholder="Notes" />
      </div>
      <div className="absolute bottom-0 left-0 right-0 flex gap-2 border-t border-border bg-background p-5">
        <button className="flex-1 rounded border border-border py-2 text-xs uppercase text-muted-foreground" onClick={onClose}>Cancel</button>
        <button className="flex-1 rounded bg-[#00c9a7] py-2 text-xs font-bold uppercase text-[#080c12]" onClick={() => onSave(editing.workflow.id, { ...step, inputs: parseItems(inputs), outputs: parseItems(outputs), parameters: parseParams(params) })}>
          Save step
        </button>
      </div>
    </div>
  );
}

function StandardizeModal({
  workflow,
  onClose,
  onSubmit,
}: {
  workflow: WorkflowRecord | null;
  onClose: () => void;
  onSubmit: (workflow: WorkflowRecord, title: string, description: string, tags: string[]) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  useEffect(() => {
    if (workflow) {
      setTitle(`${workflow.title} Standard`);
      setDescription(workflow.description);
      setTags("standardized");
    }
  }, [workflow]);
  if (!workflow) return null;
  return (
    <div data-testid="standardize-modal" className="fixed inset-0 z-50 grid place-items-center bg-black/70">
      <div className="w-[480px] rounded border border-border bg-background p-5">
        <h3 className="mb-4 text-sm font-bold uppercase tracking-[0.12em] text-foreground">Standardize workflow</h3>
        <input className="mb-3 w-full rounded border border-[#007a6c] bg-secondary p-2 text-sm text-foreground" value={title} onChange={(event) => setTitle(event.target.value)} />
        <textarea className="mb-3 min-h-[90px] w-full rounded border border-border bg-secondary p-2 text-sm text-foreground" value={description} onChange={(event) => setDescription(event.target.value)} />
        <input className="w-full rounded border border-border bg-secondary p-2 text-sm text-foreground" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="tags, comma, separated" />
        <div className="mt-4 flex gap-2">
          <button className="flex-1 rounded border border-border py-2 text-xs uppercase text-muted-foreground" onClick={onClose}>Cancel</button>
          <button className="flex-1 rounded bg-[#00c9a7] py-2 text-xs font-bold uppercase text-[#080c12]" onClick={() => onSubmit(workflow, title, description, csv(tags))}>
            Save standard
          </button>
        </div>
      </div>
    </div>
  );
}

export default function WorkflowPage() {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowRecord[]>([]);
  const [standardized, setStandardized] = useState<WorkflowRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [addTarget, setAddTarget] = useState<AddTarget | null>(null);
  const [branchTarget, setBranchTarget] = useState<BranchTarget | null>(null);
  const [branchStepTarget, setBranchStepTarget] = useState<BranchStepTarget | null>(null);
  const [editing, setEditing] = useState<{ workflow: WorkflowRecord; step: WorkflowStep } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [standardizeTarget, setStandardizeTarget] = useState<WorkflowRecord | null>(null);
  const [typeCreateOpen, setTypeCreateOpen] = useState(false);
  const [batchCreateOpen, setBatchCreateOpen] = useState(false);

  async function saveChange(action: () => Promise<void>) {
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the workflow change.");
    }
  }

  async function loadData() {
    try {
      setError("");
      const [nextProjects, nextWorkflows, nextStandardized] = await Promise.all([
        fetchProjects(),
        fetchWorkflows({ tag: "experimental" }),
        fetchWorkflows({ tag: "standardized", libraryState: "published", visibility: "library" }),
      ]);
      setProjects(nextProjects);
      setWorkflows(nextWorkflows);
      setStandardized(nextStandardized);
      setSelectedProjectId((current) => current || nextProjects[0]?.id || "");
      setSelectedWorkflowId((current) => current || nextWorkflows.find((workflow) => workflow.projectId === (nextProjects[0]?.id ?? ""))?.id || null);
    } catch (event) {
      setError(event instanceof Error ? event.message : "Failed to load workflows");
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const selectedWorkflows = useMemo(
    () => workflows.filter((workflow) => workflow.projectId === selectedProjectId),
    [workflows, selectedProjectId],
  );
  const selectedWorkflow = selectedWorkflows.find((workflow) => workflow.id === selectedWorkflowId) ?? selectedWorkflows[0] ?? null;

  function selectProject(projectId: string) {
    setSelectedProjectId(projectId);
    setSelectedWorkflowId(workflows.find((workflow) => workflow.projectId === projectId)?.id ?? null);
  }

  async function ensureWorkflow(project: ProjectRecord) {
    const workflow = await createWorkflow({
      title: `${project.title} Experimental Workflow`,
      description: `Editable experimental workflow for ${project.title}.`,
      projectId: project.id,
      visibility: "private",
      libraryState: "draft",
      tags: ["experimental", ...project.tags],
    });
    setWorkflows((current) => [...current, workflow]);
    setSelectedWorkflowId(workflow.id);
    setAddTarget({ workflowId: workflow.id, afterStepId: null });
  }

  async function startBlankWorkflow(project: ProjectRecord) {
    const existingBlankWorkflow = selectedWorkflows.find((workflow) => workflow.steps.length === 0);
    if (existingBlankWorkflow) {
      setAddTarget({ workflowId: existingBlankWorkflow.id, afterStepId: null });
      return;
    }
    await ensureWorkflow(project);
  }

  async function replaceWorkflowSteps(workflowId: string, steps: WorkflowStep[]) {
    setWorkflows((current) => current.map((workflow) => (workflow.id === workflowId ? { ...workflow, steps } : workflow)));
  }

  async function handleAdd(target: AddTarget, payload: { source: "manual" | "standardized"; step: WorkflowStep; standardizedWorkflowId: string }) {
    let changed = false;
    if (payload.source === "standardized") {
      const steps = await insertStandardizedWorkflow(target.workflowId, {
        standardizedWorkflowId: payload.standardizedWorkflowId,
        afterStepId: target.afterStepId,
      });
      await replaceWorkflowSteps(target.workflowId, steps);
      changed = true;
    } else if (payload.step.label.trim()) {
      const steps = await createMainWorkflowStep(target.workflowId, target.afterStepId, payload.step);
      await replaceWorkflowSteps(target.workflowId, steps);
      changed = true;
    }
    if (changed) await loadData();
    setAddTarget(null);
  }

  async function handleAddBranchStep(target: BranchStepTarget, step: WorkflowStep) {
    if (!step.label.trim()) return;
    const steps = await createWorkflowBranchStep(target.workflowId, target.branchId, step);
    await replaceWorkflowSteps(target.workflowId, steps);
    await loadData();
    setBranchStepTarget(null);
  }

  async function handleBranch(target: BranchTarget, payload: { source: "manual" | "standardized"; label: string; standardizedWorkflowId: string }) {
    const label = payload.label.trim() || "Troubleshooting branch";
    const steps =
      payload.source === "standardized"
        ? await insertStandardizedWorkflow(target.workflowId, {
            standardizedWorkflowId: payload.standardizedWorkflowId,
            anchorStepId: target.anchorStepId,
            branchLabel: label,
          })
        : await createWorkflowBranch(target.workflowId, target.anchorStepId, label);
    await replaceWorkflowSteps(target.workflowId, steps);
    setExpanded((current) => new Set(current).add(target.anchorStepId));
    await loadData();
    setBranchTarget(null);
  }

  async function handleSaveStep(workflowId: string, step: WorkflowStep) {
    const steps = await updateWorkflowStep(workflowId, step);
    await replaceWorkflowSteps(workflowId, steps);
    setEditing(null);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    if (deleteTarget.kind === "workflow") {
      await deleteWorkflow(deleteTarget.workflowId);
      const remaining = workflows.filter((workflow) => workflow.id !== deleteTarget.workflowId);
      setWorkflows(remaining);
      setSelectedWorkflowId(remaining.find((workflow) => workflow.projectId === selectedProjectId)?.id ?? null);
    }
    if (deleteTarget.kind === "step") {
      const steps = await deleteWorkflowStep(deleteTarget.workflowId, deleteTarget.stepId);
      await replaceWorkflowSteps(deleteTarget.workflowId, steps);
    }
    if (deleteTarget.kind === "branch") {
      const steps = await deleteWorkflowBranch(deleteTarget.workflowId, deleteTarget.branchId);
      await replaceWorkflowSteps(deleteTarget.workflowId, steps);
    }
    setDeleteTarget(null);
  }

  async function handleStandardize(workflow: WorkflowRecord, title: string, description: string, tags: string[]) {
    const created = await standardizeWorkflow(workflow.id, { title, description, tags });
    setStandardized((current) => [created, ...current]);
    setStandardizeTarget(null);
  }

  async function createType(payload: { title: string; code: string; description: string }) {
    const project = await createProject({ title: payload.title, code: payload.code, description: payload.description, tags: [payload.title.toLowerCase()] });
    setProjects((current) => [project, ...current]);
    setSelectedProjectId(project.id);
    await loadData();
    setTypeCreateOpen(false);
  }

  async function createBatch(payload: { title: string; standardizedWorkflowId: string }) {
    if (!selectedProject) return;
    const workflow = await createWorkflow({ title: payload.title || `${selectedProject.title} Batch ${selectedWorkflows.length + 1}`, description: `Experimental batch for ${selectedProject.title}.`, projectId: selectedProject.id, visibility: "private", libraryState: "draft", tags: ["experimental", ...selectedProject.tags] });
    let created = workflow;
    if (payload.standardizedWorkflowId) {
      const steps = await insertStandardizedWorkflow(workflow.id, { standardizedWorkflowId: payload.standardizedWorkflowId });
      created = { ...workflow, steps };
    }
    setWorkflows((current) => [...current, created]);
    setSelectedWorkflowId(created.id);
    setBatchCreateOpen(false);
  }

  return (
    <main className="min-h-screen bg-background p-8 font-mono text-foreground">
      <div className="mx-auto max-w-[1500px]">
        <div className="mb-6 text-[14px] uppercase tracking-[0.3em] text-muted-foreground">Workflow / experimental workflows</div>
        <WorkflowTypeNavigator projects={projects.filter((project) => project.id !== "project-shared-methods")} workflows={workflows} selectedProjectId={selectedProjectId} selectedWorkflowId={selectedWorkflow?.id ?? null} onSelectProject={selectProject} onSelectWorkflow={setSelectedWorkflowId} onCreateType={() => setTypeCreateOpen(true)} onCreateBatch={() => setBatchCreateOpen(true)} />
        <div className="mb-8 flex items-start justify-between">
          <div>
            <div className="text-[14px] uppercase tracking-[0.3em] text-muted-foreground">Workflow schematic</div>
            <h1 className="mt-2 text-2xl font-bold">{selectedProject?.title ?? "Experimental Workflows"}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{selectedProject?.description ?? "Select a project to edit its workflow."}</p>
          </div>
          {selectedProject && selectedWorkflow && selectedWorkflow.steps.length === 0 ? (
            <button className="rounded bg-[#00c9a7] px-4 py-3 text-xs font-bold uppercase text-[#080c12]" onClick={() => void saveChange(() => startBlankWorkflow(selectedProject))}>
              Create blank workflow
            </button>
          ) : null}
        </div>
        {error ? <div role="alert" className="fixed bottom-5 left-5 z-[60] max-w-sm rounded border border-red-500/40 bg-card p-4 text-sm text-red-200">{error}</div> : null}
        <div className="mt-8">
          {selectedWorkflow ? (
            <WorkflowColumn
              workflow={selectedWorkflow}
              expanded={expanded}
              onToggle={(stepId) => setExpanded((current) => {
                const next = new Set(current);
                if (next.has(stepId)) next.delete(stepId);
                else next.add(stepId);
                return next;
              })}
              onAdd={setAddTarget}
              onBranch={setBranchTarget}
              onEdit={(workflowRecord, step) => setEditing({ workflow: workflowRecord, step })}
              onAddBranchStep={setBranchStepTarget}
              onDeleteStep={setDeleteTarget}
              onDeleteBranchStep={setDeleteTarget}
              onDeleteBranch={setDeleteTarget}
              onDeleteWorkflow={setDeleteTarget}
              onStandardize={setStandardizeTarget}
            />
          ) : <div className="rounded border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Create a batch to start authoring a workflow.</div>}
        </div>
      </div>
      <AddStepModal target={addTarget} standardized={standardized} onClose={() => setAddTarget(null)} onSubmit={(target, payload) => void saveChange(() => handleAdd(target, payload))} />
      <BranchModal target={branchTarget} standardized={standardized} onClose={() => setBranchTarget(null)} onSubmit={(target, payload) => void saveChange(() => handleBranch(target, payload))} />
      <AddBranchStepModal target={branchStepTarget} onClose={() => setBranchStepTarget(null)} onSubmit={(target, step) => void saveChange(() => handleAddBranchStep(target, step))} />
      <EditStepModal editing={editing} onClose={() => setEditing(null)} onSave={(workflowId, step) => void saveChange(() => handleSaveStep(workflowId, step))} />
      <StandardizeModal workflow={standardizeTarget} onClose={() => setStandardizeTarget(null)} onSubmit={(workflow, title, description, tags) => void saveChange(() => handleStandardize(workflow, title, description, tags))} />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Confirm delete"
        description={`Are you sure you want to delete ${deleteTarget?.label ?? "this item"}? This cannot be undone.`}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onConfirm={() => void saveChange(() => handleDelete())}
      />
      <TypeCreateModal open={typeCreateOpen} onClose={() => setTypeCreateOpen(false)} onSubmit={(payload) => void saveChange(() => createType(payload))} />
      <BatchCreateModal open={batchCreateOpen} standardized={standardized} onClose={() => setBatchCreateOpen(false)} onSubmit={(payload) => void saveChange(() => createBatch(payload))} />
    </main>
  );
}

function TypeCreateModal({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (payload: { title: string; code: string; description: string }) => void }) {
  const [title, setTitle] = useState(""); const [code, setCode] = useState(""); const [description, setDescription] = useState("");
  if (!open) return null;
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/70"><div className="w-[440px] rounded border border-border bg-background p-5"><h3 className="text-sm font-bold uppercase text-foreground">New workflow type</h3><input className="mt-4 w-full rounded border border-border bg-secondary p-2" placeholder="Protein or workflow type" value={title} onChange={(event) => setTitle(event.target.value)} /><input className="mt-3 w-full rounded border border-border bg-secondary p-2" placeholder="Type code" value={code} onChange={(event) => setCode(event.target.value)} /><textarea className="mt-3 w-full rounded border border-border bg-secondary p-2" placeholder="Description" value={description} onChange={(event) => setDescription(event.target.value)} /><div className="mt-4 flex gap-2"><button className="flex-1 rounded border border-border py-2 text-xs" onClick={onClose}>Cancel</button><button className="flex-1 rounded bg-[#00c9a7] py-2 text-xs font-bold text-[#080c12]" disabled={!title || !code} onClick={() => onSubmit({ title, code, description })}>Create type</button></div></div></div>;
}

function BatchCreateModal({ open, standardized, onClose, onSubmit }: { open: boolean; standardized: WorkflowRecord[]; onClose: () => void; onSubmit: (payload: { title: string; standardizedWorkflowId: string }) => void }) {
  const [title, setTitle] = useState(""); const [source, setSource] = useState("blank"); const [standardizedWorkflowId, setStandardizedWorkflowId] = useState("");
  useEffect(() => { if (open) { setTitle(""); setSource("blank"); setStandardizedWorkflowId(standardized[0]?.id ?? ""); } }, [open, standardized]);
  if (!open) return null;
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/70"><div className="w-[440px] rounded border border-border bg-background p-5"><h3 className="text-sm font-bold uppercase text-foreground">New batch</h3><input className="mt-4 w-full rounded border border-border bg-secondary p-2" placeholder="Batch name" value={title} onChange={(event) => setTitle(event.target.value)} /><label className="mt-3 block text-xs text-muted-foreground">Start with<select className="mt-1 w-full rounded border border-border bg-secondary p-2" value={source} onChange={(event) => setSource(event.target.value)}><option value="blank">Blank batch</option><option value="standard">Standardized template</option></select></label>{source === "standard" ? <select className="mt-3 w-full rounded border border-border bg-secondary p-2" value={standardizedWorkflowId} onChange={(event) => setStandardizedWorkflowId(event.target.value)}>{standardized.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.title}</option>)}</select> : null}<div className="mt-4 flex gap-2"><button className="flex-1 rounded border border-border py-2 text-xs" onClick={onClose}>Cancel</button><button className="flex-1 rounded bg-[#00c9a7] py-2 text-xs font-bold text-[#080c12]" onClick={() => onSubmit({ title, standardizedWorkflowId: source === "standard" ? standardizedWorkflowId : "" })}>Create batch</button></div></div></div>;
}
