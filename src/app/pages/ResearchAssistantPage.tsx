import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Activity, AlertTriangle, ArrowUpRight, Bot, CheckCircle2, ChevronDown, ClipboardCheck, Clock3, FileText, Globe2,
  Library, Paperclip, Plus, RotateCcw, Send, ShieldCheck, Sparkles, Stethoscope, StopCircle, Wrench, X } from "lucide-react";
import Markdown from "react-markdown";
import { Button } from "../components/ui/button";
import ChangeCard from "../components/agent/ChangeCard";
import {
  ApiRequestError, assetContentUrl, createAgentConversation, fetchAgentConversations, fetchAgentRuns, fetchAgentStatus, fetchChangeSets,
  fetchResearchAssets, getHostedConsent, runAgentConversation, runAgentProviderDiagnostic, setHostedConsent, streamAgentRun,
  updateAgentConversation, type AgentAsset, type AgentChangeSet, type AgentConversationRecord, type AgentProviderDiagnosticRecord,
  type AgentRunRecord, type AgentStatusRecord,
} from "../api";

const STORAGE_KEY = "nmr-lab-agent-conversation-id";
const diagnosticLabels: Record<AgentProviderDiagnosticRecord["state"], string> = {
  ready: "Provider ready", unavailable: "Ollama unavailable", configuration_error: "Provider configuration required",
  model_missing: "Ollama model missing", provider_error: "Provider issue",
};
const starters = [
  { icon: ClipboardCheck, label: "Plan a project", prompt: "Create a project to track NMR instrument maintenance, with a workflow for reviewing the instrument log and recording follow-up tasks." },
  { icon: Activity, label: "Inspect spectra", prompt: "List my stored HSQC spectra and summarize their acquisition metadata." },
  { icon: FileText, label: "Review research files", prompt: "Find the relevant files in my research library and summarize what they document. Ask about the topic if you need more detail." },
];

function messageFor(failure: unknown, fallback = "The assistant could not complete the request.") {
  return failure instanceof Error ? failure.message : fallback;
}

