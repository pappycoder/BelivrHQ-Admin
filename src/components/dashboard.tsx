"use client";
import GlassDisclosure from "./glass-disclosure";
import AccountDeletion from "./account-deletion";
import AccountMonitor from "./account-monitor";
import BackupPanel from "./backup-panel";
import Brand from "./brand";
import ThemeSwitch from "./theme-switch";
import CopyButton from "./copy-button";
import Notification from "./notification";
import ApplicationSuperuser from "./application-superuser";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  FileClock,
  Filter,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
  Workflow,
  X,
  AlertTriangle,
  Pencil,
} from "lucide-react";
import Access, { type Account, type Session } from "./access";
import Modal from "./modal";
import DataGrid, { type GridRow } from "./data-grid";
import { Bars, Trend, bytes } from "./charts";
import { request, message, RequestError } from "../lib/client";
import { exportData, downloadEncryptedBackup } from "../lib/exports";
import type { Table, Column, ReadInput } from "../server/database";
import type { Action } from "../server/actions";
type View =
  | "backups"
  | "acquisition"
  | "account-usage"
  | "account-deletion"
  | "overview"
  | "tables"
  | "analytics"
  | "superusers"
  | "administrators"
  | "transfers"
  | "audit"
  | "profile";
type Overview = {
  at: string;
  environment: string;
  project: string;
  databaseBytes: number;
  tableCount: number;
  estimatedRows: number;
  exactRows?: number | null;
  countKind?: "exact" | "estimate";
  indexBytes: number;
  deadRows: number;
  connections: number;
  cacheHitPercent: number | null;
  commits: number;
  rollbacks: number;
  rollbackPercent: number | null;
  deadlocks: number;
  tempBytes: number;
  statsResetAt: string | null;
  storage: { files: number; bytes: number };
  activity: { state: string; count: number }[];
  tables: Table[];
  observations: GridRow[];
  limitations: string[];
};
type Records = {
  table: Table;
  columns: string[];
  rows: { values: GridRow; key: GridRow; version: string }[];
  hasMore: boolean;
  totalRows: number;
  matchedRows: number;
  limit: number;
  at: string;
};
type Confirmation = {
  id: string;
  phrase: string;
  expiresAt: number;
  environment: string;
  resource: string;
  action: Action;
  warning: string;
};
type Pending = {
  confirmation: Confirmation;
  action: Action;
  payload: unknown;
  done?: (result: unknown) => void | Promise<void>;
};
type Analytics = {
  table: Table;
  indexes: GridRow[];
  columns: GridRow[];
  growth: { day: string; count: number }[];
  at: string;
};
const views: {
  id: View;
  title: string;
  icon: typeof Database;
  description: string;
  owner?: boolean;
}[] = [
  {
    id: "overview",
    title: "Overview",
    icon: LayoutDashboard,
    description: "A clear view of your database health and operations.",
  },
  {
    id: "tables",
    title: "Database explorer",
    icon: Database,
    description:
      "Explore, filter and carefully manage your application records.",
  },
  {
    id: "acquisition",
    title: "Acquisition",
    icon: BarChart3,
    description:
      "Campaigns, registration sources and verified customer activation.",
  },
  {
    id: "account-usage",
    title: "Account usage",
    icon: Users,
    description: "Church usage, subscription plans and payment history.",
  },
  {
    id: "account-deletion",
    title: "Account deletion",
    icon: Trash2,
    description: "Review and permanently remove church or Auth-owned records.",
    owner: true,
  },
  {
    id: "analytics",
    title: "Analytics",
    icon: BarChart3,
    description: "Understand table growth, index usage and data quality.",
  },
  {
    id: "superusers",
    title: "Application superusers",
    icon: ShieldCheck,
    description:
      "Create approved BelivrHQ application superusers in live or staging.",
    owner: true,
  },
  {
    id: "administrators",
    title: "Administrators",
    icon: Users,
    description: "Manage the people trusted to operate this dashboard.",
    owner: true,
  },
  {
    id: "backups",
    title: "Recovery backups",
    icon: ShieldCheck,
    description:
      "Create and download encrypted recovery ZIPs for the selected environment.",
    owner: true,
  },
  {
    id: "transfers",
    title: "Database transfers",
    icon: ArrowLeftRight,
    description: "Refresh staging from live with verified recovery backups.",
    owner: true,
  },
  {
    id: "audit",
    title: "Audit trail",
    icon: FileClock,
    description: "A signed record of administrative decisions and outcomes.",
    owner: true,
  },
  {
    id: "profile",
    title: "My account",
    icon: Settings2,
    description: "Your administrator details, security and access.",
  },
];
const initialQuery: Omit<ReadInput, "table"> = {
  filters: [],
  direction: "asc",
  page: 0,
  pageSize: 25,
};
export default function Dashboard() {
  const [backupRefresh, setBackupRefresh] = useState(0);
  const [inviteDelivery, setInviteDelivery] = useState<{
    email: string;
    delivery: string;
  } | null>(null);
  const [session, setSessionState] = useState<Session | null>(null),
    [setup, setSetup] = useState(false),
    [loading, setLoading] = useState(true),
    [fatal, setFatal] = useState(""),
    [invitation, setInvitation] = useState("");
  const [view, setView] = useState<View>("overview"),
    [overview, setOverview] = useState<Overview | null>(null),
    [catalog, setCatalog] = useState<Table[]>([]),
    [tableId, setTableId] = useState(""),
    [tableSearch, setTableSearch] = useState("");
  const [acquisition, setAcquisition] = useState<{
    environment: string;
    start: string;
    end: string;
    cohorts: GridRow[];
    observations: GridRow[];
  } | null>(null);
  const [acquisitionStart, setAcquisitionStart] = useState(() =>
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
  );
  const [acquisitionEnd, setAcquisitionEnd] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [records, setRecords] = useState<Records | null>(null),
    [query, setQuery] = useState(initialQuery),
    [selection, setSelection] = useState(new Set<string>()),
    [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [administrators, setAdministrators] = useState<{
      accounts: Account[];
      invites: GridRow[];
    }>({ accounts: [], invites: [] }),
    [audit, setAudit] = useState<{ rows: GridRow[]; total: number }>({
      rows: [],
      total: 0,
    }),
    [jobs, setJobs] = useState<{
      rows: GridRow[];
      workerOnline: boolean;
      workerSeen: number;
    }>({ rows: [], workerOnline: false, workerSeen: 0 });
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState<{ message: string; error: boolean } | null>(
      null,
    ),
    [pending, setPending] = useState<Pending | null>(null),
    [typed, setTyped] = useState("");
  const [mfa, setMfa] = useState(false),
    [code, setCode] = useState(""),
    [deferred, setDeferred] = useState<(() => void) | null>(null),
    [editor, setEditor] = useState<"create" | "update" | null>(null),
    [inviteModal, setInviteModal] = useState(false),
    [inviteURL, setInviteURL] = useState(""),
    [profile, setProfile] = useState<Account | null>(null);
  const [maintenance, setMaintenance] = useState(false),
    [backupAcknowledged, setBackup] = useState(false),
    [freePlans, setFreePlans] = useState(false),
    [monitor, setMonitor] = useState(false),
    [now, setNow] = useState(() => Date.now());
  const environment = session?.environment,
    environmentRef = useRef(environment);
  environmentRef.current = environment;
  const identityRef = useRef("");
  const applySession = useCallback((next: Session | null) => {
    const identity = next ? next.account.id + ":" + next.environment : "";
    if (identityRef.current !== identity) {
      setView("overview");
      setOverview(null);
      setAcquisition(null);
      setCatalog([]);
      setRecords(null);
      setAnalytics(null);
      setSelection(new Set());
      setTableId("");
      setQuery(initialQuery);
      setAdministrators({ accounts: [], invites: [] });
      setAudit({ rows: [], total: 0 });
      setJobs({ rows: [], workerOnline: false, workerSeen: 0 });
      setPending(null);
      setInviteURL("");
      setProfile(null);
      setEditor(null);
      setMfa(false);
      setDeferred(null);
    }
    identityRef.current = identity;
    setSessionState(next);
  }, []);
  const notify = useCallback(
    (text: string, error = false) => setNotice({ message: text, error }),
    [],
  );
  const dismissNotice = useCallback(() => setNotice(null), []);
  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof RequestError && e.status === 401) {
        applySession(null);
        setRecords(null);
      }
      if (
        e instanceof RequestError &&
        e.status === 409 &&
        /environment.*changed|selected environment/i.test(e.message)
      )
        void request<Session>("session")
          .then(applySession)
          .catch(() => applySession(null));
      notify(message(e), true);
    },
    [notify, applySession],
  );
  const loadSession = useCallback(async () => {
    try {
      const state = await request<Session>("session");
      applySession(state);
      setSetup(false);
      setLoading(false);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) applySession(null);
      else setFatal(message(e));
      setLoading(false);
    }
  }, [applySession]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1)),
      invite = params.get("invite");
    if (invite) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    request<{ setupRequired: boolean }>("status")
      .then((s) => {
        if (invite) setInvitation(invite);
        setSetup(s.setupRequired);
        if (s.setupRequired) setLoading(false);
        else void loadSession();
      })
      .catch((e) => {
        if (invite) setInvitation(invite);
        setFatal(message(e));
        setLoading(false);
      });
  }, [loadSession]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => {
        applySession(null);
        setRecords(null);
        notify("Your session expired. Sign in again.", true);
      },
      Math.max(0, session.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [session, notify, applySession]);
  const navigateView = useCallback((next: View) => {
    setView(next);
    setRecords(null);
    setSelection(new Set());
    setQuery(initialQuery);
    setAnalytics(null);
  }, []);
  const reload = useCallback(async () => {
    if (!environment) return;
    const selected = environment,
      scope = identityRef.current;
    try {
      if (view === "overview") {
        const data = await request<Overview>("overview", selected);
        if (
          environmentRef.current === selected &&
          identityRef.current === scope
        ) {
          setOverview(data);
          setCatalog(data.tables);
        }
      } else if (view === "tables" || view === "analytics") {
        const data = await request<Table[]>("catalog", selected);
        if (
          environmentRef.current === selected &&
          identityRef.current === scope
        ) {
          setCatalog(data);
          setTableId((id) =>
            data.some((t) => t.id === id)
              ? id
              : data.find((t) => t.schema === "public")?.id ||
                data[0]?.id ||
                "",
          );
        }
      } else if (view === "administrators") {
        const data = await request<typeof administrators>(
          "administrators",
          selected,
        );
        if (identityRef.current === scope) setAdministrators(data);
      } else if (view === "audit") {
        const data = await request<typeof audit>("audit", selected);
        if (identityRef.current === scope) setAudit(data);
      } else if (view === "transfers") {
        const data = await request<typeof jobs>("jobs", selected);
        if (identityRef.current === scope) setJobs(data);
      }
    } catch (e) {
      if (identityRef.current === scope) fail(e);
    }
  }, [environment, view, fail]);
  useEffect(() => {
    if (!session) return;
    // Skip superseded views before starting their asynchronous remote refresh.
    let active = true;
    queueMicrotask(() => {
      if (active) void reload();
    });
    return () => {
      active = false;
    };
  }, [session?.environment, view, reload, session?.account.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (view !== "analytics" || !tableId || !environment) return;
    const selected = environment;
    request<Analytics>(
      "analytics?table=" + encodeURIComponent(tableId),
      selected,
    )
      .then((data) => {
        if (environmentRef.current === selected) setAnalytics(data);
      })
      .catch(fail);
  }, [view, tableId, environment, fail]);
  useEffect(() => {
    if (!session || (!monitor && view !== "transfers")) return;
    const timer = setInterval(
      () => {
        if (document.visibilityState === "visible") void reload();
      },
      view === "transfers" ? 10000 : 60000,
    );
    return () => clearInterval(timer);
  }, [monitor, view, session, reload]);
  async function confirm(
    action: Action,
    payload: unknown,
    done?: Pending["done"],
  ) {
    if (!environment) return;
    setBusy(true);
    const scope = identityRef.current;
    try {
      const confirmation = await request<Confirmation>(
        "confirmations",
        environment,
        { action, payload },
      );
      if (identityRef.current === scope) {
        setTyped("");
        setPending({ confirmation, action, payload, done });
      }
    } catch (e) {
      if (
        e instanceof RequestError &&
        /Verify your current MFA/.test(e.message)
      ) {
        setDeferred(() => () => void confirm(action, payload, done));
        setCode("");
        setMfa(true);
      } else fail(e);
    } finally {
      setBusy(false);
    }
  }
  async function execute() {
    if (!pending || !environment) return;
    const scope = identityRef.current;
    setBusy(true);
    try {
      const result = await request<{ environment: string; result: unknown }>(
        "actions",
        environment,
        {
          id: pending.confirmation.id,
          phrase: typed,
          action: pending.action,
          payload: pending.payload,
        },
      );
      if (identityRef.current !== scope) return;
      const done = pending.done;
      setPending(null);
      setTyped("");
      notify("Action completed and recorded in the audit trail.");
      await done?.(result.result);
    } catch (e) {
      setPending(null);
      setTyped("");
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  async function exportKind(
    kind:
      | "records"
      | "overview"
      | "analytics"
      | "audit"
      | "jobs"
      | "administrators"
      | "invitations",
    format: "pdf" | "xlsx",
    selectedTable?: string,
  ) {
    const payload = {
      kind,
      format,
      ...(kind === "records"
        ? {
            query: selectedTable
              ? { table: selectedTable, page: 0, pageSize: 100 }
              : { table: tableId, ...query },
          }
        : {}),
      ...(kind === "analytics" ? { table: selectedTable || tableId } : {}),
    };
    await confirm("export", payload, async (result) => {
      await exportData(
        format,
        result as GridRow,
        ["audit", "jobs", "administrators", "invitations"].includes(kind)
          ? "global-control"
          : environment!,
      );
      notify(`Your ${format.toUpperCase()} export is ready.`);
    });
  }
  async function readRecords(page = query.page) {
    const selected = environment,
      scope = identityRef.current;
    await confirm(
      "read",
      { table: tableId, ...query, page },
      async (result) => {
        const data = result as Records;
        setRecords(data);
        setCatalog((tables) =>
          tables.map((t) => (t.id === data.table.id ? data.table : t)),
        );
        setSelection(new Set());
        setQuery((q) => ({ ...q, page }));
        notify("Records and exact count refreshed.");
        if (view === "analytics" && selected) {
          const metrics = await request<Analytics>(
            "analytics?table=" + encodeURIComponent(data.table.id),
            selected,
          );
          if (
            identityRef.current === scope &&
            environmentRef.current === selected
          )
            setAnalytics(metrics);
        }
      },
    );
  }
  async function readAcquisition() {
    const selected = environment;
    await confirm(
      "acquisition-read",
      { start: acquisitionStart, end: acquisitionEnd },
      async (result) => {
        setAcquisition({
          ...(result as { cohorts: GridRow[]; observations: GridRow[] }),
          environment: selected!,
          start: acquisitionStart,
          end: acquisitionEnd,
        });
      },
    );
  }
  async function refresh() {
    if (view === "backups") {
      setBackupRefresh((n) => n + 1);
      return;
    }
    if (view === "overview") {
      await confirm("overview-refresh", {}, (result) => {
        const data = result as Overview;
        setOverview((previous) => ({
          ...data,
          observations: previous?.observations || [],
        }));
        setCatalog(data.tables);
        notify("Overview and exact table counts refreshed.");
      });
      return;
    }
    if (view === "acquisition") {
      await readAcquisition();
      return;
    }
    if (
      (view === "tables" || view === "analytics") &&
      tableId &&
      table?.mode !== "metadata"
    ) {
      await readRecords(0);
      return;
    }
    setBusy(true);
    try {
      await reload();
    } finally {
      setBusy(false);
    }
  }
  async function verifyMfa(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await request("auth/verify", environment, { code });
      setMfa(false);
      setCode("");
      await loadSession();
      const next = deferred;
      setDeferred(null);
      next?.();
      notify("MFA verified for the next five minutes.");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  const table = catalog.find((t) => t.id === tableId),
    owner = session?.account.role === "owner",
    canWrite =
      !!session &&
      session.account.role !== "viewer" &&
      (environment !== "live" || session.liveUnlockedUntil > now);
  const selectedRows =
    records?.rows.filter((_, i) => selection.has(String(i))) || [];
  const current = views.find((v) => v.id === view)!;
  const exports = (kind: Parameters<typeof exportKind>[0]) => (
    <div className="button-group">
      <button
        className="button"
        disabled={busy}
        onClick={() => void exportKind(kind, "xlsx")}
      >
        <ArrowDownToLine size={15} /> XLSX
      </button>
      <button
        className="button"
        disabled={busy}
        onClick={() => void exportKind(kind, "pdf")}
      >
        PDF
      </button>
    </div>
  );
  if (loading)
    return (
      <div className="loading-screen">
        <ThemeSwitch />
        <Brand subtitle={false} />
        <p>Opening your private workspace…</p>
      </div>
    );
  if (fatal)
    return (
      <div className="loading-screen">
        <ThemeSwitch />
        <ShieldCheck size={36} />
        <h1>Private setup required</h1>
        <p>{fatal}</p>
        <p className="muted">
          Prepare the private configuration with <code>npm run admin:init</code>
          , then use the configured loopback address.
        </p>
        <button className="button" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    );
  if (!session)
    return (
      <Access
        setup={setup}
        invitation={invitation}
        onSuccess={() => {
          setInvitation("");
          void loadSession();
        }}
      />
    );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <div className="workspace-pill">
          <ShieldCheck size={17} />
          <div>
            Platform workspace
            <small>
              {owner ? "Owner access" : session.account.role + " access"}
            </small>
          </div>
          <ChevronDown size={14} />
        </div>
        <span className="nav-label">WORKSPACE</span>
        <nav>
          {views
            .filter((v) => !v.owner || owner)
            .map((v) => (
              <button
                key={v.id}
                onClick={() => {
                  navigateView(v.id);
                  setNotice(null);
                }}
                className={view === v.id ? "active" : ""}
              >
                <v.icon size={18} />
                {v.title}
                {v.id === "transfers" &&
                  jobs.rows.some((j) => j.status === "running") && (
                    <span className="nav-count">1</span>
                  )}
              </button>
            ))}
        </nav>
        <div className="sidebar-footer">
          <div className="sidebar-safety">
            <LockKeyhole size={17} />
            <div>
              Every action, accounted for
              <small>Explicit confirmation. Signed audit history.</small>
            </div>
          </div>
          <button
            className="profile-pill"
            onClick={() => navigateView("profile")}
          >
            <span className="avatar">
              {session.account.name
                .split(" ")
                .map((n) => n[0])
                .slice(0, 2)
                .join("")}
            </span>
            <span>
              {session.account.name}
              <small>{session.account.role}</small>
            </span>
            <Settings2 size={17} />
          </button>
        </div>
      </aside>
      <div className="app-content">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <ChevronRight size={13} />{" "}
            <strong>{current.title}</strong>
          </div>
          <div className="topbar-controls">
            <ThemeSwitch />
            <span className="secure-badge">
              <ShieldCheck size={14} /> Secure session
            </span>
            <label className={`environment-picker ${environment}`}>
              <span className="status-dot" />
              <select
                aria-label="Database environment"
                value={environment}
                disabled={busy}
                onChange={(e) =>
                  void confirm(
                    "switch",
                    { environment: e.target.value },
                    async () => {
                      setRecords(null);
                      setOverview(null);
                      setAcquisition(null);
                      setTableId("");
                      setCatalog([]);
                      await loadSession();
                    },
                  )
                }
              >
                {(
                  session.availableEnvironments || session.account.environments
                ).map((env) => (
                  <option key={env} value={env}>
                    {env === "live" ? "Live database" : "Staging database"}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </label>
            <button
              className="icon-button"
              title="Sign out"
              aria-label="Sign out"
              onClick={async () => {
                try {
                  await request("auth/logout", environment, {});
                  applySession(null);
                  setRecords(null);
                  setOverview(null);
                  setAcquisition(null);
                } catch (e) {
                  fail(e);
                }
              }}
            >
              <LogOut size={18} />
            </button>
          </div>
        </header>
        <main className="workspace">
          <div className="page-heading">
            <div>
              <span className="eyebrow">
                BELIVRHQ / {environment?.toUpperCase()}
              </span>
              <h1>{current.title}</h1>
              <p>{current.description}</p>
            </div>
            <div className="page-actions">
              {view === "overview" && exports("overview")}
              {!["account-usage", "account-deletion"].includes(view) && (
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  <RefreshCw size={15} /> Refresh
                </button>
              )}
            </div>
          </div>
          <div className={`environment-banner ${environment}`}>
            <div>
              <Database size={16} />
              <span>
                <strong>
                  {environment === "live"
                    ? "Live environment"
                    : "Staging environment"}
                </strong>{" "}
                ·{" "}
                {environment === "live"
                  ? canWrite
                    ? "Live edits temporarily unlocked"
                    : "Live records are locked for editing"
                  : "Isolated from live data"}
              </span>
            </div>
            <span>
              {environment === "live" && owner && !canWrite ? (
                <button
                  className="text-button"
                  onClick={() =>
                    void confirm("unlock-live", {}, async () => {
                      await loadSession();
                    })
                  }
                >
                  Unlock live edits for 5 minutes <LockKeyhole size={13} />
                </button>
              ) : (
                <>
                  <ShieldCheck size={14} />{" "}
                  {environment === "live"
                    ? "Explicit owner confirmation required"
                    : "Transfers always target staging"}
                </>
              )}
            </span>
          </div>
          <Notification notice={notice} dismiss={dismissNotice} />
          {view === "account-deletion" &&
            environment &&
            session.account.role === "owner" && (
              <AccountDeletion
                key={session.account.id + ":" + environment}
                environment={environment}
                confirm={confirm}
                busy={busy}
              />
            )}
          {view === "account-usage" && environment && (
            <AccountMonitor
              key={session.account.id + ":" + environment}
              environment={environment}
              confirm={confirm}
              busy={busy}
            />
          )}
          {view === "acquisition" && (
            <section className="card acquisition-report">
              <h2>Acquisition</h2>
              <p>
                Visitor observations cover analytics-consenting browsers only.
                Unknown means no supplied campaign/referral. Payments are
                server-verified; email clicks measure intent, not messages
                received. Activation requires a member plus attendance or
                successful giving within 30 days. Percentages use mature cohorts
                only.
              </p>
              <div className="acquisition-filters">
                <label>
                  From{" "}
                  <input
                    type="date"
                    value={acquisitionStart}
                    onChange={(e) => {
                      setAcquisition(null);
                      setAcquisitionStart(e.target.value);
                    }}
                  />
                </label>
                <label>
                  Through{" "}
                  <input
                    type="date"
                    value={acquisitionEnd}
                    onChange={(e) => {
                      setAcquisition(null);
                      setAcquisitionEnd(e.target.value);
                    }}
                  />
                </label>
                <button
                  className="button primary"
                  disabled={busy || !acquisitionStart || !acquisitionEnd}
                  onClick={() => void readAcquisition()}
                >
                  Load acquisition report
                </button>
              </div>
              <p>
                Dates use UTC. Results are limited to 500 groups per table.
                Labelled BHQ-ACCEPTANCE-, BHQ-CAPACITY- and BHQ-RESTORE- church
                fixtures are excluded from conversion cohorts.
              </p>
              <DataGrid
                label="Acquisition cohorts"
                selectable={false}
                rows={
                  acquisition &&
                  acquisition.environment === environment &&
                  acquisition.start === acquisitionStart &&
                  acquisition.end === acquisitionEnd
                    ? acquisition.cohorts
                    : []
                }
                columns={[
                  "source",
                  "campaign",
                  "referral_source",
                  "registrations",
                  "verified_paid_churches",
                  "activated_within_30_days",
                  "mature_cohort",
                  "activation_percent",
                ]}
                empty="Load a confirmed report for the selected environment and dates."
              />
              <DataGrid
                label="Consented visitor observations"
                selectable={false}
                rows={
                  acquisition &&
                  acquisition.environment === environment &&
                  acquisition.start === acquisitionStart &&
                  acquisition.end === acquisitionEnd
                    ? acquisition.observations
                    : []
                }
                columns={["day", "event", "source", "campaign", "observations"]}
              />
            </section>
          )}
          {view === "backups" && environment && (
            <BackupPanel
              key={`${environment}:${backupRefresh}`}
              environment={environment}
              busy={busy}
              confirm={confirm}
              notify={notify}
              fail={fail}
            />
          )}
          {view === "overview" && (
            <>
              <div className="stats-grid">
                <Stat
                  label="Database size"
                  value={overview ? bytes(overview.databaseBytes) : "—"}
                  icon={Database}
                  note="Database + indexes + managed data"
                />
                <Stat
                  label={
                    overview?.countKind === "exact"
                      ? "Exact records"
                      : "Estimated records"
                  }
                  value={
                    (
                      overview?.exactRows ?? overview?.estimatedRows
                    )?.toLocaleString() || "—"
                  }
                  icon={BarChart3}
                  note={`${overview?.tableCount ?? "—"} tables · ${overview?.countKind === "exact" ? "confirmed snapshot" : "planner estimates; Refresh for exact counts"}`}
                />
                <Stat
                  label="Active connections"
                  value={overview?.connections.toLocaleString() || "—"}
                  icon={Activity}
                  note="Current PostgreSQL connections"
                />
                <Stat
                  label="Cache hit ratio"
                  value={
                    overview?.cacheHitPercent == null
                      ? "—"
                      : overview.cacheHitPercent.toFixed(2) + "%"
                  }
                  icon={ShieldCheck}
                  note="Since database statistics reset"
                />
              </div>
              <div className="two-columns">
                <section className="card">
                  <div className="card-heading">
                    <div>
                      <h2>Database activity</h2>
                      <p>Observed transaction counters over time</p>
                    </div>
                    <label className="check-label small">
                      <input
                        type="checkbox"
                        checked={monitor}
                        onChange={(e) => setMonitor(e.target.checked)}
                      />{" "}
                      Observe every minute
                    </label>
                  </div>
                  <Trend
                    points={(overview?.observations || []).map((p) => ({
                      label: new Date(String(p.at)).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      }),
                      value: Number(p.commits || 0),
                    }))}
                  />
                  <div className="chart-legend">
                    <span>
                      <i /> Committed transactions
                    </span>
                    <small>Collected while this dashboard is open</small>
                  </div>
                </section>
                <section className="card">
                  <div className="card-heading">
                    <div>
                      <h2>Largest tables</h2>
                      <p>Storage distribution, including indexes</p>
                    </div>
                    <span className="badge">Top 6</span>
                  </div>
                  <Bars
                    data={[...(overview?.tables || [])]
                      .sort((a, b) => b.bytes - a.bytes)
                      .slice(0, 6)
                      .map((t) => ({ label: t.name, value: t.bytes }))}
                    format={bytes}
                  />
                </section>
              </div>
              <div className="three-columns">
                <section className="card">
                  <div className="card-heading">
                    <div>
                      <h2>Health signals</h2>
                      <p>Current observation window</p>
                    </div>
                    <Activity size={18} />
                  </div>
                  <Signal
                    label="Database connection"
                    value={overview ? "Available" : "Not checked"}
                    good={!!overview}
                  />
                  <Signal
                    label="Deadlocks"
                    value={overview?.deadlocks.toLocaleString() ?? "—"}
                    good={overview?.deadlocks === 0}
                  />
                  <Signal
                    label="Rollback ratio"
                    value={
                      overview?.rollbackPercent == null
                        ? "—"
                        : overview.rollbackPercent.toFixed(2) + "%"
                    }
                    good={
                      overview?.rollbackPercent != null &&
                      overview.rollbackPercent < 5
                    }
                  />
                  <Signal
                    label="Dead-row estimate"
                    value={overview?.deadRows.toLocaleString() ?? "—"}
                    good={
                      !!overview &&
                      overview.deadRows < overview.estimatedRows * 0.2
                    }
                  />
                </section>
                <section className="card">
                  <div className="card-heading">
                    <div>
                      <h2>Storage & indexes</h2>
                      <p>Measured database metadata</p>
                    </div>
                    <Database size={18} />
                  </div>
                  <div className="resource-number">
                    {overview ? bytes(overview.storage.bytes) : "—"}
                    <small>
                      uploaded file bytes · {overview?.storage.files ?? "—"}{" "}
                      objects
                    </small>
                  </div>
                  <div className="resource-pair">
                    <span>Table indexes</span>
                    <strong>
                      {overview ? bytes(overview.indexBytes) : "—"}
                    </strong>
                  </div>
                  <div className="resource-pair">
                    <span>Temporary data written</span>
                    <strong>
                      {overview ? bytes(overview.tempBytes) : "—"}
                    </strong>
                  </div>
                  <div className="resource-pair">
                    <span>Planner statistics</span>
                    <span className="badge">Estimates</span>
                  </div>
                </section>
                <section className="card insight-card">
                  <span className="eyebrow">OPERATOR NOTES</span>
                  <h2>Know what the numbers mean.</h2>
                  <p>
                    {overview &&
                    overview.cacheHitPercent !== null &&
                    overview.cacheHitPercent < 95
                      ? "The observed cache hit ratio is below 95%. Review the workload and index usage before changing infrastructure."
                      : "Use table analytics to review growth, index usage and planner statistics before making database changes."}
                  </p>
                  <p className="small muted">
                    CPU, memory, provider billing and distributed traces are not
                    inferred from database counters.
                  </p>
                  <button
                    className="text-button"
                    onClick={() => navigateView("analytics")}
                  >
                    Explore analytics <ArrowRight size={15} />
                  </button>
                </section>
              </div>
              <section className="card">
                <div className="card-heading">
                  <div>
                    <h2>Table overview</h2>
                    <p>
                      All schemas · Refresh for exact counts. Public table
                      exports contain up to 10,000 redacted records; managed
                      table exports contain metadata.
                    </p>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => navigateView("tables")}
                  >
                    Open explorer <ArrowRight size={15} />
                  </button>
                </div>
                <DataGrid
                  label="Database tables"
                  selectable={false}
                  rowActions={(row) => {
                    const table = overview?.tables.find((t) => t.id === row.id);
                    return (
                      <div className="button-group">
                        {(["xlsx", "pdf"] as const).map((format) => (
                          <button
                            key={format}
                            className="button"
                            disabled={busy || !table}
                            aria-label={`Export ${String(row.id)} ${table?.mode === "metadata" ? "metadata" : "records"} as ${format.toUpperCase()}`}
                            onClick={() =>
                              void exportKind(
                                table?.mode === "metadata"
                                  ? "analytics"
                                  : "records",
                                format,
                                String(row.id),
                              )
                            }
                          >
                            {format.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    );
                  }}
                  columns={[
                    "table",
                    "schema",
                    "rows",
                    "count_type",
                    "total_size",
                    "indexes",
                    "access",
                  ]}
                  rows={(overview?.tables || []).map((t) => ({
                    id: t.id,
                    table: t.name,
                    schema: t.schema,
                    rows: t.exactRows ?? t.estimatedRows,
                    count_type:
                      t.exactRows === undefined ? "Estimate" : "Exact",
                    total_size: bytes(t.bytes),
                    indexes: bytes(t.indexBytes),
                    access: t.mode,
                  }))}
                />
              </section>
              {overview && (
                <p className="source-note">
                  Last observed {new Date(overview.at).toLocaleString()} ·
                  statistics reset{" "}
                  {overview.statsResetAt
                    ? new Date(overview.statsResetAt).toLocaleString()
                    : "not reported"}
                  . {overview.limitations[0]}
                </p>
              )}
            </>
          )}
          {(view === "tables" || view === "analytics") && (
            <>
              <div className="explorer-controls">
                <div className="search-input">
                  <Search size={16} />
                  <input
                    aria-label="Find a table"
                    placeholder="Find a table…"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                  />
                </div>
                <select
                  aria-label="Selected table"
                  value={tableId}
                  onChange={(e) => {
                    setTableId(e.target.value);
                    setRecords(null);
                    setSelection(new Set());
                    setQuery(initialQuery);
                  }}
                >
                  {catalog
                    .filter((t) =>
                      t.id.toLowerCase().includes(tableSearch.toLowerCase()),
                    )
                    .map((t) => (
                      <option value={t.id} key={t.id}>
                        {t.id} · {t.mode}
                      </option>
                    ))}
                </select>
                {view === "analytics" && exports("analytics")}
              </div>
              {table && (
                <div className="table-summary">
                  <div>
                    <h2>{table.name}</h2>
                    <p>
                      {table.schema} schema{" "}
                      <span className="dot-separator">·</span>{" "}
                      {table.columns.length} columns{" "}
                      <span className="dot-separator">·</span>{" "}
                      {table.rls ? "RLS enabled" : "RLS not enabled"}
                    </p>
                  </div>
                  <div>
                    <span>
                      {(records?.table.id === table.id
                        ? records.totalRows
                        : table.estimatedRows
                      ).toLocaleString()}{" "}
                      <small>
                        {records?.table.id === table.id
                          ? "rows · exact count"
                          : "estimated rows"}
                      </small>
                    </span>
                    <span>
                      {bytes(table.bytes)} <small>total size</small>
                    </span>
                    <span
                      className={`badge ${table.mode === "editable" ? "green" : ""}`}
                    >
                      {table.mode === "editable"
                        ? "Business records"
                        : table.mode === "metadata"
                          ? "Managed · metrics only"
                          : "Protected · read only"}
                    </span>
                  </div>
                </div>
              )}
              {view === "tables" && table && (
                <>
                  <div className="card query-panel">
                    <div className="card-heading">
                      <div>
                        <h2>
                          <Filter size={16} /> Query filters
                        </h2>
                        <p>
                          Filters apply across the table. Loading records
                          requires confirmation.
                        </p>
                      </div>
                      <button
                        className="button small"
                        disabled={query.filters.length >= 20}
                        onClick={() =>
                          setQuery({
                            ...query,
                            filters: [
                              ...query.filters,
                              {
                                column:
                                  table.columns.find((c) => !c.secret)?.name ||
                                  "",
                                operator: "contains",
                                value: "",
                              },
                            ],
                          })
                        }
                      >
                        <Plus size={14} /> Add filter
                      </button>
                    </div>
                    {query.filters.map((f, index) => (
                      <div className="filter-row" key={index}>
                        <select
                          aria-label={`Filter ${index + 1} column`}
                          value={f.column}
                          onChange={(e) =>
                            setQuery({
                              ...query,
                              filters: query.filters.map((v, i) =>
                                i === index
                                  ? { ...v, column: e.target.value }
                                  : v,
                              ),
                            })
                          }
                        >
                          {table.columns
                            .filter((c) => !c.secret)
                            .map((c) => (
                              <option key={c.name}>{c.name}</option>
                            ))}
                        </select>
                        <select
                          aria-label={`Filter ${index + 1} operator`}
                          value={f.operator}
                          onChange={(e) =>
                            setQuery({
                              ...query,
                              filters: query.filters.map((v, i) =>
                                i === index
                                  ? {
                                      ...v,
                                      operator: e.target
                                        .value as typeof f.operator,
                                      value: e.target.value === "in" ? [] : "",
                                    }
                                  : v,
                              ),
                            })
                          }
                        >
                          {[
                            "contains",
                            "eq",
                            "neq",
                            "in",
                            "gt",
                            "gte",
                            "lt",
                            "lte",
                            "null",
                            "notnull",
                          ].map((op) => (
                            <option key={op}>{op}</option>
                          ))}
                        </select>
                        <input
                          aria-label={`Filter ${index + 1} value`}
                          disabled={
                            f.operator === "null" || f.operator === "notnull"
                          }
                          placeholder={
                            f.operator === "in"
                              ? "comma-separated values"
                              : "Filter value"
                          }
                          value={
                            Array.isArray(f.value)
                              ? f.value.join(",")
                              : f.value || ""
                          }
                          onChange={(e) =>
                            setQuery({
                              ...query,
                              filters: query.filters.map((v, i) =>
                                i === index
                                  ? {
                                      ...v,
                                      value:
                                        f.operator === "in"
                                          ? e.target.value
                                              .split(",")
                                              .map((v) => v.trim())
                                              .filter(Boolean)
                                          : e.target.value,
                                    }
                                  : v,
                              ),
                            })
                          }
                        />
                        <button
                          className="icon-button"
                          aria-label={`Remove filter ${index + 1}`}
                          onClick={() =>
                            setQuery({
                              ...query,
                              filters: query.filters.filter(
                                (_, i) => i !== index,
                              ),
                            })
                          }
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ))}
                    <div className="query-footer">
                      <label>
                        Rows per page{" "}
                        <select
                          value={query.pageSize}
                          onChange={(e) =>
                            setQuery({
                              ...query,
                              pageSize: Number(e.target.value),
                              page: 0,
                            })
                          }
                        >
                          {[25, 50, 100].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                      </label>
                      <button
                        className="button primary"
                        disabled={busy || table.mode === "metadata"}
                        onClick={() => void readRecords(0)}
                      >
                        <Search size={15} /> Load records
                      </button>
                    </div>
                  </div>
                  <section className="card">
                    <div className="card-heading">
                      <div>
                        <h2>Records</h2>
                        <p>{table.reason}</p>
                      </div>
                      <div className="button-group">
                        {exports("records")}
                        <button
                          className="button primary"
                          disabled={
                            busy || !canWrite || table.mode !== "editable"
                          }
                          onClick={() => setEditor("create")}
                        >
                          <Plus size={15} /> Create record
                        </button>
                      </div>
                    </div>
                    {selection.size > 0 && (
                      <div className="selection-bar">
                        <span>
                          {selection.size} records selected on this page
                        </span>
                        <div className="button-group">
                          <button
                            className="button small"
                            disabled={!canWrite || table.mode !== "editable"}
                            onClick={() => setEditor("update")}
                          >
                            <Pencil size={14} /> Update selected
                          </button>
                          <button
                            className="button danger small"
                            disabled={
                              ["public.churches", "public.profiles"].includes(
                                table.id,
                              ) ||
                              !canWrite ||
                              table.mode !== "editable"
                            }
                            onClick={() =>
                              void confirm(
                                "delete",
                                {
                                  table: tableId,
                                  rows: selectedRows.map((r) => ({
                                    key: r.key,
                                    version: r.version,
                                  })),
                                },
                                () => {
                                  setRecords(null);
                                  setSelection(new Set());
                                },
                              )
                            }
                          >
                            <Trash2 size={14} /> Delete selected
                          </button>
                        </div>
                      </div>
                    )}
                    <DataGrid
                      label={
                        records
                          ? `Confirmed snapshot · ${new Date(records.at).toLocaleTimeString()}`
                          : "No records loaded"
                      }
                      rows={records?.rows.map((r) => r.values) || []}
                      columns={
                        records?.columns ||
                        table.columns
                          .filter((c) => !c.secret)
                          .map((c) => c.name)
                      }
                      selected={selection}
                      onSelect={setSelection}
                      rowKey={(row) =>
                        String(
                          records?.rows.findIndex((r) => r.values === row) ??
                            -1,
                        )
                      }
                      sort={query.sort}
                      direction={query.direction}
                      onSort={(column) => {
                        setQuery({
                          ...query,
                          sort: column,
                          direction:
                            query.sort === column && query.direction === "asc"
                              ? "desc"
                              : "asc",
                        });
                        notify(
                          "Sort changed. Load records to apply it across the table.",
                        );
                      }}
                      empty={
                        table.mode === "metadata"
                          ? "This provider-managed table exposes metrics only."
                          : records
                            ? "No records match these filters."
                            : "Choose your filters, then confirm Load records."
                      }
                    />
                    {records && (
                      <div className="pagination">
                        <span>
                          {records.matchedRows.toLocaleString()} matching
                          records · Page {query.page + 1} · up to{" "}
                          {records.limit} records · exports capped at 10,000
                          filtered rows
                        </span>
                        <div>
                          <button
                            className="button small"
                            disabled={!query.page || busy}
                            onClick={() => void readRecords(query.page - 1)}
                          >
                            <ChevronLeft size={14} /> Previous
                          </button>
                          <button
                            className="button small"
                            disabled={!records.hasMore || busy}
                            onClick={() => void readRecords(query.page + 1)}
                          >
                            Next <ChevronRight size={14} />
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                </>
              )}
              {view === "analytics" && table && (
                <>
                  <div className="stats-grid">
                    <Stat
                      label={
                        records?.table.id === table.id
                          ? "Records"
                          : "Estimated records"
                      }
                      value={(records?.table.id === table.id
                        ? records.totalRows
                        : table.estimatedRows
                      ).toLocaleString()}
                      icon={Database}
                      note={
                        records?.table.id === table.id
                          ? "Exact count from the confirmed refresh"
                          : "Planner estimate · not an exact count"
                      }
                    />
                    <Stat
                      label="Index storage"
                      value={bytes(table.indexBytes)}
                      icon={BarChart3}
                      note="All indexes for this table"
                    />
                    <Stat
                      label="Sequential scans"
                      value={table.scans.toLocaleString()}
                      icon={Activity}
                      note="Since PostgreSQL statistics reset"
                    />
                    <Stat
                      label="Estimated dead rows"
                      value={table.deadRows.toLocaleString()}
                      icon={FileClock}
                      note="Review workload before maintenance"
                    />
                  </div>
                  <div className="two-columns">
                    <section className="card">
                      <div className="card-heading">
                        <div>
                          <h2>Records created · last 30 days</h2>
                          <p>
                            Exact grouped counts when a creation timestamp is
                            available
                          </p>
                        </div>
                      </div>
                      <Trend
                        points={(analytics?.growth || []).map((p) => ({
                          label: p.day,
                          value: p.count,
                        }))}
                        unit="records"
                      />
                    </section>
                    <section className="card">
                      <div className="card-heading">
                        <div>
                          <h2>Index usage</h2>
                          <p>Scans observed since statistics reset</p>
                        </div>
                      </div>
                      <Bars
                        data={(analytics?.indexes || []).map((i) => ({
                          label: String(i.name),
                          value: Number(i.scans),
                        }))}
                      />
                    </section>
                  </div>
                  <section className="card">
                    <div className="card-heading">
                      <div>
                        <h2>Column statistics</h2>
                        <p>
                          Planner estimates · sensitive values and most-common
                          values are never returned
                        </p>
                      </div>
                    </div>
                    <DataGrid
                      label="Column statistics"
                      columns={["name", "null_fraction", "distinct_estimate"]}
                      rows={analytics?.columns || []}
                    />
                  </section>
                  <section className="card">
                    <div className="card-heading">
                      <div>
                        <h2>Indexes</h2>
                        <p>
                          Inspect usage alongside workload and primary-key
                          requirements before changing any index.
                        </p>
                      </div>
                    </div>
                    <DataGrid
                      label="Index statistics"
                      columns={["name", "scans", "bytes"]}
                      rows={analytics?.indexes || []}
                    />
                  </section>
                </>
              )}
            </>
          )}
          {view === "administrators" && owner && (
            <>
              <section className="card">
                <div className="card-heading">
                  <div>
                    <h2>Trusted administrators</h2>
                    <p>
                      Global dashboard access is separate from church-user
                      roles. Every account requires an authenticator.
                    </p>
                  </div>
                  <div className="button-group">
                    {exports("administrators")}
                    <button
                      className="button primary"
                      onClick={() => setInviteModal(true)}
                    >
                      <Plus size={15} /> Invite administrator
                    </button>
                  </div>
                </div>
                <div className="admin-cards">
                  {administrators.accounts.map((a) => (
                    <div className="admin-card" key={a.id}>
                      <span className="avatar">{a.name[0]}</span>
                      <div>
                        <strong>{a.name}</strong>
                        <p>{a.email}</p>
                        <small>
                          {a.environments.join(" + ")} ·{" "}
                          {a.disabled ? "Disabled" : a.role}
                        </small>
                      </div>
                      <button
                        className="button small"
                        onClick={() => setProfile(a)}
                      >
                        Edit details
                      </button>
                      {a.id !== session.account.id && (
                        <button
                          className="button small"
                          onClick={() =>
                            void confirm(
                              "account-disable",
                              { id: a.id, disabled: !a.disabled },
                              () => reload(),
                            )
                          }
                        >
                          {a.disabled ? "Enable" : "Disable"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <DataGrid
                  label="Administrator directory"
                  rows={administrators.accounts.map((a) => ({
                    ...a,
                    environments: a.environments.join(", "),
                  }))}
                  columns={[
                    "name",
                    "email",
                    "role",
                    "environments",
                    "disabled",
                    "createdAt",
                  ]}
                />
              </section>
              <section className="card">
                <div className="card-heading">
                  <div>
                    <h2>Invitations</h2>
                    <p>
                      Single-use · expire after 30 minutes · delivered privately
                      by an owner
                    </p>
                  </div>
                  {exports("invitations")}
                </div>
                <DataGrid
                  label="Invitations"
                  columns={[
                    "email",
                    "role",
                    "environments",
                    "expiresAt",
                    "used",
                  ]}
                  rows={administrators.invites.map((i) => ({
                    ...i,
                    expiresAt: new Date(Number(i.expiresAt)).toLocaleString(),
                  }))}
                />
                {administrators.invites
                  .filter((i) => !i.used && Number(i.expiresAt) > now)
                  .map((i) => (
                    <div className="resource-pair" key={String(i.id)}>
                      <span>{String(i.email)}</span>
                      <button
                        className="button small"
                        onClick={() =>
                          void confirm("invite-revoke", { id: i.id }, () =>
                            reload(),
                          )
                        }
                      >
                        Revoke invitation
                      </button>
                    </div>
                  ))}
              </section>
            </>
          )}
          {view === "audit" && owner && (
            <section className="card">
              <div className="card-heading">
                <div>
                  <h2>Administrative audit history</h2>
                  <p>
                    {audit.total.toLocaleString()} signed entries · latest 500
                    displayed · global across environments · append only
                  </p>
                </div>
                {exports("audit")}
              </div>
              <DataGrid
                label="Audit entries"
                columns={[
                  "at",
                  "actor",
                  "environment",
                  "action",
                  "resource",
                  "outcome",
                  "detail",
                ]}
                rows={audit.rows}
              />
            </section>
          )}
          {view === "transfers" && owner && (
            <>
              <div className="two-columns transfer-columns">
                <section className="card transfer-card">
                  <div className="card-heading">
                    <div>
                      <span className="eyebrow">
                        ONE DIRECTION. ONE VERIFIED DESTINATION.
                      </span>
                      <h2>Refresh staging from live</h2>
                      <p>Application records, logins and uploaded files</p>
                    </div>
                    <Workflow size={24} />
                  </div>
                  <div className="transfer-route">
                    <div>
                      <span className="badge live">READ SOURCE</span>
                      <Database size={28} />
                      <strong>Live</strong>
                      <small>wghdeciprsbeinglusbj</small>
                    </div>
                    <ArrowRight size={25} />
                    <div>
                      <span className="badge staging">WRITE DESTINATION</span>
                      <Database size={28} />
                      <strong>Staging</strong>
                      <small>knmlbctuukwsrxdwndst</small>
                    </div>
                  </div>
                  <div className="notice warning">
                    <AlertTriangle size={17} />
                    <span>
                      Staging will be replaced. This workflow has no live
                      destination and cannot copy staging into live.
                    </span>
                  </div>
                  <div className="transfer-checklist">
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={maintenance}
                        onChange={(e) => setMaintenance(e.target.checked)}
                      />{" "}
                      I stopped staging writers, workers and outbound
                      integrations and will keep them stopped through
                      verification.
                    </label>
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={backupAcknowledged}
                        onChange={(e) => setBackup(e.target.checked)}
                      />{" "}
                      I understand that source and staging encrypted backups
                      must verify before replacement, and application acceptance
                      follows the copy.
                    </label>
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={freePlans}
                        onChange={(e) => setFreePlans(e.target.checked)}
                      />{" "}
                      I checked that both source and staging organizations are
                      still on Supabase Free. The transfer uses local encrypted
                      backups and a bounded transfer budget, with no paid
                      fallback.
                    </label>
                  </div>
                  <button
                    className="button primary wide"
                    disabled={
                      !maintenance ||
                      !backupAcknowledged ||
                      !freePlans ||
                      !jobs.workerOnline ||
                      busy ||
                      jobs.rows.some((j) =>
                        ["queued", "running", "review"].includes(
                          String(j.status),
                        ),
                      )
                    }
                    onClick={() =>
                      void confirm(
                        "transfer",
                        {
                          source: "live",
                          maintenance: "STAGING_WRITERS_AND_OUTBOUND_STOPPED",
                          backupAcknowledged: true,
                          freePlansConfirmed: true,
                        },
                        async () => {
                          setMaintenance(false);
                          setBackup(false);
                          setFreePlans(false);
                          await reload();
                        },
                      )
                    }
                  >
                    <ArrowLeftRight size={16} /> Review and queue staging
                    refresh
                  </button>
                  <p className="source-note">
                    Owner only · fresh MFA · typed confirmation · current
                    Free-plan policy · no paid runner
                  </p>
                </section>
                <section className="card">
                  <div className="card-heading">
                    <div>
                      <h2>Local runner</h2>
                      <p>
                        Uses your existing computer and verified copy engine
                      </p>
                    </div>
                    <span
                      className={`badge ${jobs.workerOnline ? "green" : ""}`}
                    >
                      <span className="status-dot" />
                      {jobs.workerOnline ? "Online" : "Offline"}
                    </span>
                  </div>
                  <div className="runner-illustration">
                    <div>
                      <Workflow size={34} />
                    </div>
                    <span className="status-dot" />
                    <span className="status-dot" />
                    <span className="status-dot" />
                    <div>
                      <Database size={34} />
                    </div>
                  </div>
                  <h3>Long jobs stay off web requests.</h3>
                  <p className="muted">
                    The dashboard queues an authorized job. Your local runner
                    handles backups, transfer, verification and recovery using
                    the existing backend tool.
                  </p>
                  <div className="resource-pair">
                    <span>Last heartbeat</span>
                    <strong>
                      {jobs.workerSeen
                        ? new Date(jobs.workerSeen).toLocaleTimeString()
                        : "Not connected"}
                    </strong>
                  </div>
                  <div className="resource-pair">
                    <span>Destination</span>
                    <span className="badge staging">Staging only</span>
                  </div>
                  <div className="resource-pair">
                    <span>Failure policy</span>
                    <strong>Recovery review; no blind retry</strong>
                  </div>
                  <p className="small muted">
                    The local launcher starts the runner with the dashboard. A
                    job marked “review” must be resolved privately before any
                    new write or transfer.
                  </p>
                </section>
              </div>
              <section className="card">
                <div className="card-heading">
                  <div>
                    <h2>Transfer history</h2>
                    <p>Database, Auth and file verification outcomes</p>
                  </div>
                  {exports("jobs")}
                </div>
                <DataGrid
                  label="Transfer jobs"
                  columns={[
                    "createdAt",
                    "status",
                    "phase",
                    "actor",
                    "verification",
                    "finishedAt",
                  ]}
                  rows={jobs.rows}
                />
                {jobs.rows
                  .filter((j) => j.status === "queued")
                  .map((job) => (
                    <button
                      className="button small"
                      key={String(job.id)}
                      onClick={() =>
                        void confirm("job-cancel", { id: job.id }, () =>
                          reload(),
                        )
                      }
                    >
                      Cancel queued job {String(job.id).slice(0, 8)}
                    </button>
                  ))}
              </section>
            </>
          )}
          {view === "superusers" && owner && (
            <ApplicationSuperuser
              key={session.account.id + environment}
              environment={environment!}
              environments={
                session.availableEnvironments || session.account.environments
              }
              busy={busy}
              onSwitch={(next) => {
                void confirm("switch", { environment: next }, async () => {
                  await loadSession();
                  navigateView("superusers");
                });
              }}
              onConfirm={confirm}
            />
          )}
          {view === "profile" && (
            <div className="two-columns">
              <section className="card">
                <div className="card-heading">
                  <div>
                    <h2>Administrator profile</h2>
                    <p>Your separate platform dashboard identity</p>
                  </div>
                  <button
                    className="button"
                    onClick={() => setProfile(session.account)}
                  >
                    <Pencil size={14} /> Edit details
                  </button>
                </div>
                <div className="profile-detail">
                  <span className="avatar large">
                    {session.account.name[0]}
                  </span>
                  <h2>{session.account.name}</h2>
                  <p>{session.account.email}</p>
                  <span className="badge green">{session.account.role}</span>
                </div>
                <Signal
                  label="Allowed databases"
                  value={session.account.environments.join(" + ")}
                  good
                />
                <Signal label="Authenticator" value="Required" good />
                <Signal
                  label="Session expires"
                  value={new Date(session.expiresAt).toLocaleTimeString()}
                  good={session.expiresAt > now}
                />
              </section>
              <section className="card">
                <div className="card-heading">
                  <div>
                    <h2>Security controls</h2>
                    <p>
                      Access is checked again on every administrative request
                    </p>
                  </div>
                  <ShieldCheck size={20} />
                </div>
                <p className="muted">
                  High-impact actions require MFA verified within five minutes.
                  Live editing has its own five-minute, session-bound unlock.
                </p>
                <button
                  className="button primary"
                  onClick={() => {
                    setCode("");
                    setMfa(true);
                  }}
                >
                  <ShieldCheck size={16} /> Verify fresh MFA
                </button>
                <div className="button-group security-actions">
                  <button
                    className="button"
                    onClick={() =>
                      void confirm("sessions-revoke", {
                        id: session.account.id,
                      })
                    }
                  >
                    Sign out other sessions
                  </button>
                  {owner && (
                    <button
                      className="button"
                      onClick={() =>
                        void confirm("control-backup", {}, (result) =>
                          downloadEncryptedBackup(
                            result as { fileName: string; encrypted: string },
                          ),
                        )
                      }
                    >
                      <ArrowDownToLine size={15} /> Encrypted control backup
                    </button>
                  )}
                </div>
                <p className="small muted">
                  Keep the encrypted control backup and a separate private
                  backup of ADMIN_STATE_KEY. The key is never included in
                  downloads.
                </p>
                <div className="notice info">
                  Use a new authenticator code if you just signed in. Previously
                  used codes are refused. Keep your one-use recovery codes
                  private.
                </div>
                <Signal
                  label="MFA verification"
                  value={
                    session.mfaFresh
                      ? "Recently verified"
                      : "Verification needed"
                  }
                  good={session.mfaFresh}
                />
                <Signal
                  label="Live editing"
                  value={
                    session.liveUnlockedUntil > now
                      ? "Temporarily unlocked"
                      : "Locked"
                  }
                  good={session.liveUnlockedUntil <= now}
                />
              </section>
            </div>
          )}
          <footer className="workspace-footer">
            <span>
              <ShieldCheck size={13} /> BelivrHQ Admin · private operator
              workspace
            </span>
            <span>
              {session.account.role} access · {environment} · no background paid
              monitoring
            </span>
          </footer>
        </main>
      </div>
      {pending && (
        <Modal
          title="Confirm administrative action"
          busy={busy}
          onClose={() => {
            setPending(null);
            setTyped("");
          }}
        >
          <div
            className={`notice ${pending.confirmation.environment === "live" ? "warning" : "info"}`}
          >
            {pending.confirmation.warning}
          </div>
          <div className="confirmation-scope">
            <span>
              Action <strong>{pending.action}</strong>
            </span>
            <span>
              Environment{" "}
              <strong>{pending.confirmation.environment.toUpperCase()}</strong>
            </span>
            <span>
              Resource <strong>{pending.confirmation.resource}</strong>
            </span>
          </div>
          <GlassDisclosure
            className="payload-review"
            title="Review exact scope and submitted fields"
          >
            <pre>{JSON.stringify(scrub(pending.payload), null, 2)}</pre>
          </GlassDisclosure>
          <p>
            Copy or type the exact confirmation text below. This authorization
            expires in five minutes and can be used once.
          </p>
          <div className="confirmation-phrase">
            <code>{pending.confirmation.phrase}</code>
            <CopyButton
              key={pending.confirmation.id}
              value={pending.confirmation.phrase}
              label="Copy confirmation text"
              successMessage="Confirmation text copied."
              failureMessage="Clipboard unavailable; type the confirmation text."
              notify={notify}
            />
          </div>
          <label htmlFor="confirm-phrase">Confirmation text</label>
          <input
            id="confirm-phrase"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Enter the exact text"
            autoFocus
          />
          <div className="modal-actions">
            <button
              className="button"
              disabled={busy}
              onClick={() => setPending(null)}
            >
              Cancel
            </button>
            <button
              className={`button ${pending.action === "delete" ? "danger" : "primary"}`}
              disabled={
                busy ||
                typed !== pending.confirmation.phrase ||
                pending.confirmation.expiresAt <= now
              }
              onClick={() => void execute()}
            >
              {busy ? "Applying…" : "Confirm action"}
              <Check size={16} />
            </button>
          </div>
        </Modal>
      )}
      {mfa && (
        <Modal
          title="Verify fresh MFA"
          busy={busy}
          onClose={() => {
            setMfa(false);
            setDeferred(null);
            setCode("");
          }}
        >
          <p>
            Enter a new authenticator code or an unused recovery code. A code
            already used to sign in cannot be reused.
          </p>
          <form onSubmit={verifyMfa}>
            <label htmlFor="stepup-code">Authenticator or recovery code</label>
            <input
              id="stepup-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="one-time-code"
              required
              autoFocus
            />
            <div className="modal-actions">
              <button className="button primary" disabled={busy}>
                Verify MFA
              </button>
            </div>
          </form>
        </Modal>
      )}
      {inviteModal && (
        <InviteForm
          busy={busy}
          onClose={() => setInviteModal(false)}
          onSubmit={(values) => {
            setInviteModal(false);
            void confirm("invite", values, async (result) => {
              const invitation = result as {
                url: string;
                email: string;
                delivery: string;
              };
              setInviteDelivery({
                email: invitation.email,
                delivery: invitation.delivery,
              });
              setInviteURL(invitation.url);
              await reload();
            });
          }}
        />
      )}
      {inviteURL && (
        <Modal
          title="Private administrator invitation"
          onClose={() => setInviteURL("")}
        >
          <div
            className={`notice ${inviteDelivery?.delivery === "accepted" ? "" : "warning"}`}
            aria-live="polite"
          >
            {inviteDelivery?.delivery === "accepted"
              ? `Invitation email accepted for delivery to ${inviteDelivery.email}. You can also copy the same link below.`
              : `Email delivery ${inviteDelivery?.delivery === "unavailable" ? "is unavailable" : "could not be confirmed"}. You can still copy the invitation link and share it privately with ${inviteDelivery?.email || "the invited person"}.`}
          </div>
          <div className="notice warning">
            This single-use link grants administrator enrollment. Share it only
            with the intended person through a private channel. It expires in 30
            minutes.
          </div>
          <label htmlFor="private-invite">Invitation link</label>
          <textarea id="private-invite" value={inviteURL} readOnly rows={4} />
          <div className="modal-actions">
            <CopyButton
              key={inviteURL}
              className="button primary"
              value={inviteURL}
              label="Copy private invitation"
              successMessage="Private invitation copied."
              failureMessage="Select and copy the invitation manually."
              notify={notify}
              showLabel
            />
          </div>
        </Modal>
      )}
      {profile && (
        <ProfileForm
          account={profile}
          currentId={session.account.id}
          owner={owner}
          onClose={() => setProfile(null)}
          onSubmit={(values) => {
            setProfile(null);
            void confirm("account-update", values, async (result) => {
              if ((result as { signInAgain: boolean }).signInAgain) {
                applySession(null);
                notify(
                  "Details updated. Sign in with your updated credentials.",
                );
              } else {
                await loadSession();
                await reload();
              }
            });
          }}
        />
      )}
      {editor && table && (
        <RecordEditor
          table={table}
          operation={editor}
          initial={
            editor === "update" && selectedRows.length === 1
              ? selectedRows[0].values
              : {}
          }
          count={selectedRows.length}
          onClose={() => setEditor(null)}
          onSubmit={(values) => {
            const action = editor;
            setEditor(null);
            void confirm(
              action,
              {
                table: tableId,
                values,
                ...(action === "update"
                  ? {
                      rows: selectedRows.map((r) => ({
                        key: r.key,
                        version: r.version,
                      })),
                    }
                  : {}),
              },
              () => {
                setRecords(null);
                setSelection(new Set());
              },
            );
          }}
        />
      )}
    </div>
  );
}
function scrub(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        /password|secret|token|^code$/i.test(k) ? "[not displayed]" : scrub(v),
      ]),
    );
  return value;
}
function Stat({
  label,
  value,
  icon: Icon,
  note,
}: {
  label: string;
  value: string;
  icon: typeof Database;
  note: string;
}) {
  return (
    <section className="stat-card">
      <div>
        <span>{label}</span>
        <Icon size={18} />
      </div>
      <strong>{value}</strong>
      <small>{note}</small>
    </section>
  );
}
function Signal({
  label,
  value,
  good,
}: {
  label: string;
  value: string;
  good: boolean;
}) {
  return (
    <div className="signal">
      <span>{label}</span>
      <strong className={good ? "signal-good" : ""}>
        {good && <CheckCheck size={13} />} {value}
      </strong>
    </div>
  );
}
function InviteForm({
  busy,
  onClose,
  onSubmit,
}: {
  busy: boolean;
  onClose: () => void;
  onSubmit: (values: unknown) => void;
}) {
  const [email, setEmail] = useState(""),
    [role, setRole] = useState("viewer"),
    [staging, setStaging] = useState(true),
    [live, setLive] = useState(false);
  return (
    <Modal title="Invite dashboard administrator" busy={busy} onClose={onClose}>
      <p>
        Invitations grant dashboard access only. They do not create church
        users, send emails or change application roles.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit({
            email,
            role,
            environments: [
              ...(staging ? ["staging"] : []),
              ...(live ? ["live"] : []),
            ],
          });
        }}
      >
        <label htmlFor="invite-email">Recipient email</label>
        <input
          id="invite-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label htmlFor="invite-role">Dashboard role</label>
        <select
          id="invite-role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
        >
          <option value="viewer">Viewer · read and export</option>
          <option value="operator">Operator · staging business records</option>
          <option value="owner">
            Owner · access management and live unlock
          </option>
        </select>
        <label>Allowed environments</label>
        <label className="check-label">
          <input
            type="checkbox"
            checked={staging}
            onChange={(e) => setStaging(e.target.checked)}
          />{" "}
          Staging
        </label>
        <label className="check-label">
          <input
            type="checkbox"
            checked={live}
            onChange={(e) => setLive(e.target.checked)}
          />{" "}
          Live
        </label>
        <div className="modal-actions">
          <button className="button primary" disabled={!staging && !live}>
            Review invitation
          </button>
        </div>
      </form>
    </Modal>
  );
}
function ProfileForm({
  account,
  currentId,
  owner,
  onClose,
  onSubmit,
}: {
  account: Account;
  currentId: string;
  owner: boolean;
  onClose: () => void;
  onSubmit: (values: unknown) => void;
}) {
  const [name, setName] = useState(account.name),
    [email, setEmail] = useState(account.email),
    [password, setPassword] = useState(""),
    [currentPassword, setCurrentPassword] = useState(""),
    [role, setRole] = useState(account.role),
    [environments, setEnvironments] = useState(new Set(account.environments));
  return (
    <Modal title="Update administrator details" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit({
            id: account.id,
            ...(name !== account.name ? { name } : {}),
            ...(email !== account.email ? { email, currentPassword } : {}),
            ...(password ? { password, currentPassword } : {}),
            ...(role !== account.role ? { role } : {}),
            ...([...environments].sort().join(",") !==
            [...account.environments].sort().join(",")
              ? { environments: [...environments] }
              : {}),
          });
        }}
      >
        <label htmlFor="profile-name">Full name</label>
        <input
          id="profile-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          minLength={2}
          maxLength={100}
          required
        />
        <label htmlFor="profile-email">Email</label>
        <input
          id="profile-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        {owner && (
          <>
            <label htmlFor="profile-role">Role</label>
            <select
              id="profile-role"
              value={role}
              onChange={(e) => setRole(e.target.value as Account["role"])}
            >
              {["owner", "operator", "viewer"].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <label>Allowed environments</label>
            {(["staging", "live"] as const).map((environment) => (
              <label className="check-label" key={environment}>
                <input
                  type="checkbox"
                  checked={environments.has(environment)}
                  onChange={() => {
                    const next = new Set(environments);
                    if (next.has(environment)) next.delete(environment);
                    else next.add(environment);
                    setEnvironments(next);
                  }}
                />
                {environment}
              </label>
            ))}
          </>
        )}
        {account.id === currentId && (
          <>
            <label htmlFor="new-password">New password (optional)</label>
            <input
              id="new-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              minLength={16}
              maxLength={128}
            />
          </>
        )}
        {(password || email !== account.email) && (
          <>
            <label htmlFor="current-password">Your current password</label>
            <input
              id="current-password"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
          </>
        )}
        <p className="small muted">
          Changing email, password or access revokes this account&apos;s
          sessions. The final owner cannot be removed.
        </p>
        <div className="modal-actions">
          <button className="button primary" disabled={!environments.size}>
            Review changes
          </button>
        </div>
      </form>
    </Modal>
  );
}
function RecordEditor({
  table,
  operation,
  initial,
  count,
  onClose,
  onSubmit,
}: {
  table: Table;
  operation: "create" | "update";
  initial: GridRow;
  count: number;
  onClose: () => void;
  onSubmit: (values: GridRow) => void;
}) {
  const columns = table.columns.filter(
    (c) =>
      !c.secret &&
      !c.generated &&
      !c.primary &&
      ![
        "created_at",
        "updated_at",
        "role",
        "roles",
        "permissions",
        "is_admin_hq",
        "user_id",
        "subscription_status",
        "paid_until",
        "plan",
        "billing_cycle",
      ].includes(c.name),
  );
  const [enabled, setEnabled] = useState(new Set<string>()),
    [values, setValues] = useState<Record<string, string>>({}),
    [nulls, setNulls] = useState(new Set<string>()),
    [error, setError] = useState("");
  function value(column: Column) {
    const v = initial[column.name];
    return (
      values[column.name] ??
      (v === null || v === undefined
        ? ""
        : typeof v === "object"
          ? JSON.stringify(v)
          : String(v))
    );
  }
  return (
    <Modal
      title={
        operation === "create"
          ? `Create ${table.name} record`
          : `Update ${count} selected records`
      }
      onClose={onClose}
    >
      <p>
        Only checked fields are sent. Leave defaulted fields unchecked. Updates
        apply the same selected values to every selected record.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          try {
            const result: GridRow = {};
            for (const c of columns)
              if (enabled.has(c.name)) {
                const raw = value(c);
                result[c.name] = nulls.has(c.name)
                  ? null
                  : /^json/.test(c.type) || c.type.endsWith("[]")
                    ? JSON.parse(raw)
                    : c.type === "boolean"
                      ? raw === "true"
                      : raw;
              }
            onSubmit(result);
          } catch {
            setError("Enter valid JSON for JSON and array fields.");
          }
        }}
      >
        {error && (
          <div className="notice error" role="alert">
            {error}
          </div>
        )}
        <div className="field-editor">
          {columns.map((c) => (
            <div className="editor-field" key={c.name}>
              <div>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={enabled.has(c.name)}
                    onChange={() => {
                      const next = new Set(enabled);
                      if (next.has(c.name)) next.delete(c.name);
                      else next.add(c.name);
                      setEnabled(next);
                    }}
                  />
                  {c.name}
                </label>
                <small>
                  {c.type} · {c.nullable ? "nullable" : "required"}
                  {c.defaultValue ? " · database default" : ""}
                </small>
              </div>
              {c.type === "boolean" ? (
                <select
                  aria-label={c.name}
                  disabled={!enabled.has(c.name) || nulls.has(c.name)}
                  value={value(c) || "false"}
                  onChange={(e) =>
                    setValues({ ...values, [c.name]: e.target.value })
                  }
                >
                  <option>false</option>
                  <option>true</option>
                </select>
              ) : (
                <input
                  aria-label={c.name}
                  disabled={!enabled.has(c.name) || nulls.has(c.name)}
                  value={value(c)}
                  onChange={(e) =>
                    setValues({ ...values, [c.name]: e.target.value })
                  }
                  placeholder={
                    /^json/.test(c.type)
                      ? "JSON value"
                      : c.type.endsWith("[]")
                        ? "JSON array"
                        : "Field value"
                  }
                />
              )}{" "}
              {c.nullable && (
                <label className="check-label small">
                  <input
                    type="checkbox"
                    disabled={!enabled.has(c.name)}
                    checked={nulls.has(c.name)}
                    onChange={() => {
                      const next = new Set(nulls);
                      if (next.has(c.name)) next.delete(c.name);
                      else next.add(c.name);
                      setNulls(next);
                    }}
                  />{" "}
                  Set null
                </label>
              )}
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button
            className="button primary"
            disabled={operation === "update" && !enabled.size}
          >
            Review {operation}
          </button>
        </div>
      </form>
    </Modal>
  );
}
