import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { bootstrapLocalAccount, loginLocalAccount, registerLocalAccount } from "../api";
import ThemeToggle from "../components/ThemeToggle";

export default function LocalSignIn({ setup }: { setup: boolean }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"create" | "login">(setup ? "create" : "login");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "create") {
        if (setup) await bootstrapLocalAccount({ email, display_name: name, password });
        else await registerLocalAccount({ email, display_name: name, password });
      } else await loginLocalAccount(email, password);
      window.location.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to sign in");
      setBusy(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-background p-5 text-foreground">
    <div className="absolute right-5 top-5 w-40"><ThemeToggle /></div>
    <form onSubmit={(event) => void submit(event)} className="w-full max-w-sm rounded-md border border-border bg-card p-7 shadow-xl">
      <FlaskConical className="mb-4 h-7 w-7 text-brand-ink" />
      <h1 className="text-xl font-semibold">{mode === "create" ? "Create your account" : "Log in to LabForge"}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{mode === "create" ? "Your notebook starts empty. Existing accounts keep their own saved data." : "Log in to reopen your saved notebook."}</p>
      <div className="mt-5 grid grid-cols-2 gap-2" role="group" aria-label="Account action">
        <button type="button" aria-pressed={mode === "create"} onClick={() => { setMode("create"); setError(""); }} className="rounded border border-border p-2 aria-pressed:bg-secondary">Create new account</button>
        <button type="button" aria-pressed={mode === "login"} onClick={() => { setMode("login"); setError(""); }} className="rounded border border-border p-2 aria-pressed:bg-secondary">Log in</button>
      </div>
      {mode === "create" && <label className="mt-6 block text-sm">Your name<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} className="mt-2 w-full rounded border border-border bg-background p-2" /></label>}
      <label className="mt-5 block text-sm">Email<input required type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} className="mt-2 w-full rounded border border-border bg-background p-2" /></label>
      <label className="mt-5 block text-sm">Password<input required minLength={mode === "create" ? 12 : 1} type="password" autoComplete={mode === "create" ? "new-password" : "current-password"} value={password} onChange={event => setPassword(event.target.value)} className="mt-2 w-full rounded border border-border bg-background p-2" /></label>
      {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
      <button type="submit" disabled={busy} className="mt-6 w-full rounded bg-[#00c9a7] p-2.5 text-sm font-semibold text-[#080c12] disabled:opacity-50">{busy ? "Please wait…" : mode === "create" ? "Create account" : "Log in"}</button>
    </form>
  </main>;
}