export default function ResearchAssistantPage() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<AgentStatusRecord | null>(null);
  const [diagnostic, setDiagnostic] = useState<AgentProviderDiagnosticRecord | null>(null);
  const [diagnosing, setDiagnosing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<AgentConversationRecord[]>([]);
  const [message, setMessage] = useState("");
  const [runs, setRuns] = useState<AgentRunRecord[]>([]);
  const [changes, setChanges] = useState<AgentChangeSet[]>([]);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState("");
  const [stage, setStage] = useState("");
  const [draftAnswer, setDraftAnswer] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [archivedHistory, setArchivedHistory] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const [consent, setConsent] = useState<boolean | null>(null);
  const [consentBusy, setConsentBusy] = useState(false);
  const [assets, setAssets] = useState<AgentAsset[]>([]);
  const [attachments, setAttachments] = useState<AgentAsset[]>([]);
  const [pickFiles, setPickFiles] = useState(false);
  const [web, setWeb] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const conversationEnd = useRef<HTMLDivElement>(null);
  const gemini = status?.provider === "gemini";
  const hosted = gemini || status?.provider === "openai";
  const providerAvailable = diagnostic?.ok ?? status?.available ?? false;
  const selected = conversations.find(item => item.id === selectedId);

  useEffect(() => {
    void fetchAgentStatus().then(setStatus).catch(failure => setError(messageFor(failure, "Unable to check provider status.")));
    return () => controller.current?.abort();
  }, []);

  useEffect(() => {
    const id = params.get("conversation") || window.localStorage.getItem(STORAGE_KEY);
    if (!id) { setRestoring(false); return; }
    let active = true;
    setSelectedId(id);
    void fetchAgentRuns(id).then(result => { if (active) setRuns(result); }).catch(failure => {
      if (!active) return;
      if (failure instanceof ApiRequestError && failure.status === 404) {
        window.localStorage.removeItem(STORAGE_KEY);
        setSelectedId(null);
      } else setError(`The saved conversation could not be restored: ${messageFor(failure)}`);
    }).finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, [params]);

  useEffect(() => {
    if (!hosted) return;
    let active = true;
    void getHostedConsent().then(value => { if (active) setConsent(value.allowed); })
      .catch(failure => { if (active) setError(messageFor(failure)); });
    return () => { active = false; };
  }, [hosted]);

  useEffect(() => {
    if (!gemini) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void fetchAgentConversations(query, archivedHistory).then(items => { if (active) setConversations(items); })
        .catch(failure => { if (active) setError(messageFor(failure)); });
    }, query ? 220 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [gemini, query, archivedHistory]);

  useEffect(() => {
    if (!gemini || !selectedId) return;
    let active = true;
    void fetchChangeSets(selectedId).then(items => { if (active) setChanges(items); })
      .catch(failure => { if (active) setError(messageFor(failure)); });
    return () => { active = false; };
  }, [gemini, selectedId]);

  useEffect(() => {
    if (!gemini || (!pickFiles && !params.get("attach"))) return;
    let active = true;
    void fetchResearchAssets().then(files => {
      if (!active) return;
      setAssets(files);
      const attached = files.find(file => file.id === params.get("attach"));
      if (attached) setAttachments(current => current.some(item => item.id === attached.id) ? current : [...current, attached]);
    }).catch(failure => { if (active) setError(messageFor(failure)); });
    return () => { active = false; };
  }, [gemini, params, pickFiles]);

  function newConversation() {
    window.localStorage.removeItem(STORAGE_KEY);
    setSelectedId(null);
    setRuns([]);
    setChanges([]);
    setMessage("");
    setError("");
    setAttachments([]);
    setHistoryOpen(false);
    setRenaming(false);
    composer.current?.focus();
  }

  async function openConversation(item: AgentConversationRecord) {
    setHistoryOpen(false);
    setRenaming(false);
    setRestoring(true);
    setError("");
    try {
      const entries = await fetchAgentRuns(item.id);
      window.localStorage.setItem(STORAGE_KEY, item.id);
      setSelectedId(item.id);
      setRuns(entries);
      setChanges([]);
      setAttachments([]);
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setRestoring(false);
    }
  }

  async function editConversation(update: { title?: string; archived?: boolean }) {
    if (!selectedId) return;
    try {
      const item = await updateAgentConversation(selectedId, update);
      setConversations(current => current.map(value => value.id === item.id ? item : value));
      setRenaming(false);
      if (item.archived) newConversation();
    } catch (failure) {
      setError(messageFor(failure));
    }
  }

  async function allowHosted(allowed: boolean) {
    setConsentBusy(true);
    setError("");
    try { setConsent((await setHostedConsent(allowed)).allowed); }
    catch (failure) { setError(messageFor(failure)); }
    finally { setConsentBusy(false); }
  }

  async function send(text = message, files = attachments) {
    if (!text.trim() || busy || !providerAvailable || (hosted && !consent)) return;
    const signal = new AbortController();
    controller.current = signal;
    setBusy(true);
    setError("");
    setStage("Preparing request");
    let id = selectedId;
    try {
      if (!id) {
        id = (await createAgentConversation("NMR research assistant")).id;
        window.localStorage.setItem(STORAGE_KEY, id);
        setSelectedId(id);
      }
      const run = gemini
        ? await streamAgentRun(id, {
          message: text.trim(), asset_ids: files.map(file => file.id), web_mode: web ? "auto" : "off",
        }, setStage, setDraftAnswer, signal.signal)
        : await runAgentConversation(id, text.trim());
      setDraftAnswer("");
      setRuns(current => [...current, run]);
      setMessage("");
      setAttachments([]);
      if (gemini) {
        const [freshChanges, recent] = await Promise.all([fetchChangeSets(id), fetchAgentConversations(query, archivedHistory)]);
        setChanges(freshChanges);
        setConversations(recent);
      }
      requestAnimationFrame(() => conversationEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
    } catch (failure) {
      setError(signal.signal.aborted ? "Request cancelled. Your message is still in the composer." : messageFor(failure));
      if (gemini && id && !signal.signal.aborted) {
        const [savedRuns, savedChanges, savedConversations] = await Promise.allSettled([
          fetchAgentRuns(id), fetchChangeSets(id), fetchAgentConversations(query, archivedHistory),
        ]);
        if (savedRuns.status === "fulfilled") setRuns(savedRuns.value);
        if (savedChanges.status === "fulfilled") setChanges(savedChanges.value);
        if (savedConversations.status === "fulfilled") setConversations(savedConversations.value);
      }
    } finally {
      controller.current = null;
      setDraftAnswer("");
      setBusy(false);
    }
  }

  async function regenerate(run: AgentRunRecord) {
    setMessage(run.userRequest);
    setError("");
    try {
      const available = run.assetManifest.length ? await fetchResearchAssets() : [];
      const ids = new Set(run.assetManifest.map(file => file.asset_id));
      const files = available.filter(file => ids.has(file.id) && file.status !== "failed");
      if (files.length !== ids.size) throw new Error("An original attachment is unavailable. Choose a replacement before sending this prompt.");
      setAttachments(files);
      await send(run.userRequest, files);
    } catch (failure) {
      setError(messageFor(failure));
    }
  }

  async function diagnose() {
    setDiagnosing(true);
    setDiagnostic(null);
    setError("");
    try {
      const result = await runAgentProviderDiagnostic();
      setDiagnostic(result);
      setStatus({ available: result.ok, provider: result.provider, model: result.model, detail: result.detail });
    } catch (failure) { setError(messageFor(failure)); }
    finally { setDiagnosing(false); }
  }

  function toggleAttachment(file: AgentAsset) {
    if (attachments.some(item => item.id === file.id)) {
      setAttachments(current => current.filter(item => item.id !== file.id));
    } else if (attachments.length >= 4 || attachments.reduce((size, item) => size + item.size_bytes, file.size_bytes) > 25 * 1024 * 1024) {
      setError("Attach up to four files and 25 MB total.");
    } else {
      setError("");
      setAttachments(current => [...current, file]);
    }
  }

  return <section className="min-h-full bg-background text-foreground" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <span className="rounded-xl border border-teal-300/20 bg-teal-300/10 p-2.5 text-teal-200"><Bot size={19} /></span>
          <div><h1 className="text-base font-semibold tracking-tight">LabForge Assistant</h1>
            <p className="text-xs text-muted-foreground">{status ? `${status.provider === "gemini" ? "Gemini" : status.provider} · ${status.model}` : "Checking provider…"}</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {gemini && <Button variant="ghost" size="sm" onClick={() => setHistoryOpen(value => !value)} aria-expanded={historyOpen}><Clock3 size={15} /> History</Button>}
          {(gemini || selectedId || runs.length > 0) && <Button variant="outline" size="sm" onClick={newConversation} disabled={busy || restoring}><Plus size={15} /> New conversation</Button>}
        </div>
      </div>
    </header>

    <div className="mx-auto max-w-4xl px-4 pb-6 pt-4 sm:px-8 sm:pt-6">
      {historyOpen && <section className="mb-5 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <input className="min-w-0 flex-1 rounded-lg border border-border bg-secondary/50 px-3 py-2 text-sm" aria-label="Search conversations"
            placeholder="Search conversations…" value={query} onChange={event => setQuery(event.target.value)} />
          <Button size="sm" variant="ghost" onClick={() => setArchivedHistory(value => !value)} aria-pressed={archivedHistory}>{archivedHistory ? "Show active" : "Show archived"}</Button>
        </div>
        <div className="mt-3 max-h-64 space-y-1 overflow-auto">
          {!conversations.length && <p className="p-2 text-sm text-muted-foreground">No matching conversations.</p>}
          {conversations.map(item => <button type="button" key={item.id} disabled={busy || restoring} onClick={() => void openConversation(item)}
            className="block w-full truncate rounded-lg px-3 py-2 text-left text-sm text-foreground hover:bg-secondary/50">{item.title}</button>)}
        </div>
      </section>}

      {status && <details open={!providerAvailable || Boolean(diagnostic)} className="mb-5 rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-medium">
          <span className={providerAvailable ? "h-2 w-2 rounded-full bg-teal-300" : "h-2 w-2 rounded-full bg-amber-300"} />
          {diagnostic?.ok ? "Provider connected" : providerAvailable ? "Provider configured" : "Provider setup"}<ChevronDown className="ml-auto text-muted-foreground" size={15} />
        </summary>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-xl text-xs leading-relaxed text-muted-foreground">
            {diagnostic && <div className="mb-1 flex items-center gap-2 font-semibold text-foreground">
              {diagnostic.ok ? <CheckCircle2 size={15} className="text-teal-300" /> : <AlertTriangle size={15} className="text-amber-300" />}
              {diagnosticLabels[diagnostic.state]}</div>}
            <div>{diagnostic?.detail ?? status.detail}</div>
            {diagnostic?.action && <p className="mt-1">{diagnostic.action}</p>}
            {diagnostic?.code && <p className="mt-1">{diagnostic.code.replaceAll("_", " ")}</p>}
          </div>
          <Button variant="outline" size="sm" onClick={() => void diagnose()} disabled={diagnosing}><Stethoscope size={14} /> {diagnosing ? "Checking…" : "Test provider connection"}</Button>
        </div>
      </details>}

      {providerAvailable && hosted && consent === false && <div className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-teal-300/20 bg-teal-300/5 p-4">
        <div className="max-w-xl"><h2 className="flex items-center gap-2 font-medium"><ShieldCheck size={16} className="text-teal-200" /> Allow hosted AI processing</h2>
          <p className="mt-2 text-sm leading-relaxed text-foreground">Your messages, attached files and records retrieved for your request are sent to {gemini ? "Google Gemini" : "OpenAI"}. You can revoke this permission from the composer.</p></div>
        <Button size="sm" disabled={consentBusy} onClick={() => void allowHosted(true)}>Allow hosted AI</Button>
      </div>}

      {error && <div role="alert" className="mb-4 rounded-xl border border-red-300/25 bg-red-300/10 px-4 py-3 text-sm text-red-100">{error}</div>}

      {gemini && selected && <div className="mb-5 flex flex-wrap items-center gap-3 text-sm">
        {renaming ? <form className="flex flex-wrap gap-2" onSubmit={event => {
          event.preventDefault(); if (title.trim()) void editConversation({ title: title.trim() });
        }}>
          <input aria-label="Conversation title" value={title} maxLength={200} onChange={event => setTitle(event.target.value)} className="rounded-lg border border-border bg-card px-3 py-2" />
          <Button size="sm" type="submit">Save title</Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setRenaming(false)}>Cancel</Button>
        </form> : <>
          <span className="font-medium">{selected.title}</span>
          <button className="text-xs text-teal-200" disabled={busy} onClick={() => { setTitle(selected.title); setRenaming(true); }}>Rename</button>
          <button className="text-xs text-muted-foreground hover:text-foreground" disabled={busy} onClick={() => void editConversation({ archived: !selected.archived })}>{selected.archived ? "Restore" : "Archive"}</button>
        </>}
      </div>}

      {restoring && <p role="status" className="py-4 text-sm text-muted-foreground">Restoring conversation…</p>}
      {!restoring && runs.length === 0 && <div className="py-8 sm:py-12">
        <div className="relative overflow-hidden rounded-3xl border border-teal-200/15 bg-card p-6 sm:p-10"
          style={{ backgroundImage: "radial-gradient(ellipse at 95% 0%, #153a37 0%, transparent 58%)" }}>
          <Sparkles size={29} className="mb-4 text-teal-200" />
          <h2 className="max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.04em] sm:text-5xl">What are you working on?</h2>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-foreground sm:text-base">Ask about your NMR data, read a research file, or prepare changes across your lab notebook.</p>
          <p className="mt-7 text-xs font-medium text-muted-foreground">Try an evidence-backed NMR question:</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {starters.map(({ icon: Icon, label, prompt }) => <button key={label} type="button" onClick={() => { setMessage(prompt); composer.current?.focus(); }}
              className="flex items-center gap-2 rounded-xl border border-border bg-secondary/50 p-3 text-left text-sm transition-colors hover:border-teal-200/30 hover:bg-teal-200/10">
              <Icon size={16} className="shrink-0 text-teal-200" /><span>{label}</span><ArrowUpRight size={13} className="ml-auto shrink-0 text-muted-foreground" />
            </button>)}
          </div>
        </div>
      </div>}

      <div className="space-y-5">
        {runs.map(run => <article key={run.id} data-testid="agent-run" className="space-y-4">
          <p className="ml-auto max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-br-sm border border-border bg-secondary px-4 py-3 text-sm leading-relaxed sm:max-w-[82%]">{run.userRequest}</p>
          <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-teal-100"><Sparkles size={15} /> LabForge Assistant</div>
            {run.finalAnswer ? <div className="space-y-3 break-words text-sm leading-relaxed text-foreground [&_a]:text-teal-200 [&_a]:underline [&_li]:ml-5 [&_ol]:list-decimal [&_pre]:overflow-auto [&_pre]:rounded-xl [&_pre]:bg-secondary/70 [&_pre]:p-3 [&_ul]:list-disc">
              <Markdown skipHtml components={{ img: ({ alt }) => alt ? <span>{alt}</span> : null }}>{run.finalAnswer}</Markdown></div>
              : <p className="text-sm text-amber-200">{run.failureDetail ?? (run.status === "running" ? "This request is still running." : "The assistant did not return an answer.")}</p>}
            {run.citations.length > 0 && <div className="mt-4 flex flex-wrap gap-2">
              {run.citations.map((item, index) => {
                const href = item.asset_id ? assetContentUrl(item.asset_id, item.page) : item.url;
                const label = item.page ? `${item.label} · page ${item.page}` : item.label;
                return href ? <a key={index} href={href} target="_blank" rel="noreferrer" title={item.observation} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/50 px-2.5 py-1.5 text-xs text-teal-100 hover:border-teal-200/35">
                  {item.type === "web" ? <Globe2 size={13} /> : <FileText size={13} />} {label} <ArrowUpRight size={12} /></a>
                  : <span key={index} className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground">LabForge · {label}</span>;
              })}
            </div>}
            {run.toolCalls.length > 0 && <details className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
              <summary className="flex cursor-pointer items-center gap-1.5"><Wrench size={13} /> Evidence and tool audit ({run.toolCalls.length})</summary>
              {run.toolCalls.map(call => <details key={call.id} className="mt-2 rounded-lg bg-secondary/50 p-2.5">
                <summary className="cursor-pointer">{call.toolName} · {call.status}</summary>
                <pre className="my-2 max-h-64 overflow-auto whitespace-pre-wrap">{JSON.stringify({ arguments: call.arguments, result: call.result }, null, 2)}</pre>
              </details>)}
            </details>}
            {gemini && run.finalAnswer && <button className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-teal-100"
              disabled={busy || !providerAvailable || consent !== true} onClick={() => void regenerate(run)}><RotateCcw size={13} /> Regenerate</button>}
          </section>
          {changes.filter(item => item.run_id === run.id).map(item => <ChangeCard key={item.id} proposal={item}
            onChange={changed => setChanges(current => current.map(value => value.id === changed.id ? changed : value))} />)}
        </article>)}
        {busy && draftAnswer && <section aria-label="Streaming assistant response" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-teal-100"><Sparkles size={15} /> Drafting response</div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{draftAnswer}</p>
        </section>}
        <div ref={conversationEnd} />
      </div>

      <div className="sticky bottom-0 z-10 mt-5 bg-background pb-3 pt-2">
        {busy && <p role="status" className="mb-2 flex items-center gap-2 text-sm text-teal-200"><Activity size={15} /> {gemini ? stage : "Retrieving evidence and running tools…"}</p>}
        <form className="rounded-2xl border border-border bg-card p-3 shadow-2xl"
          onSubmit={event => { event.preventDefault(); void send(); }}>
          {attachments.length > 0 && <div className="mb-2 flex flex-wrap gap-2">
            {attachments.map(file => <div key={file.id} className="flex max-w-full items-center gap-1 rounded-lg border border-teal-300/20 bg-teal-300/5 px-2 py-1 text-xs text-teal-100">
              <FileText size={13} /><span className="truncate">{file.label}</span>
              <button disabled={busy} type="button" aria-label={`Remove ${file.label}`} onClick={() => toggleAttachment(file)}><X size={13} /></button>
            </div>)}
          </div>}
          <textarea rows={3} ref={composer} value={message} maxLength={20000} onChange={event => setMessage(event.target.value)} disabled={busy || restoring}
            placeholder="Ask a question about your NMR data, or tell LabForge what to update…"
            className="max-h-48 min-h-20 w-full resize-y rounded-lg bg-transparent px-2 py-1 text-sm leading-relaxed outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-teal-300/25" />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
            <div className="flex flex-wrap items-center gap-1">
              {gemini && <>
                <Button type="button" variant="ghost" size="sm" disabled={busy} aria-expanded={pickFiles} onClick={() => setPickFiles(value => !value)}><Paperclip size={15} /> Attach</Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy} aria-pressed={web} onClick={() => setWeb(value => !value)}
                  className={web ? "bg-teal-300/10 text-teal-100" : ""}><Globe2 size={15} /> {web ? "Web on" : "Web off"}</Button>
                <Button variant="ghost" size="sm" asChild><Link to="/research-library"><Library size={15} /> Library</Link></Button>
              </>}
              {hosted && consent && <button type="button" disabled={busy || consentBusy} onClick={() => void allowHosted(false)}
                className="px-2 text-xs text-muted-foreground hover:text-foreground" title="Revoke hosted AI consent">Hosted AI on</button>}
            </div>
            {busy && gemini ? <Button type="button" variant="outline" size="sm" onClick={() => controller.current?.abort()}><StopCircle size={15} /> Stop</Button>
              : <Button type="submit" size="sm" className="bg-teal-300 font-semibold text-[#05201e] hover:bg-teal-200"
                disabled={!providerAvailable || busy || restoring || !message.trim() || (hosted && consent !== true) || selected?.archived}>
                <Send size={14} /> Ask assistant</Button>}
          </div>
          {web && <p className="mt-2 px-2 text-xs text-muted-foreground">Gemini may use this message to search public sources.</p>}
          {pickFiles && <div className="mt-3 max-h-48 overflow-auto rounded-xl border border-border bg-secondary/50 p-2">
            {!assets.length && <p className="px-2 py-2 text-sm text-muted-foreground">Upload files in the <Link to="/research-library" className="text-teal-200 underline">research library</Link> to attach them here.</p>}
            {assets.filter(file => file.status !== "failed").map(file => <label key={file.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-secondary/50">
              <input type="checkbox" disabled={busy} checked={attachments.some(item => item.id === file.id)} onChange={() => toggleAttachment(file)} />
              <span className="truncate">{file.label}</span>
            </label>)}
          </div>}
        </form>
      </div>
    </div>
  </section>;
}
