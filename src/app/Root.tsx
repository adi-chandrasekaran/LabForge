import { Link, useLocation, Outlet } from "react-router";
import { useEffect, useState } from "react";
import { COLLABORATION_ENABLED } from "./collaboration";
import {
  Home, FolderOpen, GitBranch, Calculator, User,
  Users, FlaskConical, ChevronRight, BookOpen, RefreshCcw, ClipboardCheck, Bot, Database, Library, LogOut,
} from "lucide-react";
import {
  fetchCurrentUser,
  fetchLocalAuthStatus,
  logoutLocalAccount,
  fetchSyncStatus,
  pushSyncStatus,
  SYNC_REFRESH_EVENT,
  type SyncStatusRecord,
  type UserRecord,
} from "./api";
import LocalSignIn from "./pages/LocalSignIn";
import ThemeToggle from "./components/ThemeToggle";

const NAV = [
  { path: "/", label: "HOME", icon: Home },
  { path: "/projects", label: "PROJECTS", icon: FolderOpen },
  { path: "/workflow", label: "WORKFLOW", icon: GitBranch },
  { path: "/assistant", label: "ASSISTANT", icon: Bot },
  { path: "/change-review", label: "CHANGE REVIEW", icon: ClipboardCheck },
  { path: "/research-library", label: "RESEARCH LIBRARY", icon: Library },
  { path: "/nmr-data", label: "NMR DATA", icon: Database },
  { path: "/standardized-workflows", label: "STANDARDIZED", icon: BookOpen },
  { path: "/calculator", label: "CALCULATOR", icon: Calculator },
  ...(COLLABORATION_ENABLED ? [{ path: "/teams", label: "TEAMS & CHATS", icon: Users }] : []),
  { path: "/docs", label: "DOCS", icon: BookOpen },
  { path: "/profile", label: "PROFILE", icon: User },
];

