"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  CircleHelp,
  ClipboardList,
  LoaderCircle,
  LockKeyhole,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  XCircle
} from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { atlasApiUrl } from "@/lib/atlas-api";

type Environment = "production" | "testnet" | "demo";
type Exchange = "binance_spot" | "bitget_uta";
type Workspace = { id: string; name: string; role: string };

type Connection = {
  id: string;
  exchange: Exchange;
  environment: Environment;
  label: string;
  status: "connected" | "revoked" | "permission_changed";
  permission_summary: {
    environment?: Environment;
    key_trade_permission_verified?: boolean;
    test_order_validation?: {
      validated?: boolean;
      matching_engine_submission?: boolean;
    };
    account_key?: { account_read?: boolean };
    trade_key?: { spot_trading?: boolean };
    same_account?: boolean;
  };
};

type ExecutionSession = {
  id: string;
  connection_id: string;
  exchange: string;
  environment: string;
  quote_currency: string;
  baseline_equity: string;
  peak_equity: string;
  started_at: string;
  status: string;
  execution_ready: boolean;
  readiness_blockers: string[];
};

type ReadinessBlocker = { code: string; message: string };
type ReadinessSession = {
  session: ExecutionSession;
  connection_status: string;
  daily_baseline: { status: string; reason_code?: string; utc_date?: string };
  latest_account_snapshot: {
    status: string;
    captured_at?: string;
    age_seconds?: number | null;
    open_order_count?: number | null;
    risk_valuation_status?: string;
  };
  activity_coverage: {
    status: string;
    orders_today: number | null;
    daily_loss: string | null;
  };
  execution_ready: boolean;
  order_submission_enabled: boolean;
  autonomous_execution_enabled: boolean;
  order_submission_route_enabled: boolean;
  readiness_blockers: ReadinessBlocker[];
};

type Readiness = {
  checked_at: string;
  halted: boolean;
  execution_ready: boolean;
  order_submission_enabled: boolean;
  autonomous_execution_enabled: boolean;
  order_submission_route_enabled: boolean;
  sessions: ReadinessSession[];
  readiness_blockers: ReadinessBlocker[];
};

type ExecutionOrder = {
  order_id: string;
  intent_id: string;
  client_order_id: string;
  state: string;
  request: {
    instrument_id?: string;
    side?: string;
    quantity?: string;
    order_type?: string;
    limit_price?: string | null;
  };
  pretrade?: {
    allowed?: boolean;
    rejection_code?: string | null;
    risk?: { rejection_codes?: string[]; explanation?: string };
    compliance?: { code?: string; explanation?: string };
  };
  created_at: string;
  updated_at: string;
  venue_order_id?: string | null;
  account_connection_id?: string | null;
};

type OrderIntentReview = {
  intent: Record<string, unknown>;
  execution_environment: string;
};

type ExecutionResponse = {
  order: ExecutionOrder;
  submitted?: boolean;
  outcome?: string;
  reconcile_required?: boolean;
  pretrade?: {
    allowed?: boolean;
    rejection_code?: string | null;
    risk?: { rejection_codes?: string[]; explanation?: string };
    compliance?: { code?: string; explanation?: string };
  };
  message?: string;
};

type Fill = {
  provider_fill_id: string;
  venue_order_id: string;
  instrument_id: string;
  side: string;
  quantity: string;
  price: string;
  fees: Array<{ currency: string; amount: string }>;
  executed_at: string;
};

type Notice = { kind: "success" | "error" | "info"; message: string };

function errorText(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && "message" in detail) {
      const message = (detail as { message?: unknown }).message;
      if (typeof message === "string") return message;
    }
    if (detail && typeof detail === "object" && "code" in detail) {
      const code = (detail as { code?: unknown }).code;
      if (typeof code === "string") return code.replaceAll("_", " ");
    }
  }
  return fallback;
}

function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function formatNumber(value?: string | number | null, digits = 2): string {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(number);
}

function stateLabel(state: string): string {
  return state.replaceAll("_", " ");
}

