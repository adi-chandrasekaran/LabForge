import { useEffect, useRef, useState } from "react";
import { FileImage, FileText, Library, RotateCcw, Upload } from "lucide-react";
import { Link } from "react-router";
import {
  assetContentUrl, deleteResearchAsset, fetchResearchAssets, reprocessResearchAsset, uploadResearchAsset, type AgentAsset,
} from "../api";
import ConfirmDialog from "../components/ConfirmDialog";
import { Button } from "../components/ui/button";

export default function ResearchLibraryPage() {
  const [files, setFiles] = useState<AgentAsset[]>([]);
  const [selected, setSelected] = useState<AgentAsset | null>(null);
  const [remove, setRemove] = useState<AgentAsset | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void fetchResearchAssets().then(setFiles)
      .catch(failure => setError(failure.message)).finally(() => setLoading(false));
  }, []);

  async function change(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The library could not be updated.");
    } finally { setBusy(false); }
  }

  return <main className="mx-auto min-h-full max-w-6xl px-4 py-8 sm:px-8">
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <Library className="mb-3 text-teal-300" size={24} />
        <h1 className="text-3xl font-semibold tracking-tight">Research library</h1>
        <p className="mt-2 text-sm text-muted-foreground">Save papers, instrument screenshots, and research images for future chats.</p>
      </div>
      <Button className="bg-teal-300 text-[#081a1a] hover:bg-teal-200" disabled={busy} onClick={() => input.current?.click()}>
        <Upload size={16} /> {busy ? "Working…" : "Upload file"}
      </Button>
      <input ref={input} className="hidden" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" aria-label="Upload research file"
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void change(async () => {
            const asset = await uploadResearchAsset(file);
            setFiles(current => [asset, ...current]);
            setSelected(asset);
          });
        }} />
    </header>
    {error && <p role="alert" className="mb-4 rounded-xl bg-red-500/10 p-4 text-sm text-red-200">{error}</p>}
    <div className="grid gap-5 md:grid-cols-[20rem_minmax(0,1fr)]">
      <section className="rounded-2xl border border-border bg-card p-4">
        <input aria-label="Filter files" placeholder="Filter files…" value={query} onChange={event => setQuery(event.target.value)}
          className="mb-4 w-full rounded-xl border border-border bg-secondary/50 px-3 py-2.5 text-sm" />
        {loading && <p role="status" className="text-sm text-muted-foreground">Loading files…</p>}
        {!loading && !files.length && <p className="px-1 py-3 text-sm text-muted-foreground">Upload a PDF, PNG, JPEG, or WebP up to 25 MB.</p>}
        <div className="max-h-[55vh] space-y-2 overflow-y-auto">
          {files.filter(file => file.label.toLowerCase().includes(query.toLowerCase())).map(file => <button key={file.id} type="button"
            aria-pressed={selected?.id === file.id} onClick={() => setSelected(file)}
            className="flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left hover:bg-secondary/50 aria-pressed:border-teal-300/25 aria-pressed:bg-teal-300/5">
            {file.page_count ? <FileText size={18} className="shrink-0 text-teal-300" /> : <FileImage size={18} className="shrink-0 text-violet-300" />}
            <span className="min-w-0"><span className="block truncate text-sm">{file.label}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{file.page_count ? `${file.page_count} pages · ` : ""}{Math.max(1, Math.ceil(file.size_bytes / 1024))} KB</span></span>
          </button>)}
        </div>
      </section>
      {selected ? <section className="min-w-0 rounded-2xl border border-border bg-card p-4">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><h2 className="break-words font-medium">{selected.label}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{selected.failure_detail || (selected.status === "visual" ? "Available for visual analysis" : "Available for text and visual analysis")}</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void change(async () => {
              const updated = await reprocessResearchAsset(selected.id);
              setFiles(current => current.map(file => file.id === updated.id ? updated : file));
              setSelected(updated);
            })}><RotateCcw size={13} /> Reprocess</Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRemove(selected)}>Delete</Button>
            {selected.status !== "failed" && <Button size="sm" asChild><Link to={`/assistant?attach=${encodeURIComponent(selected.id)}`}>Ask about file</Link></Button>}
          </div>
        </div>
        {selected.content_type === "application/pdf"
          ? <iframe title={selected.label} src={assetContentUrl(selected.id)} className="h-[60vh] w-full rounded-xl bg-secondary/70" />
          : <img alt={selected.label} src={assetContentUrl(selected.id)} className="mx-auto max-h-[60vh] rounded-xl object-contain" />}
      </section> : <div className="grid min-h-72 place-items-center rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Select a file to preview it.</div>}
    </div>
    <ConfirmDialog open={Boolean(remove)} title="Delete research file" description={`Remove ${remove?.label ?? "this file"} from your library?`}
      onOpenChange={open => !open && setRemove(null)} onConfirm={() => {
        if (!remove) return;
        void change(async () => {
          await deleteResearchAsset(remove.id);
          setFiles(current => current.filter(file => file.id !== remove.id));
          setSelected(current => current?.id === remove.id ? null : current);
          setRemove(null);
        });
      }} />
  </main>;
}