export default function Root() {
  const { pathname } = useLocation();
  const [user, setUser] = useState<UserRecord | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusRecord | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState("mock");
  const [setupRequired, setSetupRequired] = useState(false);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadUser() {
      try {
        const currentUser = await fetchCurrentUser();
        if (!cancelled) {
          setUser(currentUser);
        }
      } catch {
        if (!cancelled) {
          setUser(null);
          try {
            const status = await fetchLocalAuthStatus();
            if (!cancelled) { setAuthMode(status.backend); setSetupRequired(status.setup_required); }
          } catch { if (!cancelled) setAuthError("LabForge is not responding at this address. Reopen the launcher and use its new browser tab, or run make start from the source checkout."); }
        }
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    }

    void loadUser();

    async function loadSyncStatus() {
      try {
        const status = await fetchSyncStatus();
        if (!cancelled) {
          setSyncStatus(status);
        }
      } catch {
        if (!cancelled) {
          setSyncStatus(null);
        }
      }
    }

    void loadSyncStatus();

    function handleSyncRefresh() {
      void loadSyncStatus();
    }

    window.addEventListener(SYNC_REFRESH_EVENT, handleSyncRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener(SYNC_REFRESH_EVENT, handleSyncRefresh);
    };
  }, []);

  const isActive = (path: string) =>
    path === "/" ? pathname === "/" : pathname.startsWith(path);

  const initials = user?.displayName
    ?.split(/[\s,]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "YC";

  const syncLabel = syncStatus?.localStatus === "saved_locally" ? "SAVED LOCALLY" : "LOCAL IDLE";
  const syncMeta = syncStatus
    ? `${syncStatus.databaseBackend.toUpperCase()} • ${syncStatus.storageBackend.toUpperCase()}`
    : "SYNC OFFLINE";

  const syncTimestamp = syncStatus?.lastLocalWriteAt || syncStatus?.lastSyncAttemptAt;
  const syncTimestampLabel = syncTimestamp
    ? new Date(syncTimestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "No recent save";

  async function handleSyncAttempt() {
    setSyncBusy(true);
    try {
      const status = await pushSyncStatus();
      setSyncStatus(status);
    } finally {
      setSyncBusy(false);
    }
  }

  if (authLoading) return <div className="p-8 text-sm text-muted-foreground">Loading LabForge…</div>;
  if (authError) return <div role="alert" className="p-8 text-red-300">{authError}</div>;
  if (!user && authMode === "local") return <LocalSignIn setup={setupRequired} />;

  return (
    <div
      className="flex h-screen overflow-hidden bg-background text-foreground"
      style={{ fontFamily: "'JetBrains Mono', monospace" }}
    >
      {/* Sidebar */}
      <aside className="w-14 md:w-52 flex-shrink-0 border-r border-border bg-card flex flex-col">
        {/* Logo */}
        <div className="px-4 py-4 border-b border-border flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-brand-ink" />
          <div className="hidden md:block">
            <div className="text-[15px] font-mono font-semibold text-foreground tracking-tight">NMR lab</div>
            <div className="text-[13px] font-mono text-muted-foreground tracking-widest">v0.9.4</div>
          </div>
        </div>

        {/* Primary nav */}
        <nav className="flex-1 py-3 px-2 space-y-0.5 overflow-y-auto">
          {NAV.map(({ path, label, icon: Icon }) => (
            <Link
              key={path}
              to={path}
              aria-label={label}
              title={label}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-sm text-[14px] font-mono tracking-wider transition-all duration-100 group ${
                isActive(path)
                  ? "bg-[#00c9a7]/10 text-brand-ink border border-[#00c9a7]/25"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary border border-transparent"
              }`}
            >
              <Icon className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="hidden flex-1 md:inline">{label}</span>
              {isActive(path) && <ChevronRight className="hidden w-3 h-3 opacity-60 md:block" />}
            </Link>
          ))}

        </nav>

        <div className="border-t border-border px-2 py-2"><ThemeToggle /></div>

        {/* Footer */}
        <div className="hidden px-4 py-3 border-t border-border md:block">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-sm bg-[#00c9a7]/20 border border-[#00c9a7]/30 flex items-center justify-center">
              <span className="text-[13px] font-mono text-brand-ink font-semibold">{initials}</span>
            </div>
            <div>
              <div className="text-[14px] font-mono text-foreground">{user?.displayName ?? "Chen, Y."}</div>
              <div className="text-[13px] font-mono text-muted-foreground">{user?.role ?? "professor"}</div>
            </div>
          </div>
          {syncStatus?.authBackend === "local" && <button type="button" onClick={() => void logoutLocalAccount().then(() => window.location.reload())} className="mt-3 flex items-center gap-2 text-[13px] text-muted-foreground hover:text-foreground"><LogOut className="h-3 w-3" />SIGN OUT</button>}
          <div className="mt-3 rounded-sm border border-border bg-secondary/30 px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-mono tracking-widest text-brand-ink">{syncLabel}</div>
                <div className="text-[12px] font-mono text-muted-foreground">{syncMeta}</div>
              </div>
              <button
                type="button"
                onClick={() => void handleSyncAttempt()}
                disabled={syncBusy}
                className="inline-flex items-center gap-1 rounded-sm border border-border px-1.5 py-1 text-[12px] font-mono text-muted-foreground transition hover:text-foreground disabled:opacity-50"
              >
                <RefreshCcw className={`h-3 w-3 ${syncBusy ? "animate-spin" : ""}`} />
                SYNC
              </button>
            </div>
            <div className="mt-1 text-[12px] font-mono text-muted-foreground">
              {syncStatus?.pendingChanges ?? 0} pending • {syncTimestampLabel}
            </div>
            <div className="mt-1 text-[12px] font-mono text-muted-foreground line-clamp-3">
              {syncStatus?.message ?? "Sync status unavailable."}
            </div>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-y-auto min-w-0">
        <Outlet />
      </main>
    </div>
  );
}
