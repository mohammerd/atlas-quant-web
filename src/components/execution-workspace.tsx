"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  ExternalLink,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SquareArrowOutUpRight,
  XCircle
} from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { atlasApiUrl } from "@/lib/atlas-api";

type Workspace = { id: string; name: string; role: string };
type Connection = {
  id: string;
  exchange: string;
  environment: string;
  label: string;
  status: string;
  api_key_hint: string;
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
  autonomous_execution_ready?: boolean;
  supervised_testnet_order_api_available?: boolean;
  human_confirmation_required?: boolean;
};
type Readiness = {
  halted: boolean;
  execution_ready: boolean;
  autonomous_execution_ready?: boolean;
  order_submission_enabled: boolean;
  supervised_testnet_order_api_available?: boolean;
  human_confirmation_required?: boolean;
  sessions: Array<{
    session: ExecutionSession;
    supervised_testnet_order_api_available?: boolean;
    autonomous_execution_ready?: boolean;
    daily_baseline?: { status: string; reason_code?: string; total_equity?: string; utc_date?: string };
    activity_coverage?: { status: string; orders_today: number | null; daily_loss: string | null };
    readiness_blockers: Array<{ code: string; message: string }>;
  }>;
  readiness_blockers: Array<{ code: string; message: string }>;
};
type OrderRecord = {
  order_id: string;
  client_order_id: string;
  state: string;
  created_at: string;
  updated_at: string;
  approval_actor_id: string | null;
  venue_order_id: string | null;
  request: {
    intent_id: string;
    instrument_id: string;
    side: string;
    quantity: string;
    order_type: string;
    limit_price: string | null;
    time_in_force: string;
  };
  pretrade: {
    allowed?: boolean;
    rejection_code?: string | null;
    risk?: { outcome?: string; rejection_codes?: string[]; explanation?: string };
    compliance?: { policy_checks_passed?: boolean; code?: string; explanation?: string };
    account_evidence?: {
      account_equity?: string;
      current_market_mark?: string;
      order_reference_price?: string;
      available_quote_balance?: string;
      available_base_quantity?: string;
      market_data_at?: string;
      session_start_equity?: string;
      daily_loss_scope?: string;
    };
  };
};
type Preview = {
  allowed: boolean;
  intent: Record<string, unknown>;
  pretrade: {
    allowed: boolean;
    rejection_code: string | null;
    compliance: { policy_checks_passed: boolean; code: string; explanation: string };
    risk: { outcome: string; rejection_codes: string[]; explanation: string };
  };
  risk_evidence: {
    environment: string;
    session_id: string;
    instrument_id: string;
    order_reference_price: string;
    current_market_mark: string;
    market_data_at: string;
    account_equity: string;
    session_start_equity: string;
    available_quote_balance: string;
    available_base_quantity: string;
    gross_exposure: string;
    daily_loss_scope: string;
    daily_activity_history: string;
  };
  execution_environment: string;
  human_confirmation_required: boolean;
  autonomous_execution_enabled: boolean;
};
type ExecutionResult = {
  order: OrderRecord;
  duplicate_request?: boolean;
  execution_outcome?: string;
  message?: string;
};

type Notice = { kind: "success" | "error" | "info"; message: string };

function formatAmount(value: string | number | null | undefined, digits = 4): string {
  if (value === null || value === undefined || value === "") return "—";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return String(value);
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits
  }).format(amount);
}

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function errorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && "message" in detail) {
      const message = (detail as { message?: unknown }).message;
      if (typeof message === "string") return message;
      if ("code" in detail && typeof (detail as { code?: unknown }).code === "string") {
        return String((detail as { code: string }).code).replaceAll("_", " ");
      }
    }
  }
  return fallback;
}

function orderStateLabel(state: string): string {
  return state.replaceAll("_", " ");
}

