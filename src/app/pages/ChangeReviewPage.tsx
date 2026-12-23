import { useEffect, useState } from "react";
import { ClipboardCheck, RefreshCw } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { fetchChangeSet, fetchChangeSets, type AgentChangeSet } from "../api";
import ChangeCard from "../components/agent/ChangeCard";
import { Button } from "../components/ui/button";

export default function ChangeReviewPage() {
  const [params] = useSearchParams();
  const selected = params.get("id");
  const [items, setItems] = useState<AgentChangeSet[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setError("");
    try {
      setItems(selected ? [await fetchChangeSet(selected)] : await fetchChangeSets());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load changes.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [selected]);

  return <main className="mx-auto min-h-full max-w-5xl px-4 py-8 sm:px-8">
    <header className="mb-8 flex flex-wrap items-end justify-between gap-3">
      <div>
        <ClipboardCheck className="mb-3 text-teal-300" size={25} />
        <h1 className="text-3xl font-semibold tracking-tight">Change review</h1>
        <p className="mt-2 text-sm text-muted-foreground">Review and apply the changes prepared by your assistant.</p>
      </div>
      <div className="flex items-center gap-3">
        <Link className="text-sm text-muted-foreground hover:text-foreground" to={selected ? "/change-review" : "/workflow-drafts"}>{selected ? "All changes" : "Earlier workflow drafts"}</Link>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw size={14} /> Refresh</Button>
      </div>
    </header>
    {error && <p role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-200">{error}</p>}
    {loading && <p role="status" className="text-sm text-muted-foreground">Loading change sets…</p>}
    {!loading && !error && items.length === 0 && <div className="rounded-2xl border border-dashed border-border px-6 py-14 text-center">
      <h2 className="text-lg font-medium">No changes to review</h2>
      <p className="mt-2 text-sm text-muted-foreground">Ask the assistant to update a project, workflow, or research record.</p>
      <Link className="mt-4 inline-block text-sm text-teal-200 underline" to="/assistant">Open assistant</Link>
    </div>}
    <div className="space-y-4">
      {items.map(item => <ChangeCard key={item.id} proposal={item} expanded={Boolean(selected)}
        onChange={changed => setItems(current => current.map(value => value.id === changed.id ? changed : value))} />)}
    </div>
  </main>;
}
