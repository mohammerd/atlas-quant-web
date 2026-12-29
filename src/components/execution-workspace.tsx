"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleHelp,
  Clock3,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  WalletCards
} from "lucide-react";
import { PageHeader, Panel, StatusChip } from "@/components/atlas-ui";
import { authClient } from "@/lib/auth/client";
import { atlasApiUrl } from "@/lib/atlas-api";

type Workspace = { id: string; name: string; role: string };
type ExchangeConnection = {
  id: string;
  exchange: "binance_spot" | "bitget_uta";
  environment: "production" | "testnet" | "demo";
  label: string;
  status: "connected" | "revoked" | "permission_changed";
};

type ReadinessBlocker = { code: string; message: string };
type ReadinessSession = {
  session: {
    id: string;
    connection_id: string;
    exchange: string;
    environment: string;
    quote_currency: string;
    baseline_equity: string;
    peak_equity: string;
    started_at: string;
    status: string;
    ended_at: string | null;
    execution_ready: false;
  };
  connection_status: string;
  daily_baseline: {
    status: string;
    utc_date?: string;
    baseline_at?: string;
    total_equity?: string;
    quote_currency?: string;
    reason_code?: string;
  };
  latest_account_snapshot: {
    status: string;
    captured_at?: string;
    age_seconds?: number | null;
    open_order_count?: number | null;
    spot_symbol_universe_status?: string;
    risk_valuation_status?: string;
  };
  activity_coverage: {
    status: string;
    account_wide: boolean;
    orders_today: number | null;
    daily_loss: number | null;
  };
  execution_ready: false;
  order_submission_enabled: false;
  readiness_blockers: ReadinessBlocker[];
};

type ReadinessResponse = {
  workspace_id: string;
  checked_at: string;
  halted: boolean;
  execution_ready: false;
  order_submission_enabled: false;
  sessions: ReadinessSession[];
  readiness_blockers: ReadinessBlocker[];
};

type Notice = { tone: "success" | "error" | "info"; message: string };