export function ExecutionWorkspace() {
  const { data: session, isPending } = authClient.useSession();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [selectedConnectionId, setSelectedConnectionId] = useState("");
  const [activeSessions, setActiveSessions] = useState<ExecutionSession[]>([]);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dedicatedAccountAcknowledged, setDedicatedAccountAcknowledged] = useState(false);
  const [closeReason, setCloseReason] = useState("Testnet session closed by workspace operator");
  const [instrument, setInstrument] = useState("BTC/USDT");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [quantity, setQuantity] = useState("0.001");
  const [orderType, setOrderType] = useState<"market" | "limit">("market");
  const [limitPrice, setLimitPrice] = useState("");
  const [timeInForce, setTimeInForce] = useState<"GTC" | "IOC" | "FOK">("GTC");
  const [intentId, setIntentId] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [orderConfirmed, setOrderConfirmed] = useState(false);
  const [lastResult, setLastResult] = useState<ExecutionResult | null>(null);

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

  const loadWorkspaceData = useCallback(async (workspaceId: string) => {
    const [connectionRows, sessionPayload, readinessPayload, orderPayload] = await Promise.all([
      apiFetch<Connection[]>(`/api/v1/workspaces/${workspaceId}/exchange-connections`),
      apiFetch<{ sessions: ExecutionSession[] }>(`/api/v1/workspaces/${workspaceId}/execution/sessions/active`),
      apiFetch<Readiness>(`/api/v1/workspaces/${workspaceId}/execution/readiness`),
      apiFetch<{ orders: OrderRecord[] }>(`/api/v1/workspaces/${workspaceId}/execution/orders?limit=100`)
    ]);
    setConnections(connectionRows);
    setActiveSessions(sessionPayload.sessions ?? []);
    setReadiness(readinessPayload);
    setOrders(orderPayload.orders ?? []);
    setSelectedConnectionId((current) => {
      const eligible = connectionRows.filter((item) =>
        item.exchange === "binance_spot" &&
        item.environment === "testnet" &&
        item.status === "connected"
      );
      if (eligible.some((item) => item.id === current)) return current;
      return eligible[0]?.id ?? "";
    });
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      if (isPending) return;
      if (!session?.user) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setNotice(null);
      try {
        const profile = await apiFetch<{ workspaces: Workspace[] }>("/api/v1/me");
        if (!active) return;
        const selectedWorkspace = profile.workspaces[0] ?? null;
        setWorkspace(selectedWorkspace);
        if (!selectedWorkspace) {
          setNotice({ kind: "error", message: "No Atlas workspace is available for this account." });
          return;
        }
        await loadWorkspaceData(selectedWorkspace.id);
      } catch (cause) {
        if (active) setNotice({
          kind: "error",
          message: cause instanceof Error ? cause.message : "Could not load the execution workspace."
        });
      } finally {
        if (active) setLoading(false);
      }
    }
    void bootstrap();
    return () => { active = false; };
  }, [apiFetch, isPending, loadWorkspaceData, session?.user]);

  const eligibleConnections = useMemo(
    () => connections.filter((item) =>
      item.exchange === "binance_spot" &&
      item.environment === "testnet" &&
      item.status === "connected"
    ),
    [connections]
  );
  const selectedConnection = eligibleConnections.find(item => item.id === selectedConnectionId) ?? null;
  const activeSession = activeSessions.find(item =>
    item.connection_id === selectedConnectionId && item.status === "active"
  ) ?? null;
  const sessionReadiness = readiness?.sessions.find(item =>
    item.session.connection_id === selectedConnectionId
  ) ?? null;
  const supervisedAvailable = Boolean(
    readiness?.supervised_testnet_order_api_available &&
    sessionReadiness?.supervised_testnet_order_api_available &&
    !readiness.halted
  );

  const refresh = async () => {
    if (!workspace) return;
    setBusy("refresh");
    setNotice(null);
    try {
      await loadWorkspaceData(workspace.id);
      setNotice({ kind: "success", message: "Execution workspace refreshed." });
    } catch (cause) {
      setNotice({ kind: "error", message: cause instanceof Error ? cause.message : "Refresh failed." });
    } finally {
      setBusy(null);
    }
  };

  async function startSession() {
    if (!workspace || !selectedConnection) return;
    setBusy("session-start");
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/workspaces/${workspace.id}/execution/sessions`,
        {
          method: "POST",
          body: JSON.stringify({
            connection_id: selectedConnection.id,
            exclusive_atlas_control: true
          })
        }
      );
      setDedicatedAccountAcknowledged(false);
      await loadWorkspaceData(workspace.id);
      setNotice({
        kind: "success",
        message: "Binance Spot Testnet session opened. The account baseline was captured by Atlas."
      });
    } catch (cause) {
      setNotice({
        kind: "error",
        message: cause instanceof Error ? cause.message : "Could not open the Testnet session."
      });
    } finally {
      setBusy(null);
    }
  }

  async function endSession() {
    if (!workspace || !activeSession) return;
    setBusy("session-close");
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/workspaces/${workspace.id}/execution/sessions/${activeSession.id}/close`,
        {
          method: "POST",
          body: JSON.stringify({ reason: closeReason })
        }
      );
      setPreview(null);
      setIntentId("");
      setOrderConfirmed(false);
      await loadWorkspaceData(workspace.id);
      setNotice({ kind: "success", message: "Testnet session closed." });
    } catch (cause) {
      setNotice({ kind: "error", message: cause instanceof Error ? cause.message : "Could not close the session." });
    } finally {
      setBusy(null);
    }
  }

  function invalidatePreview() {
    setPreview(null);
    setIntentId("");
    setOrderConfirmed(false);
    setLastResult(null);
  }

  function buildOrderBody(confirm: boolean) {
    const body: Record<string, string | boolean> = {
      intent_id: intentId,
      connection_id: selectedConnectionId,
      instrument_id: instrument.trim().toUpperCase(),
      side,
      quantity: quantity.trim(),
      order_type: orderType,
      time_in_force: timeInForce,
      confirm
    };
    if (orderType === "limit") body.limit_price = limitPrice.trim();
    return body;
  }

  async function requestPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || !selectedConnection || !activeSession) return;
    setBusy("preview");
    setNotice(null);
    setLastResult(null);
    try {
      const nextIntentId = crypto.randomUUID();
      setIntentId(nextIntentId);
      const result = await apiFetch<Preview>(
        `/api/v1/workspaces/${workspace.id}/execution/orders/preview`,
        {
          method: "POST",
          body: JSON.stringify({
            ...buildOrderBody(false),
            intent_id: nextIntentId
          })
        }
      );
      setPreview(result);
      setOrderConfirmed(false);
      setNotice({
        kind: result.allowed ? "info" : "error",
        message: result.allowed
          ? "Preview passed the current deterministic checks. Review the evidence, then confirm the Testnet order explicitly."
          : `Order blocked by Atlas: ${result.pretrade.rejection_code ?? "pre-trade policy"}.`
      });
    } catch (cause) {
      setPreview(null);
      setIntentId("");
      setNotice({
        kind: "error",
        message: cause instanceof Error ? cause.message : "The order preview could not be completed."
      });
    } finally {
      setBusy(null);
    }
  }

  async function placeTestnetOrder() {
    if (!workspace || !selectedConnection || !activeSession || !preview?.allowed || !intentId || !orderConfirmed) return;
    setBusy("execute");
    setNotice(null);
    try {
      const result = await apiFetch<ExecutionResult>(
        `/api/v1/workspaces/${workspace.id}/execution/orders/execute`,
        {
          method: "POST",
          body: JSON.stringify(buildOrderBody(true))
        }
      );
      setLastResult(result);
      setPreview(null);
      setOrderConfirmed(false);
      await loadWorkspaceData(workspace.id);
      if (result.order.state === "blocked") {
        setNotice({ kind: "error", message: `Atlas blocked the order: ${result.order.pretrade.risk?.rejection_codes?.join(", ") || result.order.pretrade.rejection_code || "risk checks"}.` });
      } else if (result.execution_outcome) {
        setNotice({ kind: "info", message: result.message ?? "Order outcome requires reconciliation. Do not submit again." });
      } else if (result.duplicate_request) {
        setNotice({ kind: "info", message: "Atlas returned the existing order for this idempotency key. No duplicate order was submitted." });
      } else {
        setNotice({ kind: "success", message: `Testnet order recorded by Atlas: ${orderStateLabel(result.order.state)}.` });
      }
      setIntentId("");
    } catch (cause) {
      setNotice({
        kind: "error",
        message: cause instanceof Error ? cause.message : "The order request could not be completed."
      });
    } finally {
      setBusy(null);
    }
  }

  async function manageOrder(orderId: string, action: "reconcile" | "cancel") {
    if (!workspace) return;
    setBusy(`${action}:${orderId}`);
    setNotice(null);
    try {
      const result = await apiFetch<ExecutionResult>(
        `/api/v1/workspaces/${workspace.id}/execution/orders/${orderId}/${action}`,
        { method: "POST" }
      );
      setLastResult(result);
      await loadWorkspaceData(workspace.id);
      setNotice({
        kind: result.execution_outcome ? "info" : "success",
        message: result.message ?? `Order ${action} request processed: ${orderStateLabel(result.order.state)}.`
      });
    } catch (cause) {
      setNotice({
        kind: "error",
        message: cause instanceof Error ? cause.message : `Could not ${action} this order.`
      });
    } finally {
      setBusy(null);
    }
  }

  const showSignIn = !isPending && !session?.user;
  if (showSignIn) {
    return (
      <div className="execution-page">
        <section className="execution-empty-card">
          <LockKeyhole size={26} aria-hidden="true" />
          <h1>Sign in to access execution</h1>
          <p>Private exchange accounts and Testnet order controls are available only to authenticated workspace administrators.</p>
          <Link className="button-primary" href="/auth/sign-in">Sign in to Atlas</Link>
        </section>
      </div>
    );
  }

  if (loading || isPending) {
    return (
      <div className="execution-page">
        <div className="execution-loading"><LoaderCircle className="spin" size={20} /> Loading execution workspace…</div>
      </div>
    );
  }

  return (
    <div className="execution-page">
      <header className="execution-page-header">
        <div>
          <div className="execution-eyebrow"><Activity size={14} /> ATLAS EXECUTION</div>
          <h1>Execution workspace</h1>
          <p>Supervised exchange execution, with risk evidence checked by Atlas before each Testnet order.</p>
        </div>
        <button className="execution-secondary-button" type="button" onClick={() => void refresh()} disabled={busy !== null}>
          <RefreshCw size={15} className={busy === "refresh" ? "spin" : ""} /> Refresh
        </button>
      </header>

      <section className="execution-environment-banner">
        <div className="execution-banner-icon"><ShieldCheck size={20} /></div>
        <div className="execution-banner-copy">
          <strong>Binance Spot Testnet · virtual funds only</strong>
          <span>Orders are sent to the Binance Spot Testnet matching engine. Production exchange accounts are not accepted by this workspace.</span>
        </div>
        <span className="execution-env-pill"><span /> SANDBOX</span>
      </section>

      {notice ? (
        <div className={`execution-notice ${notice.kind}`} role="status">
          {notice.kind === "success" ? <CheckCircle2 size={17} /> : notice.kind === "error" ? <XCircle size={17} /> : <AlertTriangle size={17} />}
          <span>{notice.message}</span>
          <button type="button" aria-label="Dismiss notice" onClick={() => setNotice(null)}>×</button>
        </div>
      ) : null}

      <div className="execution-status-grid">
        <section className="execution-status-card">
          <div className="execution-card-heading">
            <span className="execution-card-icon"><ShieldCheck size={17} /></span>
            <span>Supervised Testnet orders</span>
          </div>
          <strong className={supervisedAvailable ? "execution-value-good" : "execution-value-muted"}>
            {supervisedAvailable ? "Available" : "Not ready"}
          </strong>
          <p>{supervisedAvailable ? "Human-confirmed order route available for this active sandbox session." : "Connect a Binance Spot Testnet account and open a dedicated session."}</p>
        </section>
        <section className="execution-status-card">
          <div className="execution-card-heading">
            <span className="execution-card-icon muted"><LockKeyhole size={17} /></span>
            <span>Autonomous execution</span>
          </div>
          <strong className="execution-value-muted">Disabled</strong>
          <p>Standing mandates and agent order submission remain off until complete daily risk history is verified.</p>
        </section>
        <section className="execution-status-card">
          <div className="execution-card-heading">
            <span className="execution-card-icon warning"><Clock3 size={17} /></span>
            <span>Daily account history</span>
          </div>
          <strong className="execution-value-warning">Not established</strong>
          <p>Session-loss checks are not a substitute for complete UTC-day P&amp;L and order-count evidence.</p>
        </section>
      </div>

      <section className="execution-panel">
        <div className="execution-panel-heading">
          <div>
            <div className="execution-section-kicker">01 · ACCOUNT SESSION</div>
            <h2>Dedicated Testnet account</h2>
            <p>Select an active Binance Spot Testnet connection and open an exclusive Atlas session.</p>
          </div>
          {activeSession ? <span className="execution-state-pill active"><span /> SESSION ACTIVE</span> : <span className="execution-state-pill idle">NO ACTIVE SESSION</span>}
        </div>

        {eligibleConnections.length === 0 ? (
          <div className="execution-empty-inline">
            <WalletCards size={22} />
            <div>
              <strong>No Binance Spot Testnet account connected</strong>
              <p>Connect a dedicated Testnet account in Atlas Accounts first. Production and Bitget accounts are not available to this order route.</p>
              <Link href="/accounts" className="execution-inline-link">Open exchange accounts <SquareArrowOutUpRight size={14} /></Link>
            </div>
          </div>
        ) : (
          <>
            <div className="execution-form-grid">
              <label className="execution-field">
                <span>Exchange account</span>
                <select
                  value={selectedConnectionId}
                  onChange={(event) => {
                    setSelectedConnectionId(event.target.value);
                    invalidatePreview();
                    setDedicatedAccountAcknowledged(false);
                  }}
                  disabled={busy !== null || Boolean(activeSession)}
                >
                  {eligibleConnections.map(item => (
                    <option value={item.id} key={item.id}>{item.label} · key ••••{item.api_key_hint}</option>
                  ))}
                </select>
              </label>
              <div className="execution-connection-facts">
                <span>Provider <strong>Binance Spot</strong></span>
                <span>Environment <strong>Testnet</strong></span>
                <span>Account status <strong>{selectedConnection?.status ?? "—"}</strong></span>
              </div>
            </div>

            {activeSession ? (
              <div className="execution-session-active">
                <div className="execution-session-symbol"><CheckCircle2 size={19} /></div>
                <div className="execution-session-info">
                  <strong>Atlas controls this Testnet session</strong>
                  <span>Started {formatTimestamp(activeSession.started_at)} · Opening equity {formatAmount(activeSession.baseline_equity, 2)} {activeSession.quote_currency}</span>
                  <small>This account must not be traded manually or by other bots until the session is closed.</small>
                </div>
                <div className="execution-session-close">
                  <input aria-label="Session close reason" value={closeReason} onChange={event => setCloseReason(event.target.value)} maxLength={500} />
                  <button type="button" className="execution-secondary-button danger" onClick={() => void endSession()} disabled={busy !== null || !closeReason.trim()}>
                    {busy === "session-close" ? <LoaderCircle className="spin" size={15} /> : null} Close session
                  </button>
                </div>
              </div>
            ) : (
              <div className="execution-session-start">
                <div className="execution-session-caveat">
                  <ShieldAlert size={18} />
                  <div>
                    <strong>Exclusive account control is required</strong>
                    <p>Opening a session captures a signed account snapshot and opening equity. Existing exchange open orders, unsupported balances or incomplete valuation will block session startup.</p>
                  </div>
                </div>
                <label className="execution-acknowledgement">
                  <input
                    type="checkbox"
                    checked={dedicatedAccountAcknowledged}
                    onChange={event => setDedicatedAccountAcknowledged(event.target.checked)}
                    disabled={busy !== null}
                  />
                  <span>I confirm this Binance Spot Testnet account is dedicated to Atlas and will not be used manually or by another bot during this session.</span>
                </label>
                <button className="execution-primary-button" type="button" onClick={() => void startSession()} disabled={!selectedConnection || !dedicatedAccountAcknowledged || busy !== null}>
                  {busy === "session-start" ? <LoaderCircle className="spin" size={16} /> : <LockKeyhole size={16} />}
                  Open Testnet session
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <section className={`execution-panel ${!activeSession ? "execution-panel-disabled" : ""}`}>
        <div className="execution-panel-heading">
          <div>
            <div className="execution-section-kicker">02 · ORDER WORKSPACE</div>
            <h2>Build and preview an order</h2>
            <p>Atlas reads account balances and live Testnet marks, then evaluates policy and deterministic risk limits.</p>
          </div>
          <span className="execution-human-pill"><LockKeyhole size={13} /> HUMAN APPROVAL</span>
        </div>

        {!activeSession ? (
          <div className="execution-disabled-overlay">
            <LockKeyhole size={20} />
            <strong>Open a dedicated Testnet session first</strong>
            <span>Order preview and execution remain locked until Atlas has captured a valid session baseline.</span>
          </div>
        ) : (
          <form className="execution-order-form" onSubmit={requestPreview}>
            <div className="execution-order-topline">
              <div className="execution-side-switch" role="group" aria-label="Order side">
                <button className={side === "buy" ? "active buy" : ""} type="button" onClick={() => { setSide("buy"); invalidatePreview(); }} disabled={busy !== null}>
                  <ArrowDownRight size={15} /> Buy
                </button>
                <button className={side === "sell" ? "active sell" : ""} type="button" onClick={() => { setSide("sell"); invalidatePreview(); }} disabled={busy !== null}>
                  <ArrowUpRight size={15} /> Sell
                </button>
              </div>
              <span className="execution-form-hint">USDT-quoted crypto Spot only</span>
            </div>
            <div className="execution-form-grid four">
              <label className="execution-field">
                <span>Instrument</span>
                <input value={instrument} onChange={event => { setInstrument(event.target.value.toUpperCase()); invalidatePreview(); }} placeholder="BTC/USDT" pattern="[A-Za-z0-9]{2,12}/USDT" required disabled={busy !== null} />
              </label>
              <label className="execution-field">
                <span>Order type</span>
                <select value={orderType} onChange={event => { setOrderType(event.target.value as "market" | "limit"); invalidatePreview(); }} disabled={busy !== null}>
                  <option value="market">Market</option>
                  <option value="limit">Limit</option>
                </select>
              </label>
              <label className="execution-field">
                <span>Quantity</span>
                <input value={quantity} onChange={event => { setQuantity(event.target.value); invalidatePreview(); }} type="number" min="0.00000001" step="any" inputMode="decimal" required disabled={busy !== null} />
              </label>
              {orderType === "limit" ? (
                <label className="execution-field">
                  <span>Limit price (USDT)</span>
                  <input value={limitPrice} onChange={event => { setLimitPrice(event.target.value); invalidatePreview(); }} type="number" min="0.00000001" step="any" inputMode="decimal" required disabled={busy !== null} />
                </label>
              ) : (
                <label className="execution-field">
                  <span>Time in force</span>
                  <select value={timeInForce} onChange={event => { setTimeInForce(event.target.value as "GTC" | "IOC" | "FOK"); invalidatePreview(); }} disabled={busy !== null}>
                    <option value="GTC">GTC</option>
                    <option value="IOC">IOC</option>
                    <option value="FOK">FOK</option>
                  </select>
                </label>
              )}
            </div>
            {orderType === "limit" ? (
              <label className="execution-field execution-tif-field">
                <span>Time in force</span>
                <select value={timeInForce} onChange={event => { setTimeInForce(event.target.value as "GTC" | "IOC" | "FOK"); invalidatePreview(); }} disabled={busy !== null}>
                  <option value="GTC">GTC · Good till cancelled</option>
                  <option value="IOC">IOC · Immediate or cancel</option>
                  <option value="FOK">FOK · Fill or kill</option>
                </select>
              </label>
            ) : null}
            <div className="execution-order-actions">
              <span>Preview is read-only. No venue order is sent until you explicitly confirm the next step.</span>
              <button className="execution-primary-button" type="submit" disabled={busy !== null || !quantity || !instrument.trim() || (orderType === "limit" && !limitPrice)}>
                {busy === "preview" ? <LoaderCircle className="spin" size={16} /> : <Activity size={16} />}
                Preview order
              </button>
            </div>
          </form>
        )}

        {preview ? (
          <div className="execution-preview">
            <div className="execution-preview-header">
              <div>
                <span className="execution-section-kicker">LIVE TESTNET EVIDENCE</span>
                <h3>{preview.intent.side as string} {preview.risk_evidence.instrument_id}</h3>
              </div>
              <span className={preview.allowed ? "execution-state-pill active" : "execution-state-pill blocked"}>
                {preview.allowed ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                {preview.allowed ? "PRE-TRADE PASSED" : "ORDER BLOCKED"}
              </span>
            </div>
            <div className="execution-evidence-grid">
              <div><span>Market mark</span><strong>{formatAmount(preview.risk_evidence.current_market_mark, 6)} USDT</strong></div>
              <div><span>Account equity</span><strong>{formatAmount(preview.risk_evidence.account_equity, 2)} USDT</strong></div>
              <div><span>Available USDT</span><strong>{formatAmount(preview.risk_evidence.available_quote_balance, 4)}</strong></div>
              <div><span>Free base quantity</span><strong>{formatAmount(preview.risk_evidence.available_base_quantity, 8)}</strong></div>
              <div><span>Session opening equity</span><strong>{formatAmount(preview.risk_evidence.session_start_equity, 2)} USDT</strong></div>
              <div><span>Market data timestamp</span><strong>{formatTimestamp(preview.risk_evidence.market_data_at)}</strong></div>
            </div>
            <div className="execution-gate-row">
              <div className={preview.pretrade.compliance.policy_checks_passed ? "pass" : "fail"}>
                {preview.pretrade.compliance.policy_checks_passed ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                <span>Atlas policy</span><strong>{preview.pretrade.compliance.code.replaceAll("_", " ")}</strong>
              </div>
              <div className={preview.pretrade.risk.outcome === "approved" ? "pass" : "fail"}>
                {preview.pretrade.risk.outcome === "approved" ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                <span>Deterministic risk</span><strong>{preview.pretrade.risk.outcome}</strong>
              </div>
            </div>
            {!preview.allowed ? (
              <div className="execution-block-reason">
                <AlertTriangle size={16} />
                <span>{preview.pretrade.risk.explanation || preview.pretrade.compliance.explanation || preview.pretrade.rejection_code || "One or more pre-trade checks rejected this order."}</span>
              </div>
            ) : (
              <>
                <div className="execution-preview-warning">
                  <AlertTriangle size={16} />
                  <span>Session-loss scope only. Full UTC daily loss and complete account-wide daily order history are not established. Autonomous trading remains disabled.</span>
                </div>
                <label className="execution-order-confirm">
                  <input type="checkbox" checked={orderConfirmed} onChange={event => setOrderConfirmed(event.target.checked)} disabled={busy !== null} />
                  <span>I reviewed the order terms and evidence. I authorize Atlas to submit this order to Binance Spot Testnet once.</span>
                </label>
                <div className="execution-preview-actions">
                  <button type="button" className="execution-secondary-button" onClick={invalidatePreview} disabled={busy !== null}>Discard preview</button>
                  <button type="button" className="execution-primary-button place" onClick={() => void placeTestnetOrder()} disabled={!orderConfirmed || busy !== null}>
                    {busy === "execute" ? <LoaderCircle className="spin" size={16} /> : <LockKeyhole size={16} />}
                    Place Testnet order
                  </button>
                </div>
              </>
            )}
          </div>
        ) : null}
      </section>

      {lastResult ? (
        <section className="execution-result-strip">
          <div className="execution-result-icon"><CheckCircle2 size={17} /></div>
          <div>
            <strong>Latest Atlas order result · {orderStateLabel(lastResult.order.state)}</strong>
            <span>Order {lastResult.order.order_id} · client ID {lastResult.order.client_order_id}</span>
          </div>
          <span className="execution-result-env">TESTNET</span>
        </section>
      ) : null}

      <section className="execution-panel">
        <div className="execution-panel-heading">
          <div>
            <div className="execution-section-kicker">03 · ORDER MONITOR</div>
            <h2>Atlas order history</h2>
            <p>Reconcile uncertain outcomes before considering another order. Atlas never blindly resubmits a timed-out order.</p>
          </div>
          <button className="execution-secondary-button" type="button" onClick={() => void refresh()} disabled={busy !== null}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
        {orders.length === 0 ? (
          <div className="execution-orders-empty">
            <Clock3 size={22} />
            <strong>No Atlas execution orders yet</strong>
            <span>Approved Testnet orders and blocked proposals will appear here.</span>
          </div>
        ) : (
          <div className="execution-orders-table-wrap">
            <table className="execution-orders-table">
              <thead><tr><th>Instrument</th><th>Side</th><th>Quantity</th><th>State</th><th>Created</th><th>Actions</th></tr></thead>
              <tbody>
                {orders.map(order => {
                  const reconcilable = ["unknown", "submitted", "partially_filled"].includes(order.state);
                  const cancellable = ["submitted", "partially_filled"].includes(order.state);
                  return (
                    <tr key={order.order_id}>
                      <td><strong>{order.request.instrument_id}</strong><small>{order.request.order_type} · {order.request.time_in_force}</small></td>
                      <td><span className={`execution-side-badge ${order.request.side}`}>{order.request.side}</span></td>
                      <td>{formatAmount(order.request.quantity, 8)}</td>
                      <td><span className={`execution-order-state ${order.state}`}>{orderStateLabel(order.state)}</span></td>
                      <td>{formatTimestamp(order.created_at)}</td>
                      <td>
                        <div className="execution-row-actions">
                          {reconcilable ? <button type="button" onClick={() => void manageOrder(order.order_id, "reconcile")} disabled={busy !== null}>{busy === `reconcile:${order.order_id}` ? "…" : "Reconcile"}</button> : null}
                          {cancellable ? <button type="button" onClick={() => void manageOrder(order.order_id, "cancel")} disabled={busy !== null}>{busy === `cancel:${order.order_id}` ? "…" : "Cancel"}</button> : null}
                          {!reconcilable && !cancellable ? <span>—</span> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <footer className="execution-disclaimer">
        <ShieldCheck size={15} />
        <span>Atlas controls order intent, checks and audit records. Binance Testnet remains the venue that receives and matches orders. This workspace does not move or custody funds and does not enable withdrawals or transfers.</span>
        <a href="https://testnet.binance.vision/" target="_blank" rel="noreferrer" aria-label="Open Binance Spot Testnet"><ExternalLink size={14} /></a>
      </footer>
    </div>
  );
}