export function ExecutionWorkspace() {
  const { data: session, isPending } = authClient.useSession();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [activeSessions, setActiveSessions] = useState<ExecutionSession[]>([]);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [halted, setHalted] = useState(false);
  const [haltReason, setHaltReason] = useState("Operator-initiated emergency stop");
  const [orders, setOrders] = useState<ExecutionOrder[]>([]);
  const [fills, setFills] = useState<Fill[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const [connectionId, setConnectionId] = useState("");
  const [exclusiveControl, setExclusiveControl] = useState(false);
  const [closeReason, setCloseReason] = useState("Operator closed Testnet session");

  const [instrument, setInstrument] = useState("BTC/USDT");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [quantity, setQuantity] = useState("0.001");
  const [orderType, setOrderType] = useState<"market" | "limit">("market");
  const [limitPrice, setLimitPrice] = useState("");
  const [timeInForce, setTimeInForce] = useState<"GTC" | "IOC" | "FOK">("GTC");
  const [preview, setPreview] = useState<OrderIntentReview | null>(null);
  const [previewBody, setPreviewBody] = useState<Record<string, unknown> | null>(null);
  const [confirmOrder, setConfirmOrder] = useState(false);
  const [ownershipConfirmed, setOwnershipConfirmed] = useState(false);
  const [possessionConfirmed, setPossessionConfirmed] = useState(false);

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
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(errorText(body, `Atlas request failed (${response.status}).`));
    return body as T;
  }, [getToken]);

  const eligibleConnections = useMemo(
    () => connections.filter((item) =>
      item.exchange === "binance_spot"
      && item.environment === "testnet"
      && item.status === "connected"
      && item.permission_summary.environment === "testnet"
      && item.permission_summary.key_trade_permission_verified === true
      && item.permission_summary.test_order_validation?.validated === true
      && item.permission_summary.test_order_validation?.matching_engine_submission === false
    ),
    [connections]
  );

  const activeSession = useMemo(
    () => activeSessions.find((item) => item.status === "active") ?? null,
    [activeSessions]
  );

  const loadWorkspaceData = useCallback(async (workspaceId: string) => {
    const [rows, sessions, ready, status, orderRows] = await Promise.all([
      apiFetch<Connection[]>(`/api/v1/workspaces/${workspaceId}/exchange-connections`),
      apiFetch<{ sessions: ExecutionSession[] }>(`/api/v1/workspaces/${workspaceId}/execution/sessions/active`),
      apiFetch<Readiness>(`/api/v1/workspaces/${workspaceId}/execution/readiness`),
      apiFetch<{ halted: boolean }>(`/api/v1/workspaces/${workspaceId}/execution/status`),
      apiFetch<{ orders: ExecutionOrder[] }>(`/api/v1/workspaces/${workspaceId}/execution/orders?limit=100`)
    ]);
    setConnections(rows);
    setActiveSessions(sessions.sessions);
    setReadiness(ready);
    setHalted(status.halted);
    setOrders(orderRows.orders);
    const activeConnectionId = sessions.sessions.find((item) => item.status === "active")?.connection_id;
    setConnectionId(
      activeConnectionId && rows.some((item) => item.id === activeConnectionId)
        ? activeConnectionId
        : eligibleChoice(rows, "")?.id ?? ""
    );
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      if (isPending) return;
      if (!session?.user) {
        setLoading(false);
        return;
      }
      try {
        const profile = await apiFetch<{ workspaces: Workspace[] }>("/api/v1/me");
        if (!active) return;
        const firstWorkspace = profile.workspaces[0] ?? null;
        setWorkspace(firstWorkspace);
        if (firstWorkspace) {
          const [rows, sessions, ready, status, orderRows] = await Promise.all([
            apiFetch<Connection[]>(`/api/v1/workspaces/${firstWorkspace.id}/exchange-connections`),
            apiFetch<{ sessions: ExecutionSession[] }>(`/api/v1/workspaces/${firstWorkspace.id}/execution/sessions/active`),
            apiFetch<Readiness>(`/api/v1/workspaces/${firstWorkspace.id}/execution/readiness`),
            apiFetch<{ halted: boolean }>(`/api/v1/workspaces/${firstWorkspace.id}/execution/status`),
            apiFetch<{ orders: ExecutionOrder[] }>(`/api/v1/workspaces/${firstWorkspace.id}/execution/orders?limit=100`)
          ]);
          if (!active) return;
          setConnections(rows);
          setActiveSessions(sessions.sessions);
          setReadiness(ready);
          setHalted(status.halted);
          setOrders(orderRows.orders);
          const activeConnectionId = sessions.sessions.find((item) => item.status === "active")?.connection_id;
          setConnectionId(
            activeConnectionId && rows.some((item) => item.id === activeConnectionId)
              ? activeConnectionId
              : eligibleChoice(rows, "")?.id ?? ""
          );
        }
      } catch (error) {
        if (active) setNotice({
          kind: "error",
          message: error instanceof Error ? error.message : "Could not load the execution workspace."
        });
      } finally {
        if (active) setLoading(false);
      }
    }
    void bootstrap();
    return () => { active = false; };
  }, [apiFetch, isPending, session?.user]);

  async function refreshAll(showNotice = false) {
    if (!workspace) return;
    setBusy("refresh");
    try {
      await loadWorkspaceData(workspace.id);
      if (showNotice) setNotice({ kind: "success", message: "Execution status refreshed." });
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Refresh failed." });
    } finally {
      setBusy(null);
    }
  }

  async function openSession() {
    if (!workspace || !connectionId || !exclusiveControl) return;
    setBusy("session-open");
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/workspaces/${workspace.id}/execution/sessions`,
        {
          method: "POST",
          body: JSON.stringify({ connection_id: connectionId, exclusive_atlas_control: true })
        }
      );
      setExclusiveControl(false);
      await loadWorkspaceData(workspace.id);
      setNotice({ kind: "success", message: "Dedicated Binance Spot Testnet session opened." });
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Could not open Testnet session." });
    } finally {
      setBusy(null);
    }
  }

  async function refreshAccountEvidence() {
    if (!workspace || !activeSession) return;
    setBusy("account-refresh");
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/workspaces/${workspace.id}/execution/sessions/${activeSession.id}/refresh-evidence`,
        { method: "POST" }
      );
      await loadWorkspaceData(workspace.id);
      setNotice({ kind: "success", message: "BTC/USDT activity evidence and signed account balances reconciled; readiness recalculated." });
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Could not refresh Testnet account evidence." });
    } finally {
      setBusy(null);
    }
  }

  async function closeSession() {
    if (!workspace || !activeSession || !closeReason.trim()) return;
    setBusy("session-close");
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/workspaces/${workspace.id}/execution/sessions/${activeSession.id}/close`,
        { method: "POST", body: JSON.stringify({ reason: closeReason.trim() }) }
      );
      await loadWorkspaceData(workspace.id);
      setNotice({ kind: "success", message: "Testnet execution session closed." });
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Could not close session." });
    } finally {
      setBusy(null);
    }
  }

  function buildOrderBody() {
    if (!connectionId) throw new Error("Select a verified Binance Spot Testnet account.");
    const normalizedInstrument = instrument.trim().toUpperCase();
    if (normalizedInstrument !== "BTC/USDT") {
      throw new Error("Atlas V0.1 Testnet execution is restricted to BTC/USDT.");
    }
    const parsedQuantity = Number(quantity);
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      throw new Error("Quantity must be a positive number.");
    }
    const body: Record<string, unknown> = {
      intent_id: crypto.randomUUID(),
      connection_id: connectionId,
      instrument_id: normalizedInstrument,
      side,
      quantity,
      order_type: orderType,
      time_in_force: timeInForce,
      ownership_confirmed: ownershipConfirmed,
      possession_confirmed: possessionConfirmed
    };
    if (orderType === "limit") {
      const parsedLimit = Number(limitPrice);
      if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
        throw new Error("Enter a valid positive limit price.");
      }
      body.limit_price = limitPrice;
    }
    return body;
  }

  async function previewOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || !activeSession || halted) return;
    setNotice(null);
    setPreview(null);
    setPreviewBody(null);
    setConfirmOrder(false);
    setOwnershipConfirmed(false);
    setPossessionConfirmed(false);
    try {
      const body = buildOrderBody();
      setPreview({
        intent: body,
        execution_environment: "Binance Spot Testnet"
      });
      setPreviewBody(body);
      setNotice({
        kind: "info",
        message: "Order intent is ready for review. No server-side risk approval has occurred and no order has been sent. Atlas will rebuild account evidence and apply deterministic gates after your explicit confirmation."
      });
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Order intent could not be reviewed." });
    }
  }

  async function executeOrder() {
    if (
      !workspace
      || !preview
      || !previewBody
      || !confirmOrder
      || halted
      || !supervisedOrderRoutesAvailable
      || (side === "sell" && (!ownershipConfirmed || !possessionConfirmed))
    ) return;
    setBusy("execute");
    setNotice(null);
    try {
      const result = await apiFetch<ExecutionResponse>(
        `/api/v1/workspaces/${workspace.id}/execution/orders/submit`,
        {
          method: "POST",
          body: JSON.stringify({
            ...previewBody,
            ownership_confirmed: ownershipConfirmed,
            possession_confirmed: possessionConfirmed,
            confirm_testnet_order: true
          })
        }
      );
      setSelectedOrder(result.order.order_id);
      const isBlocked = result.outcome === "blocked" || result.order.state === "blocked" || result.order.state === "rejected";
      const message = result.message ?? (
        isBlocked
          ? "Atlas blocked the order after server-side policy or risk checks. No exchange order was submitted."
          : result.outcome === "existing_order"
            ? "Atlas found this intent already recorded and did not submit it again. Reconcile its existing order before taking further action."
            : result.reconcile_required
              ? `Atlas recorded the order as ${stateLabel(result.order.state)}. The exchange outcome requires reconciliation; do not retry this intent.`
              : result.submitted
                ? `Atlas submitted the human-confirmed Testnet order. State: ${stateLabel(result.order.state)}.`
                : `Atlas recorded the order as ${stateLabel(result.order.state)}.`
      );
      setNotice({ kind: isBlocked ? "error" : result.submitted ? "success" : "info", message });
      setPreview(null);
      setPreviewBody(null);
      setConfirmOrder(false);
      setOwnershipConfirmed(false);
      setPossessionConfirmed(false);
      await loadWorkspaceData(workspace.id);
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Order request failed." });
    } finally {
      setBusy(null);
    }
  }

  async function orderAction(orderId: string, action: "reconcile" | "cancel") {
    if (!workspace) return;
    if (action === "cancel" && !window.confirm("Cancel the remaining unfilled quantity of this Testnet order?")) return;
    setBusy(`${action}:${orderId}`);
    setNotice(null);
    try {
      const result = await apiFetch<ExecutionResponse>(
        `/api/v1/workspaces/${workspace.id}/execution/orders/${orderId}/${action}`,
        {
          method: "POST",
          ...(action === "cancel"
            ? { body: JSON.stringify({ confirm: true, reason: "Operator confirmed cancellation in Atlas execution workspace" }) }
            : {})
        }
      );
      setNotice({
        kind: "success",
        message: result.message ?? `Order is now ${stateLabel(result.order.state)}.`
      });
      await loadWorkspaceData(workspace.id);
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : `Could not ${action} order.` });
    } finally {
      setBusy(null);
    }
  }

  async function loadFills(orderId: string) {
    if (!workspace) return;
    setBusy(`fills:${orderId}`);
    setSelectedOrder(orderId);
    try {
      const result = await apiFetch<{ fills: Fill[] }>(
        `/api/v1/workspaces/${workspace.id}/execution/orders/${orderId}/fills`
      );
      setFills(result.fills);
    } catch (error) {
      setFills([]);
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Could not load fills." });
    } finally {
      setBusy(null);
    }
  }

  async function toggleHalt() {
    if (!workspace || !haltReason.trim()) return;
    const action = halted ? "resume" : "halt";
    setBusy(`kill-switch:${action}`);
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/workspaces/${workspace.id}/execution/${action}`,
        { method: "POST", body: JSON.stringify({ reason: haltReason.trim() }) }
      );
      await loadWorkspaceData(workspace.id);
      setNotice({ kind: halted ? "info" : "success", message: halted ? "Workspace execution stop resumed." : "Emergency stop enabled. New order submissions are blocked." });
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Could not update the emergency stop." });
    } finally {
      setBusy(null);
    }
  }

  const sessionReadiness = readiness?.sessions.find((item) => item.session.id === activeSession?.id) ?? null;
  const supervisedOrderRoutesAvailable = Boolean(
    readiness?.order_submission_route_enabled
    && sessionReadiness?.order_submission_route_enabled
  );
  const busyNow = busy !== null;

  if (isPending || loading) {
    return <div className="execution-loading"><LoaderCircle size={20} className="execution-spin" /> Loading execution workspace…</div>;
  }

  if (!session?.user) {
    return (
      <div className="execution-gate">
        <LockKeyhole size={22} />
        <h1>Sign in to access execution</h1>
        <p>Execution controls are available only to authenticated workspace administrators.</p>
        <Link href="/auth/sign-in">Sign in to Atlas</Link>
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="execution-gate">
        <AlertTriangle size={22} />
        <h1>No workspace available</h1>
        <p>This account does not have an Atlas workspace with execution permissions.</p>
        <Link href="/accounts">Review exchange accounts</Link>
      </div>
    );
  }

  return (
    <div className="execution-workspace">
      <header className="execution-hero">
        <div>
          <div className="execution-eyebrow"><span /> SUPERVISED EXECUTION WORKSPACE</div>
          <h1>Execute through Atlas.</h1>
          <p>Order intent, deterministic controls, approval, broker submission and reconciliation in one auditable workflow.</p>
        </div>
        <div className="execution-hero-actions">
          <span className="execution-sandbox-label"><ShieldCheck size={14} /> BINANCE SPOT TESTNET</span>
          <button type="button" className="execution-quiet-button" onClick={() => void refreshAll(true)} disabled={busyNow}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button type="button" className="execution-quiet-button" onClick={() => void refreshAccountEvidence()} disabled={!activeSession || busyNow}>
            {busy === "account-refresh" ? <LoaderCircle size={14} className="execution-spin" /> : <ShieldCheck size={14} />}
            Refresh evidence
          </button>
        </div>
      </header>

      <div className="execution-notice execution-notice-warning">
        <AlertTriangle size={17} />
        <div>
          <strong>Sandbox only. No Production orders.</strong>
          <p>This workspace currently submits only to Binance Spot Testnet after explicit human confirmation. Testnet balances are virtual. Bitget UTA Demo order submission remains disabled pending full UTA risk valuation.</p>
        </div>
      </div>

      {notice ? (
        <div className={`execution-notice execution-notice-${notice.kind}`} role="status">
          {notice.kind === "success" ? <CheckCircle2 size={17} /> : notice.kind === "error" ? <XCircle size={17} /> : <CircleHelp size={17} />}
          <span>{notice.message}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notification">×</button>
        </div>
      ) : null}

      <section className="execution-overview-grid">
        <article className="execution-stat-card">
          <span className="execution-stat-label">Execution route</span>
          <strong>Binance Spot Testnet</strong>
          <small>Virtual funds · sandbox environment</small>
        </article>
        <article className="execution-stat-card">
          <span className="execution-stat-label">Active session</span>
          <strong>{activeSession ? "Open" : "Not open"}</strong>
          <small>{activeSession ? `Started ${formatDate(activeSession.started_at)}` : "A dedicated session is required."}</small>
        </article>
        <article className="execution-stat-card">
          <span className="execution-stat-label">Autonomous execution</span>
          <strong className="execution-muted-status">Disabled</strong>
          <small>Daily baseline and full account-wide activity evidence remain incomplete.</small>
        </article>
        <article className="execution-stat-card">
          <span className="execution-stat-label">Emergency stop</span>
          <strong className={halted ? "execution-halted" : "execution-active"}>{halted ? "Active" : "Inactive"}</strong>
          <small>{halted ? "Submissions are blocked." : "Workspace submissions permitted subject to all gates."}</small>
        </article>
      </section>

      <section className="execution-section">
        <div className="execution-section-heading">
          <div>
            <span className="execution-step-label">01 / ACCOUNT CONTROL</span>
            <h2>Dedicated Testnet session</h2>
            <p>Atlas requires exclusive control of the sandbox account for the duration of a session.</p>
          </div>
          <Link href="/accounts" className="execution-text-link">Manage connections <ArrowUpRight size={14} /></Link>
        </div>

        {activeSession ? (
          <div className="execution-session-card">
            <div className="execution-session-status"><span /> SESSION ACTIVE</div>
            <div className="execution-session-grid">
              <div><small>Account</small><strong>{connections.find((item) => item.id === activeSession.connection_id)?.label ?? "Binance Spot Testnet"}</strong></div>
              <div><small>Opening equity</small><strong>{formatNumber(activeSession.baseline_equity)} USDT</strong></div>
              <div><small>Peak equity</small><strong>{formatNumber(activeSession.peak_equity)} USDT</strong></div>
              <div><small>Started</small><strong>{formatDate(activeSession.started_at)}</strong></div>
            </div>
            <div className="execution-inline-controls">
              <label className="execution-field execution-grow">
                Close reason
                <input value={closeReason} onChange={(event) => setCloseReason(event.target.value)} maxLength={500} />
              </label>
              <button type="button" className="execution-secondary-button" onClick={() => void closeSession()} disabled={busyNow || !closeReason.trim()}>
                <Square size={14} /> Close session
              </button>
            </div>
          </div>
        ) : (
          <div className="execution-session-card">
            <div className="execution-inline-controls">
              <label className="execution-field execution-grow">
                Verified Binance Spot Testnet account
                <select value={connectionId} onChange={(event) => setConnectionId(event.target.value)}>
                  <option value="">Select a verified Testnet account</option>
                  {eligibleConnections.map((item) => (
                    <option value={item.id} key={item.id}>{item.label}</option>
                  ))}
                </select>
              </label>
              <button type="button" className="execution-primary-button" onClick={() => void openSession()} disabled={busyNow || !connectionId || !exclusiveControl}>
                {busy === "session-open" ? <LoaderCircle size={14} className="execution-spin" /> : <PlayCircle size={14} />}
                Open session
              </button>
            </div>
            {eligibleConnections.length === 0 ? (
              <p className="execution-inline-warning">No eligible Testnet account is available. Connect Binance Spot Testnet in Accounts and complete the non-executing API-key permission check.</p>
            ) : null}
            <label className="execution-checkbox">
              <input type="checkbox" checked={exclusiveControl} onChange={(event) => setExclusiveControl(event.target.checked)} />
              <span>I confirm this is a dedicated Binance Spot Testnet account and it will not be traded manually or by other bots during this session.</span>
            </label>
          </div>
        )}

        <div className="execution-readiness-card">
          <div className="execution-readiness-heading">
            <div><ShieldAlert size={17} /><strong>Readiness and evidence</strong></div>
            <span className="execution-readiness-badge">NOT AUTONOMOUSLY READY</span>
          </div>
          <div className="execution-readiness-grid">
            <div><small>Latest account valuation</small><strong>{sessionReadiness?.latest_account_snapshot.status ?? "Not checked"}</strong></div>
            <div><small>UTC daily baseline</small><strong>{sessionReadiness?.daily_baseline.status ?? "Unavailable"}</strong></div>
            <div><small>Order/fill history</small><strong>{sessionReadiness?.activity_coverage.status ?? "Not established"}</strong></div>
            <div><small>Daily loss evidence</small><strong>{sessionReadiness?.activity_coverage.daily_loss ?? "Unknown"}</strong></div>
          </div>
          <p className="execution-readiness-explainer">A session-loss guard is not a UTC daily-loss ledger. Until a verified daily baseline and complete account-wide order/fill coverage exist, Atlas keeps autonomous and standing-mandate execution disabled.</p>
          {(sessionReadiness?.readiness_blockers ?? readiness?.readiness_blockers ?? []).slice(0, 4).map((item) => (
            <div className="execution-blocker" key={item.code}><AlertTriangle size={13} /><span>{item.message}</span></div>
          ))}
        </div>
      </section>

      <section className="execution-section">
        <div className="execution-section-heading">
          <div>
            <span className="execution-step-label">02 / ORDER INTENT</span>
            <h2>Build an order</h2>
            <p>Review the order intent first. After confirmation, Atlas rebuilds signed account evidence and runs deterministic checks on the server before submission.</p>
          </div>
          <span className="execution-route-pill">CASH-FUNDED SPOT ONLY</span>
        </div>
        <div className="execution-ticket">
          <form className="execution-ticket-form" onSubmit={(event) => void previewOrder(event)}>
            <div className="execution-form-row">
              <label className="execution-field">
                Exchange account
                <select value={connectionId} onChange={(event) => { setConnectionId(event.target.value); setPreview(null); setPreviewBody(null); setConfirmOrder(false); }} disabled={Boolean(activeSession)}>
                  <option value="">Select Testnet account</option>
                  {eligibleConnections.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
              <label className="execution-field">
                Instrument
                <input value={instrument} onChange={(event) => { setInstrument(event.target.value); setPreview(null); setPreviewBody(null); setConfirmOrder(false); }} placeholder="BTC/USDT" required />
              </label>
            </div>
            <div className="execution-form-row execution-form-row-four">
              <label className="execution-field">
                Side
                <select value={side} onChange={(event) => { setSide(event.target.value as "buy" | "sell"); setPreview(null); setPreviewBody(null); setConfirmOrder(false); }}>
                  <option value="buy">Buy</option>
                  <option value="sell">Sell</option>
                </select>
              </label>
              <label className="execution-field">
                Quantity (base)
                <input value={quantity} onChange={(event) => { setQuantity(event.target.value); setPreview(null); setPreviewBody(null); setConfirmOrder(false); }} inputMode="decimal" required />
              </label>
              <label className="execution-field">
                Order type
                <select value={orderType} onChange={(event) => { setOrderType(event.target.value as "market" | "limit"); setPreview(null); setPreviewBody(null); setConfirmOrder(false); }}>
                  <option value="market">Market</option>
                  <option value="limit">Limit</option>
                </select>
              </label>
              <label className="execution-field">
                Time in force
                <select value={timeInForce} onChange={(event) => { setTimeInForce(event.target.value as "GTC" | "IOC" | "FOK"); setPreview(null); setPreviewBody(null); setConfirmOrder(false); }}>
                  <option value="GTC">GTC</option>
                  <option value="IOC">IOC</option>
                  <option value="FOK">FOK</option>
                </select>
              </label>
            </div>
            {orderType === "limit" ? (
              <label className="execution-field execution-limit-field">
                Limit price (USDT)
                <input value={limitPrice} onChange={(event) => { setLimitPrice(event.target.value); setPreview(null); setPreviewBody(null); setConfirmOrder(false); }} inputMode="decimal" required />
              </label>
            ) : null}
            <div className="execution-ticket-footer">
              <span>Local review only. No server-side risk approval or exchange request has occurred.</span>
              <button type="submit" className="execution-primary-button" disabled={!activeSession || halted || busyNow}>
                {busy === "preview" ? <LoaderCircle size={14} className="execution-spin" /> : <Activity size={14} />}
                Review order intent
              </button>
            </div>
          </form>
          {!activeSession ? <p className="execution-inline-warning">Open a dedicated Testnet session before reviewing an order intent.</p> : null}
          {halted ? <p className="execution-inline-warning">The workspace emergency stop is active. New order submissions are blocked.</p> : null}
        </div>

        {preview ? (
          <div className="execution-preview-card">
            <div className="execution-preview-heading">
              <div><span className="execution-pass-dot" /><strong>Intent ready for review — not yet risk-approved</strong></div>
              <span>{preview.execution_environment}</span>
            </div>
            <div className="execution-preview-grid">
              <div><small>Instrument</small><strong>{String(preview.intent.instrument_id ?? instrument)}</strong></div>
              <div><small>Side</small><strong>{String(preview.intent.side ?? side).toUpperCase()}</strong></div>
              <div><small>Quantity</small><strong>{String(preview.intent.quantity ?? quantity)}</strong></div>
              <div><small>Order type</small><strong>{String(preview.intent.order_type ?? orderType).toUpperCase()}</strong></div>
              <div><small>Limit price</small><strong>{String(preview.intent.limit_price ?? "—")}</strong></div>
              <div><small>Time in force</small><strong>{String(preview.intent.time_in_force ?? timeInForce)}</strong></div>
            </div>
            <p>Atlas has not approved this order yet. The authenticated API will fetch fresh signed balances and market marks, reconcile the account against the session ledger, re-evaluate policy and risk, and submit only if every server-side gate passes.</p>
            {side === "sell" ? (
              <div className="execution-sell-confirmations">
                <label className="execution-checkbox execution-confirm-checkbox">
                  <input type="checkbox" checked={ownershipConfirmed} onChange={(event) => setOwnershipConfirmed(event.target.checked)} />
                  <span>I confirm I own the BTC being sold.</span>
                </label>
                <label className="execution-checkbox execution-confirm-checkbox">
                  <input type="checkbox" checked={possessionConfirmed} onChange={(event) => setPossessionConfirmed(event.target.checked)} />
                  <span>I confirm I have possession/control of the BTC being sold.</span>
                </label>
              </div>
            ) : null}
            <label className="execution-checkbox execution-confirm-checkbox">
                  <input type="checkbox" checked={confirmOrder} onChange={(event) => setConfirmOrder(event.target.checked)} />
                  <span>I explicitly approve this order for submission to Binance Spot Testnet. I understand Atlas will revalidate the evidence and submit at most once.</span>
                </label>
                {!supervisedOrderRoutesAvailable ? <p className="execution-inline-warning">The supervised Testnet route is currently unavailable. Refresh account evidence and readiness before submitting.</p> : null}
                <div className="execution-ticket-footer">
                  <span>Final confirmation sends one request. Server-side policy, risk and account reconciliation can still block it.</span>
                  <button type="button" className="execution-primary-button" onClick={() => void executeOrder()} disabled={!confirmOrder || busyNow || halted || !supervisedOrderRoutesAvailable || (side === "sell" && (!ownershipConfirmed || !possessionConfirmed))}>
                    {busy === "execute" ? <LoaderCircle size={14} className="execution-spin" /> : <ArrowUpRight size={14} />}
                    Confirm and submit
                  </button>
                </div>
              
          </div>
        ) : null}
      </section>

      <section className="execution-section">
        <div className="execution-section-heading">
          <div>
            <span className="execution-step-label">03 / AUDITABLE LIFECYCLE</span>
            <h2>Orders and fills</h2>
            <p>Atlas reconciles uncertain outcomes by stable client order ID. Never retry a timed-out submission.</p>
          </div>
          <button type="button" className="execution-quiet-button" onClick={() => void refreshAll(true)} disabled={busyNow}>
            <RefreshCw size={14} /> Refresh orders
          </button>
        </div>
        {orders.length === 0 ? (
          <div className="execution-empty"><ClipboardList size={22} /><strong>No Atlas execution orders yet</strong><span>Approved and blocked order proposals will be recorded here.</span></div>
        ) : (
          <div className="execution-table-wrap">
            <table className="execution-table">
              <thead><tr><th>Instrument</th><th>Side</th><th>Quantity</th><th>State</th><th>Created</th><th>Actions</th></tr></thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.order_id}>
                    <td><strong>{order.request.instrument_id ?? "—"}</strong><small>{order.client_order_id}</small></td>
                    <td className={order.request.side === "buy" ? "execution-buy" : "execution-sell"}>{order.request.side?.toUpperCase() ?? "—"}</td>
                    <td>{formatNumber(order.request.quantity, 8)}</td>
                    <td><span className={`execution-order-state state-${order.state}`}>{stateLabel(order.state)}</span></td>
                    <td>{formatDate(order.created_at)}</td>
                    <td>
                      <div className="execution-row-actions">
                        {["submitting", "unknown", "submitted", "partially_filled"].includes(order.state) ? (
                          <button type="button" onClick={() => void orderAction(order.order_id, "reconcile")} disabled={busyNow} aria-label="Reconcile order"><RefreshCw size={13} /></button>
                        ) : null}
                        {["submitted", "partially_filled", "unknown"].includes(order.state) ? (
                          <button type="button" onClick={() => void orderAction(order.order_id, "cancel")} disabled={busyNow} aria-label="Cancel order"><Square size={13} /></button>
                        ) : null}
                        <button type="button" onClick={() => void loadFills(order.order_id)} disabled={busyNow} aria-label="View fills"><ClipboardList size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {selectedOrder ? (
          <div className="execution-fills-panel">
            <div className="execution-fills-heading">
              <strong>Fills · {selectedOrder}</strong>
              <button type="button" onClick={() => { setSelectedOrder(null); setFills([]); }} aria-label="Close fills">×</button>
            </div>
            {fills.length === 0 ? <p>No fills are recorded for this order yet.</p> : (
              <div className="execution-table-wrap">
                <table className="execution-table">
                  <thead><tr><th>Fill ID</th><th>Quantity</th><th>Price</th><th>Fees</th><th>Executed</th></tr></thead>
                  <tbody>
                    {fills.map((fill) => (
                      <tr key={fill.provider_fill_id}>
                        <td>{fill.provider_fill_id}</td>
                        <td>{formatNumber(fill.quantity, 8)}</td>
                        <td>{formatNumber(fill.price, 8)}</td>
                        <td>{fill.fees.map((fee) => `${fee.amount} ${fee.currency}`).join(", ") || "—"}</td>
                        <td>{formatDate(fill.executed_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </section>

      <section className="execution-section execution-kill-switch-section">
        <div className="execution-section-heading">
          <div>
            <span className="execution-step-label">04 / OPERATOR CONTROL</span>
            <h2>Workspace emergency stop</h2>
            <p>Stops new submissions. It does not automatically cancel existing exchange orders.</p>
          </div>
          <span className={halted ? "execution-halted-pill" : "execution-live-pill"}>{halted ? "HALTED" : "ACTIVE"}</span>
        </div>
        <div className="execution-inline-controls">
          <label className="execution-field execution-grow">
            Operator reason
            <input value={haltReason} onChange={(event) => setHaltReason(event.target.value)} maxLength={500} />
          </label>
          <button type="button" className={halted ? "execution-secondary-button" : "execution-danger-button"} onClick={() => void toggleHalt()} disabled={busyNow || !haltReason.trim()}>
            {halted ? <PlayCircle size={14} /> : <PauseCircle size={14} />}
            {halted ? "Resume submissions" : "Halt submissions"}
          </button>
        </div>
      </section>

      <section className="execution-provider-note">
        <div><ShieldCheck size={17} /><strong>Bitget remains connected, not executable</strong></div>
        <p>Bitget UTA Demo account access and account-wide Spot history are supported. Its order route remains disabled until Atlas can value and reconcile all UTA product exposure and balances. Bitget Production is not exposed to this execution workspace.</p>
        <Link href="/accounts">View connected exchange accounts <ArrowUpRight size={13} /></Link>
      </section>
    </div>
  );
}

function eligibleChoice(rows: Connection[], preferredId: string): Connection | null {
  const preferred = rows.find((item) => item.id === preferredId);
  const isEligible = (item: Connection) =>
    item.exchange === "binance_spot"
    && item.environment === "testnet"
    && item.status === "connected"
    && item.permission_summary.environment === "testnet"
    && item.permission_summary.key_trade_permission_verified === true
    && item.permission_summary.test_order_validation?.validated === true
    && item.permission_summary.test_order_validation?.matching_engine_submission === false;
  return preferred && isEligible(preferred) ? preferred : rows.find(isEligible) ?? null;
}