function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function formatMoney(value?: string, currency = "USDT"): string {
  if (!value) return "—";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return value;
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(numeric)} ${currency}`;
}

function errorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && "message" in detail) {
      const message = (detail as { message?: unknown }).message;
      if (typeof message === "string") return message;
    }
  }
  return fallback;
}

export function ExecutionWorkspace() {
  const { data: session, isPending } = authClient.useSession();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [connections, setConnections] = useState<ExchangeConnection[]>([]);
  const [readiness, setReadiness] = useState<ReadinessResponse | null>(null);
  const [selectedConnection, setSelectedConnection] = useState("");
  const [exclusiveAcknowledged, setExclusiveAcknowledged] = useState(false);
  const [closeReason, setCloseReason] = useState("Sandbox session closed by workspace owner");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"open" | "close" | "refresh" | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const getToken = useCallback(async () => {
    const result = await authClient.token();
    const token = result.data?.token;
    if (!token) throw new Error("Your signed-in session did not provide an Atlas API token.");
    return token;
  }, []);

  const apiFetch = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const token = await getToken();
    const response = await fetch(atlasApiUrl(path), {
      ...init,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers
      }
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(errorMessage(body, `Atlas request failed (${response.status}).`));
    }
    if (response.status === 204) return undefined as T;
    return await response.json() as T;
  }, [getToken]);

  const fetchWorkspaceData = useCallback(async () => {
    const profile = await apiFetch<{ workspaces: Workspace[] }>("/api/v1/me");
    const selectedWorkspace = profile.workspaces[0] ?? null;
    if (!selectedWorkspace) {
      return {
        workspace: null as Workspace | null,
        connections: [] as ExchangeConnection[],
        readiness: null as ReadinessResponse | null
      };
    }
    const [exchangeRows, status] = await Promise.all([
      apiFetch<ExchangeConnection[]>(
        `/api/v1/workspaces/${selectedWorkspace.id}/exchange-connections`
      ),
      apiFetch<ReadinessResponse>(
        `/api/v1/workspaces/${selectedWorkspace.id}/execution/readiness`
      )
    ]);
    return { workspace: selectedWorkspace, connections: exchangeRows, readiness: status };
  }, [apiFetch]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchWorkspaceData();
      setWorkspace(data.workspace);
      setConnections(data.connections);
      setReadiness(data.readiness);
      const preferred = data.connections.find((item) =>
        item.exchange === "binance_spot"
        && item.environment === "testnet"
        && item.status === "connected"
      );
      setSelectedConnection((current) =>
        data.connections.some((item) =>
          item.id === current
          && item.exchange === "binance_spot"
          && item.environment === "testnet"
          && item.status === "connected"
        )
          ? current
          : preferred?.id ?? ""
      );
      if (!data.workspace) {
        setNotice({
          tone: "error",
          message: "No Atlas workspace is available for this account."
        });
      }
    } catch (error) {
      setNotice({
        tone: "error",
        message: error instanceof Error ? error.message : "Could not load execution readiness."
      });
    } finally {
      setLoading(false);
    }
  }, [fetchWorkspaceData]);

  useEffect(() => {
    if (isPending || !session?.user) return;
    let active = true;
    const bootstrap = async () => {
      try {
        const data = await fetchWorkspaceData();
        if (!active) return;
        setWorkspace(data.workspace);
        setConnections(data.connections);
        setReadiness(data.readiness);
        const preferred = data.connections.find((item) =>
          item.exchange === "binance_spot"
          && item.environment === "testnet"
          && item.status === "connected"
        );
        setSelectedConnection((current) =>
          data.connections.some((item) =>
            item.id === current
            && item.exchange === "binance_spot"
            && item.environment === "testnet"
            && item.status === "connected"
          )
            ? current
            : preferred?.id ?? ""
        );
        if (!data.workspace) {
          setNotice({
            tone: "error",
            message: "No Atlas workspace is available for this account."
          });
        }
      } catch (error) {
        if (active) {
          setNotice({
            tone: "error",
            message: error instanceof Error ? error.message : "Could not load execution readiness."
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void bootstrap();
    return () => {
      active = false;
    };
  }, [isPending, session?.user, fetchWorkspaceData]);

  const eligibleConnections = useMemo(
    () => connections.filter((item) =>
      item.exchange === "binance_spot"
      && item.environment === "testnet"
      && item.status === "connected"
    ),
    [connections]
  );

  const activeSession = readiness?.sessions[0] ?? null;
  const blockers = activeSession
    ? activeSession.readiness_blockers
    : readiness?.readiness_blockers ?? [];
  const lastSnapshot = activeSession?.latest_account_snapshot;

  async function openSession() {
    if (!workspace || !selectedConnection || !exclusiveAcknowledged) return;
    setBusy("open");
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/workspaces/${workspace.id}/execution/sessions`,
        {
          method: "POST",
          body: JSON.stringify({
            connection_id: selectedConnection,
            exclusive_atlas_control: true
          })
        }
      );
      setExclusiveAcknowledged(false);
      setNotice({
        tone: "success",
        message: "The Binance Spot Testnet session was opened. Order submission remains disabled until all risk-history gates pass."
      });
      await refresh();
    } catch (error) {
      setNotice({
        tone: "error",
        message: error instanceof Error ? error.message : "Could not open the Testnet session."
      });
    } finally {
      setBusy(null);
    }
  }

  async function closeSession() {
    if (!workspace || !activeSession || !closeReason.trim()) return;
    setBusy("close");
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/workspaces/${workspace.id}/execution/sessions/${activeSession.session.id}/close`,
        {
          method: "POST",
          body: JSON.stringify({ reason: closeReason.trim() })
        }
      );
      setNotice({ tone: "success", message: "The Testnet session is closed." });
      await refresh();
    } catch (error) {
      setNotice({
        tone: "error",
        message: error instanceof Error ? error.message : "Could not close the Testnet session."
      });
    } finally {
      setBusy(null);
    }
  }

  if (!isPending && !session?.user) {
    return (
      <div className="execution-workspace">
        <PageHeader
          eyebrow="Workspace / Execution"
          title="Execution control"
          description="Sign in to inspect the sandbox session and qualification evidence for your Atlas workspace."
          action={
            <StatusChip tone="warning">
              <span className="execution-chip-content"><ShieldAlert size={13} /> Submission disabled</span>
            </StatusChip>
          }
        />
        <Panel title="Authentication required" subtitle="Execution readiness is restricted to authenticated workspace administrators.">
          <div className="execution-no-account">
            <div className="execution-empty-icon"><ShieldCheck size={18} /></div>
            <strong>Sign in to continue</strong>
            <p>Your exchange credentials and session controls remain inside the authenticated Atlas workspace.</p>
            <Link className="button-primary execution-full-button" href="/auth/sign-in">
              Sign in to Atlas <ArrowRight size={15} />
            </Link>
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div className="execution-workspace">
      <PageHeader
        eyebrow="Workspace / Execution"
        title="Execution control"
        description="Manage the dedicated Binance Spot Testnet session and inspect the evidence required before Atlas can enable order submission."
        action={
          <StatusChip tone="warning">
            <span className="execution-chip-content"><ShieldAlert size={13} /> Submission disabled</span>
          </StatusChip>
        }
      />

      {notice ? (
        <div className={`execution-notice ${notice.tone}`} role="status">
          {notice.tone === "error" ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          <span>{notice.message}</span>
        </div>
      ) : null}

      <section className="execution-hero">
        <div className="execution-hero-orb" aria-hidden="true" />
        <div className="execution-hero-copy">
          <div className="execution-eyebrow"><span /> ATLAS EXECUTION ENGINE</div>
          <h2>{readiness?.halted ? "Emergency stop is active" : "Your order controls are not yet enabled"}</h2>
          <p>
            Atlas must verify the exchange account, daily opening equity, complete order and fill history,
            market valuation and approval authority before any order can be submitted.
          </p>
        </div>
        <div className="execution-hero-state">
          <span className="execution-state-label">CURRENT STATE</span>
          <strong>{readiness?.halted ? "HALTED" : "QUALIFICATION"}</strong>
          <span className="execution-state-note">No live orders can be submitted</span>
        </div>
      </section>

      <div className="execution-metrics">
        <section className="execution-metric">
          <span className="execution-metric-icon"><WalletCards size={17} /></span>
          <span className="execution-metric-label">Sandbox session</span>
          <strong>{activeSession ? "Active" : "Not open"}</strong>
          <small>{activeSession ? activeSession.session.environment.toUpperCase() : "Binance Spot Testnet"}</small>
        </section>
        <section className="execution-metric">
          <span className="execution-metric-icon"><Clock3 size={17} /></span>
          <span className="execution-metric-label">UTC daily baseline</span>
          <strong>{activeSession?.daily_baseline.status === "available" ? "Verified" : "Missing"}</strong>
          <small>{activeSession?.daily_baseline.utc_date ?? "No baseline for today"}</small>
        </section>
        <section className="execution-metric">
          <span className="execution-metric-icon"><Activity size={17} /></span>
          <span className="execution-metric-label">Account snapshot</span>
          <strong>{lastSnapshot?.status === "fresh" ? "Fresh" : "Unavailable"}</strong>
          <small>{lastSnapshot?.age_seconds !== undefined && lastSnapshot.age_seconds !== null ? `${Math.round(lastSnapshot.age_seconds)} seconds old` : "No current account mark"}</small>
        </section>
        <section className="execution-metric">
          <span className="execution-metric-icon"><ShieldCheck size={17} /></span>
          <span className="execution-metric-label">Activity history</span>
          <strong>{activeSession?.activity_coverage.status === "complete" ? "Reconciled" : "Unknown"}</strong>
          <small>Daily loss and order count remain unavailable</small>
        </section>
      </div>

      <div className="execution-grid">
        <Panel
          title="Sandbox session"
          subtitle="A dedicated Testnet account is required before qualification can begin."
          action={<StatusChip tone={activeSession ? "success" : "neutral"}>{activeSession ? "Session active" : "No session"}</StatusChip>}
        >
          {loading ? (
            <div className="execution-empty"><RefreshCw className="execution-spin" size={16} /> Loading session…</div>
          ) : activeSession ? (
            <div className="execution-session-details">
              <div className="execution-session-line">
                <span>Venue</span><strong>Binance Spot Testnet</strong>
              </div>
              <div className="execution-session-line">
                <span>Quote currency</span><strong>{activeSession.session.quote_currency}</strong>
              </div>
              <div className="execution-session-line">
                <span>Opening session equity</span>
                <strong>{formatMoney(activeSession.session.baseline_equity, activeSession.session.quote_currency)}</strong>
              </div>
              <div className="execution-session-line">
                <span>Session opened</span><strong>{formatDate(activeSession.session.started_at)}</strong>
              </div>
              <div className="execution-session-note">
                This is the session-opening balance, not a UTC daily P&amp;L baseline.
              </div>
              <label className="execution-field">
                Session close reason
                <input
                  value={closeReason}
                  maxLength={500}
                  onChange={(event) => setCloseReason(event.target.value)}
                  placeholder="Why are you closing this session?"
                />
              </label>
              <button className="button-secondary execution-full-button" type="button" onClick={() => void closeSession()} disabled={busy !== null || !closeReason.trim()}>
                <PauseCircle size={16} /> {busy === "close" ? "Closing…" : "Close Testnet session"}
              </button>
            </div>
          ) : eligibleConnections.length > 0 ? (
            <div className="execution-session-details">
              <label className="execution-field">
                Binance Testnet account
                <select value={selectedConnection} onChange={(event) => setSelectedConnection(event.target.value)}>
                  {eligibleConnections.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </label>
              <label className="execution-acknowledgement">
                <input
                  type="checkbox"
                  checked={exclusiveAcknowledged}
                  onChange={(event) => setExclusiveAcknowledged(event.target.checked)}
                />
                <span>
                  I confirm this Testnet account is dedicated to Atlas during the session, has no open orders,
                  and will not be used by me or another bot for manual or external trading.
                </span>
              </label>
              <button className="button-primary execution-full-button" type="button" onClick={() => void openSession()} disabled={!exclusiveAcknowledged || busy !== null}>
                <PlayCircle size={16} /> {busy === "open" ? "Opening session…" : "Open Testnet session"}
              </button>
            </div>
          ) : (
            <div className="execution-no-account">
              <div className="execution-empty-icon"><KeyRound size={18} /></div>
              <strong>No eligible Testnet account</strong>
              <p>Connect and verify a Binance Spot Testnet account first. Production and Bitget accounts are not eligible for this session path yet.</p>
              <Link className="button-secondary execution-full-button" href="/accounts">
                Manage exchange accounts <ArrowRight size={15} />
              </Link>
            </div>
          )}
        </Panel>

        <Panel
          title="Qualification blockers"
          subtitle="Every blocker must be resolved before order submission can be enabled."
          action={<StatusChip tone="warning">{blockers.length} open</StatusChip>}
        >
          {loading ? (
            <div className="execution-empty"><RefreshCw className="execution-spin" size={16} /> Checking evidence…</div>
          ) : blockers.length > 0 ? (
            <ul className="execution-blocker-list">
              {blockers.map((blocker) => (
                <li key={blocker.code}>
                  <span className="execution-blocker-icon"><AlertTriangle size={15} /></span>
                  <span>
                    <strong>{blocker.message}</strong>
                    <code>{blocker.code}</code>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="execution-empty"><CircleHelp size={17} /> No blockers were returned.</div>
          )}
        </Panel>
      </div>

      <Panel
        title="Venue qualification"
        subtitle="Account connectivity and order execution are separate milestones."
      >
        <div className="execution-venue-list">
          <div className="execution-venue-row">
            <span className="execution-venue-mark binance">B</span>
            <span className="execution-venue-copy"><strong>Binance Spot Testnet</strong><small>Session and valuation foundation available; order lifecycle not yet enabled.</small></span>
            <StatusChip tone="warning">In qualification</StatusChip>
          </div>
          <div className="execution-venue-row">
            <span className="execution-venue-mark bitget">B</span>
            <span className="execution-venue-copy"><strong>Bitget UTA Demo</strong><small>Demo account connection and trusted adapter factory available; risk valuation and session path still unqualified.</small></span>
            <StatusChip tone="neutral">Not qualified</StatusChip>
          </div>
        </div>
      </Panel>

      <div className="execution-footer-row">
        <span>Last checked: {formatDate(readiness?.checked_at)}</span>
        <button className="button-secondary" type="button" onClick={() => void refresh()} disabled={busy !== null || loading}>
          <RefreshCw size={15} className={loading ? "execution-spin" : ""} /> Refresh readiness
        </button>
      </div>
    </div>
  );
}
