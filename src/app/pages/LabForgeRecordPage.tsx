import { useEffect, useState } from "react";
import { ArrowLeft, ArrowUpRight, FileText } from "lucide-react";
import { Link, useParams } from "react-router";
import { inspectLabForgeRecord } from "../api";

export default function LabForgeRecordPage() {
  const { kind = "", id = "" } = useParams();
  const [record, setRecord] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setError("");
    setRecord(null);
    void inspectLabForgeRecord(kind, id).then(value => { if (active) setRecord(value); })
      .catch(failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [kind, id]);

  const workspace = kind === "project" || kind === "experiment" ? "/projects" :
    kind === "workflow" ? (Array.isArray(record?.tags) && record.tags.includes("standardized") ? "/standardized-workflows" : "/workflow") :
      kind === "lab_member" ? "/profile" : "/nmr-data";

  return <main className="mx-auto max-w-4xl px-4 py-8 sm:px-8">
    <div className="mb-6 flex flex-wrap justify-between gap-3">
      <Link to="/change-review" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft size={14} /> Change review</Link>
      <Link to={workspace} className="inline-flex items-center gap-2 text-sm text-teal-200 hover:underline">Open workspace <ArrowUpRight size={14} /></Link>
    </div>
    {error ? <p role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-200">{error}</p> : record ? <>
      <FileText className="mb-3 text-teal-200" size={22} />
      <h1 className="text-3xl font-semibold">{String(record.title ?? record.name ?? record.display_name ?? record.label ?? kind.replaceAll("_", " "))}</h1>
      <dl className="mt-5 divide-y divide-border rounded-2xl border border-border bg-card p-4">
        {Object.entries(record).map(([field, value]) => <div key={field} className="grid gap-1 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-sm capitalize text-muted-foreground">{field.replaceAll("_", " ")}</dt>
          <dd className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-sm text-foreground">
            {value == null || value === "" ? "—" : typeof value === "object" ? JSON.stringify(value, null, 2) : String(value)}
          </dd>
        </div>)}
      </dl>
    </> : <p role="status" className="text-sm text-muted-foreground">Loading record…</p>}
  </main>;
}
