import { useState } from "react";
import { ArrowUpRight, Check, ClipboardCheck, TriangleAlert, X } from "lucide-react";
import { Link } from "react-router";
import { decideChangeSet, type AgentChangeSet, type ChangeImpact } from "../../api";
import { Button } from "../ui/button";

const labels: Record<string, string> = {
  "project.transfer_owner": "Transfer project ownership",
  "workflow.transfer_owner": "Transfer workflow ownership",
  "workflow.insert_standardized": "Insert a standardized workflow",
  "workflow.standardize": "Save a standardized workflow",
  "experiment.instantiate": "Start an experiment from workflows",
  "lab_member.create": "Create lab member",
  "lab_member.update": "Update lab member",
};

export function actionLabel(action: string) {
  if (labels[action]) return labels[action];
  const [resource, verb] = action.split(".");
  const words = verb?.replaceAll("_", " ") || action;
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${words.includes(" ") ? "" : ` ${resource}`}`;
}

const hiddenFields = new Set(["id", "lab_id", "owner_display_name", "updated_at", "created_at"]);
const derivedFields = new Set(["experiment_count", "workflow_count", "progress_percent", "residue_count", "peak_count", "assignment_count"]);

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);
}

function DiffValue({ value }: { value: unknown }) {
  if (isEmpty(value)) return <span>—</span>;
  if (typeof value === "boolean") return <span>{value ? "Yes" : "No"}</span>;
  if (Array.isArray(value)) {
    if (value.every(item => typeof item !== "object")) return <span>{value.join(", ")}</span>;
    return <ul className="space-y-1">{value.map((item, index) => <li key={index}><DiffValue value={item} /></li>)}</ul>;
  }
  if (value && typeof value === "object") {
    const details = value as Record<string, unknown>;
    const label = details.label ?? details.title ?? details.display_name ?? details.name ?? details.id;
    const role = details.project_role ?? details.workflow_role;
    const fields = Object.entries(details).filter(([field, item]) => !hiddenFields.has(field) && item !== label && !isEmpty(item));
    if (role) return <span>{String(label ?? details.user_id)} · {String(role)}</span>;
    if (!fields.length) return <span>{String(label ?? "Record")}</span>;
    return <details className="rounded-md bg-secondary/50 p-1.5">
      <summary className="cursor-pointer">{String(label ?? "Details")}</summary>
      <dl className="mt-1 space-y-1 border-l border-border pl-2">
        {fields.map(([field, item]) => <div key={field}>
          <dt className="text-muted-foreground">{field.replaceAll("_", " ")}</dt>
          <dd><DiffValue value={item} /></dd>
        </div>)}
      </dl>
    </details>;
  }
  return <span>{String(value)}</span>;
}

function RecordDiff({ impact }: { impact: ChangeImpact }) {
  const before = impact.before ?? {};
  const after = impact.after ?? {};
  const fields = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]))
    .filter(key => !hiddenFields.has(key) && !derivedFields.has(key) && JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .filter(key => !isEmpty(before[key]) || !isEmpty(after[key]));
  return <div className="mt-3 overflow-hidden rounded-xl border border-border bg-secondary/50">
    <div className="grid grid-cols-[minmax(5rem,1fr)_2fr_2fr] gap-3 border-b border-border px-3 py-2 text-xs text-muted-foreground">
      <span>Field</span><span>Before</span><span>After</span>
    </div>
    {fields.length === 0 && <p className="p-3 text-xs text-muted-foreground">No visible field changes.</p>}
    {fields.map(field => <div key={field} className="grid grid-cols-[minmax(5rem,1fr)_2fr_2fr] gap-3 border-b border-border px-3 py-2 text-xs last:border-0">
      <span className="break-words font-medium text-foreground">{field.replaceAll("_", " ")}</span>
      <div className="max-h-56 overflow-auto whitespace-pre-wrap break-words text-muted-foreground"><DiffValue value={before[field]} /></div>
      <div className="max-h-56 overflow-auto whitespace-pre-wrap break-words text-teal-100"><DiffValue value={after[field]} /></div>
    </div>)}
  </div>;
}

export default function ChangeCard({ proposal, onChange, expanded = false }: {
  proposal: AgentChangeSet;
  onChange: (value: AgentChangeSet) => void;
  expanded?: boolean;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [show, setShow] = useState(expanded);
  const [destructiveReview, setDestructiveReview] = useState(false);
  const destructive = proposal.operations.some(operation => operation.preview.destructive);

  async function decide(kind: "confirm" | "reject") {
    setWorking(true);
    setError("");
    try {
      onChange(await decideChangeSet(proposal.id, kind));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save this decision.");
    } finally {
      setWorking(false);
    }
  }

  return <article id={proposal.id} className="rounded-2xl border border-teal-300/20 bg-card p-4 sm:p-5" data-testid="agent-change-set">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <span className="rounded-xl bg-teal-300/10 p-2.5 text-teal-300"><ClipboardCheck size={19} /></span>
        <div className="min-w-0">
          <h3 className="font-semibold text-foreground">{proposal.summary}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{proposal.operations.length} {proposal.operations.length === 1 ? "operation" : "operations"}</p>
        </div>
      </div>
      <span className="rounded-full border border-teal-300/20 px-2.5 py-1 text-xs capitalize text-teal-200">{proposal.status}</span>
    </div>
    {proposal.failure_detail && <p role="status" className="mt-3 text-sm text-amber-200">{proposal.failure_detail}</p>}
    {proposal.evidence.length > 0 && <Link to={`/assistant?conversation=${encodeURIComponent(proposal.conversation_id)}`}
      className="mt-3 inline-flex items-center gap-1 text-xs text-teal-200 hover:underline">View source conversation <ArrowUpRight size={13} /></Link>}
    {proposal.notes.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-100/90">
      {proposal.notes.map((note, index) => <li key={index}>{note}</li>)}
    </ul>}
    {destructive && <p className="mt-3 flex items-center gap-2 text-sm text-amber-200"><TriangleAlert size={16} /> Includes permanent deletion. Review the affected records.</p>}
    {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
    <button type="button" className="my-3 text-sm font-medium text-teal-200 underline-offset-4 hover:underline" aria-expanded={show}
      onClick={() => setShow(value => !value)}>{show ? "Hide changes" : "Review changes"}</button>
    {show && <ol className="space-y-3">
      {proposal.operations.map(operation => {
        const impact = operation.result ?? operation.preview;
        const title = impact.after?.title ?? impact.after?.name ?? impact.after?.display_name ?? impact.before?.title;
        return <li key={operation.position} className="rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-foreground">{actionLabel(impact.action)}{title ? ` · ${title}` : ""}</span>
            <span className="text-xs text-muted-foreground">{impact.group}</span>
          </div>
          {impact.explanation && <p className="mt-2 text-xs text-muted-foreground">{impact.explanation}</p>}
          {impact.source_notes?.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            {impact.source_notes.map((note, index) => <li key={index}>{note}</li>)}
          </ul> : null}
          <RecordDiff impact={impact} />
          {operation.result && impact.result_id && <Link className="mt-3 inline-flex items-center gap-1 text-xs text-teal-200 hover:underline"
            to={`/records/${impact.resource}/${encodeURIComponent(impact.result_id)}`}>Open record <ArrowUpRight size={13} /></Link>}
        </li>;
      })}
    </ol>}
    {proposal.status === "pending" && show && <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
      {destructive && <label className="mr-auto flex gap-2 text-xs text-amber-100">
        <input type="checkbox" checked={destructiveReview} onChange={event => setDestructiveReview(event.target.checked)} />
        I reviewed the permanent deletions
      </label>}
      <Button variant="outline" size="sm" disabled={working} onClick={() => void decide("reject")}><X size={15} /> Reject</Button>
      <Button size="sm" className="bg-teal-300 font-semibold text-[#081a1a] hover:bg-teal-200" disabled={working || (destructive && !destructiveReview)}
        onClick={() => void decide("confirm")}><Check size={15} /> {working ? "Saving decision…" : "Confirm and apply"}</Button>
    </div>}
  </article>;
}
