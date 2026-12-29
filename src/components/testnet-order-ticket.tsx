"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpFromLine,
  CheckCircle2,
  CircleHelp,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  XCircle
} from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { atlasApiUrl } from "@/lib/atlas-api";

type Workspace = { id: string; name: string; role: string };
type Connection = {
  id: string;
  exchange: "binance_spot" | "bitget_uta";
  environment: "production" | "testnet" | "demo";
  label: string;
  status: "connected" | "revoked" | "permission_changed";
};

type ExecutionSession = {
  id: string;
  connection_id: string;
  exchange: string;
  environment: string;
  status: string;
  started_at: string;
  baseline_equity: string;
  quote_currency: string;
  readiness_blockers?: string[];
};

type OrderRecord = {
  order_id: string;
  intent_id: string;
  state: string;
  request: {
    instrument_id: string;
    side: "buy" | "sell";
    quantity: string;
    order_type: "market" | "limit";
    limit_price: string | null;
    time_in_force: string;
  };
  pretrade: {
    allowed?: boolean;
    rejection_code?: string | null;
    risk?: { rejection_codes?: string[]; explanation?: string };
    compliance?: { policy_checks_passed?: boolean; code?: string; explanation?: string };
    account_evidence?: {
      environment?: string;
      order_reference_price?: string;
      current_market_mark?: string;
      account_equity?: string;
      session_start_equity?: string;
      daily_loss_scope?: string;
      daily_activity_history?: string;
    };
  };
  created_at: string;
  venue_order_id: string | null;
  account_connection_id: string | null;
  approval_actor_id: string | null;
};

type PreviewResponse = {
  allowed: boolean;
  intent: {
    instrument_id: string;
    side: "buy" | "sell";
    quantity: string;
    order_type: "market" | "limit";
    limit_price: string | null;
    time_in_force: string;
  };
  pretrade: OrderRecord["pretrade"];
  risk_evidence: {
    environment: string;
    order_reference_price?: string;
    current_market_mark?: string;
    account_equity?: string;
    session_start_equity?: string;
    available_quote_balance?: string;
    available_base_quantity?: string;
    daily_loss_scope: string;
    daily_activity_history: string;
  };
  session_id: string;
  connection_id: string;
  execution_environment: string;
  human_confirmation_required: boolean;
  autonomous_execution_enabled: boolean;
};

type OrderResponse = {
  order: OrderRecord;
  duplicate_request?: boolean;
  execution_outcome?: string;
  message?: string;
  risk_evidence?: PreviewResponse["risk_evidence"];
};

type Notice = { kind: "success" | "error" | "info"; message: string };

function formatAmount(value: string | undefined, digits = 4): string {
  if (!value) return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(number);
}

function titleCase(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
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

export function TestnetOrderTicket({ instrumentId }: { instrumentId: string }) {
  const { data: session, isPending } = authClient.useSession();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [sessions, setSessions] = useState<ExecutionSession[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [connectionId, setConnectionId] = useState("");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [quantity, setQuantity] = useState("0.001");
  const [orderType, setOrderType] = useState<"market" | "limit">("market");
  const [limitPrice, setLimitPrice] = useState("");
  const [timeInForce, setTimeInForce] = useState<"GTC" | "IOC" | "FOK">("GTC");
  const [intentId, setIntentId] = useState("");
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [latestOrder, setLatestOrder] = useState<OrderResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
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
    return await response.json() as T;
  }, [getToken]);

  const reloadWorkspace = useCallback(async () => {
    const profile = await apiFetch<{ workspaces: Workspace[] }>("/api/v1/me");
    const firstWorkspace = profile.workspaces[0] ?? null;
    setWorkspace(firstWorkspace);
    if (!firstWorkspace) {
      setConnections([]);
      setSessions([]);
      setOrders([]);
      return;
    }
    const [nextConnections, nextSessions, nextOrders] = await Promise.all([
      apiFetch<Connection[]>(`/api/v1/workspaces/${firstWorkspace.id}/exchange-connections`),
      apiFetch<{ sessions: ExecutionSession[] }>(`/api/v1/workspaces/${firstWorkspace.id}/execution/sessions/active`),
      apiFetch<{ orders: OrderRecord[] }>(`/api/v1/workspaces/${firstWorkspace.id}/execution/orders?limit=20`)
    ]);
    setConnections(nextConnections);
    setSessions(nextSessions.sessions);
    setOrders(nextOrders.orders);
    const firstTestnet = nextConnections.find((item) =>
      item.exchange === "binance_spot" && item.environment === "testnet" && item.status === "connected"
    );
    const sessionConnectionId = nextSessions.sessions.find((item) =>
      item.exchange === "binance_spot" && item.environment === "testnet" && item.status === "active"
    )?.connection_id;
    setConnectionId((current) => {
      if (current && nextConnections.some((item) => item.id === current)) return current;
      return sessionConnectionId || firstTestnet?.id || "";
    });
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      if (isPending || !session?.user) {
        setLoading(false);
        return;
      }
      try {
        await reloadWorkspace();
      } catch (error) {
        if (active) setNotice({
          kind: "error",
          message: error instanceof Error ? error.message : "Could not load Testnet trading workspace."
        });
      } finally {
        if (active) setLoading(false);
      }
    }
    void bootstrap();
    return () => { active = false; };
  }, [isPending, reloadWorkspace, session?.user]);

  const testnetConnections = useMemo(
    () => connections.filter((item) =>
      item.exchange === "binance_spot" && item.environment === "testnet" && item.status === "connected"
    ),
    [connections]
  );
  const activeSession = sessions.find((item) =>
    item.connection_id === connectionId && item.status === "active"
  ) ?? null;
  const currentOrder = latestOrder?.order ?? null;
  const previewMatchesCurrentTicket = Boolean(
    preview
    && activeSession
    && preview.connection_id === connectionId
    && preview.session_id === activeSession.id
    && preview.intent.instrument_id === instrumentId
    && preview.intent.side === side
    && preview.intent.quantity === quantity
    && preview.intent.order_type === orderType
    && preview.intent.limit_price === (orderType === "limit" ? limitPrice : null)
    && preview.intent.time_in_force === (orderType === "limit" ? timeInForce : "GTC")
  );

  useEffect(() => {
    setPreview(null);
    setIntentId("");
  }, [instrumentId]);

  function clearPreview() {
    setPreview(null);
    setIntentId("");
  }

  async function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || !connectionId) return;
    setBusy("preview");
    setNotice(null);
    setPreview(null);
    setIntentId("");
    setLatestOrder(null);
    const nextIntentId = crypto.randomUUID();
    const body = {
      intent_id: nextIntentId,
      connection_id: connectionId,
      instrument_id: instrumentId,
      side,
      quantity,
      order_type: orderType,
      limit_price: orderType === "limit" ? limitPrice : null,
      time_in_force: orderType === "limit" ? timeInForce : "GTC",
      confirm: false
    };
    try {
      const result = await apiFetch<PreviewResponse>(
        `/api/v1/workspaces/${workspace.id}/execution/orders/preview`,
        { method: "POST", body: JSON.stringify(body) }
      );
      setIntentId(nextIntentId);
      setLatestOrder(null);
      setPreview(result);
      setNotice({
        kind: result.allowed ? "info" : "error",
        message: result.allowed
          ? "Pre-trade checks passed. Review the values below before confirming the Testnet order."
          : "Atlas blocked this proposal. No order has been submitted."
      });
    } catch (error) {
      setNotice({
        kind: "error",
        message: error instanceof Error ? error.message : "Could not build a trusted order preview."
      });
    } finally {
      setBusy(null);
    }
  }

  async function handleExecute() {
    if (
      !workspace
      || !preview
      || !intentId
      || !preview.allowed
      || !activeSession
      || !previewMatchesCurrentTicket
    ) {
      setNotice({
        kind: "error",
        message: "The order terms or execution session changed after preview. Run a fresh pre-trade check before submitting."
      });
      return;
    }
    setBusy("execute");
    setNotice(null);
    try {
      const result = await apiFetch<OrderResponse>(
        `/api/v1/workspaces/${workspace.id}/execution/orders/execute`,
        {
          method: "POST",
          body: JSON.stringify({
            intent_id: intentId,
            connection_id: connectionId,
            instrument_id: instrumentId,
            side,
            quantity,
            order_type: orderType,
            limit_price: orderType === "limit" ? limitPrice : null,
            time_in_force: orderType === "limit" ? timeInForce : "GTC",
            confirm: true
          })
        }
      );
      setLatestOrder(result);
      setNotice({
        kind: result.order.state === "blocked" || result.order.state === "rejected" ? "error" : "success",
        message: result.message || (
          result.duplicate_request
            ? "Atlas found the existing order for this intent and did not submit it again."
            : `Atlas order state: ${titleCase(result.order.state)}.`
        )
      });
      await reloadWorkspace();
    } catch (error) {
      setNotice({
        kind: "error",
        message: error instanceof Error ? error.message : "Testnet order execution failed."
      });
      await reloadWorkspace().catch(() => undefined);
    } finally {
      setBusy(null);
    }
  }

  async function handleOrderAction(orderId: string, action: "reconcile" | "cancel") {
    if (!workspace) return;
    setBusy(`${action}:${orderId}`);
    setNotice(null);
    try {
      const result = await apiFetch<OrderResponse>(
        `/api/v1/workspaces/${workspace.id}/execution/orders/${orderId}/${action}`,
        { method: "POST" }
      );
      setLatestOrder(result);
      setNotice({
        kind: result.order.state === "filled" ? "success" : "info",
        message: result.message || `Order is now ${titleCase(result.order.state)}.`
      });
      await reloadWorkspace();
    } catch (error) {
      setNotice({
        kind: "error",
        message: error instanceof Error ? error.message : `Could not ${action} the order.`
      });
      await reloadWorkspace().catch(() => undefined);
    } finally {
      setBusy(null);
    }
  }

  if (isPending || loading) {
    return <section className="testnet-ticket"><div className="testnet-ticket-loading"><LoaderCircle size={17} /> Loading execution workspace…</div></section>;
  }

  if (!session?.user) {
    return (
      <section className="testnet-ticket">
        <div className="testnet-ticket-heading">
          <div><span className="testnet-ticket-eyebrow">SUPERVISED EXECUTION</span><h2>Testnet order ticket</h2></div>
          <span className="testnet-ticket-chip">Virtual funds</span>
        </div>
        <p className="testnet-ticket-muted">Sign in to Atlas to open a supervised Binance Spot Testnet session and place virtual-funds orders.</p>
        <Link href="/auth/sign-in" className="testnet-ticket-link">Sign in to Atlas</Link>
      </section>
    );
  }

  if (testnetConnections.length === 0) {
    return (
      <section className="testnet-ticket">
        <div className="testnet-ticket-heading">
          <div><span className="testnet-ticket-eyebrow">SUPERVISED EXECUTION</span><h2>Testnet order ticket</h2></div>
          <span className="testnet-ticket-chip">Virtual funds only</span>
        </div>
        <p className="testnet-ticket-muted">Connect and verify a Binance Spot Testnet API key before opening an execution session.</p>
        <Link href="/accounts" className="testnet-ticket-link">Open exchange accounts</Link>
      </section>
    );
  }

  return (
    <section className="testnet-ticket" aria-labelledby="testnet-ticket-title">
      <div className="testnet-ticket-heading">
        <div>
          <span className="testnet-ticket-eyebrow">ATLAS · SUPERVISED EXECUTION</span>
          <h2 id="testnet-ticket-title">Binance Spot Testnet</h2>
          <p>Orders use virtual Testnet funds. Production and Bitget order submission are not enabled here.</p>
        </div>
        <span className="testnet-ticket-chip"><span /> Sandbox · no real funds</span>
      </div>

      <div className="testnet-ticket-session">
        <div>
          <strong>{activeSession ? "Execution session active" : "No active execution session"}</strong>
          <span>{activeSession
            ? `Started ${new Date(activeSession.started_at).toLocaleString()} · baseline ${formatAmount(activeSession.baseline_equity)} ${activeSession.quote_currency}`
            : "Start a dedicated Testnet session from the Accounts page."}</span>
        </div>
        {activeSession ? (
          <span className="testnet-ticket-session-status"><CheckCircle2 size={14} /> Human-approved session</span>
        ) : (
          <Link href="/accounts" className="testnet-ticket-link">Open Accounts</Link>
        )}
      </div>

      {notice ? (
        <div className={`testnet-ticket-notice ${notice.kind}`} role="status">
          {notice.kind === "success" ? <CheckCircle2 size={15} /> : notice.kind === "error" ? <AlertTriangle size={15} /> : <CircleHelp size={15} />}
          <span>{notice.message}</span>
        </div>
      ) : null}

      <form className="testnet-ticket-form" onSubmit={(event) => void handlePreview(event)}>
        <label>
          Exchange account
          <select
            value={connectionId}
            onChange={(event) => { setConnectionId(event.target.value); clearPreview(); }}
            disabled={busy !== null}
          >
            {testnetConnections.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <div className="testnet-ticket-form-grid">
          <label>
            Instrument
            <input value={instrumentId} readOnly />
          </label>
          <label>
            Side
            <select value={side} onChange={(event) => { setSide(event.target.value as "buy" | "sell"); clearPreview(); }} disabled={busy !== null}>
              <option value="buy">Buy</option>
              <option value="sell">Sell</option>
            </select>
          </label>
          <label>
            Order type
            <select value={orderType} onChange={(event) => { setOrderType(event.target.value as "market" | "limit"); clearPreview(); }} disabled={busy !== null}>
              <option value="market">Market</option>
              <option value="limit">Limit</option>
            </select>
          </label>
          <label>
            Quantity
            <input
              type="number"
              min="0.00000001"
              step="any"
              value={quantity}
              onChange={(event) => { setQuantity(event.target.value); clearPreview(); }}
              required
              disabled={busy !== null}
            />
          </label>
          {orderType === "limit" ? (
            <>
              <label>
                Limit price (USDT)
                <input
                  type="number"
                  min="0.00000001"
                  step="any"
                  value={limitPrice}
                  onChange={(event) => { setLimitPrice(event.target.value); clearPreview(); }}
                  required
                  disabled={busy !== null}
                />
              </label>
              <label>
                Time in force
                <select value={timeInForce} onChange={(event) => { setTimeInForce(event.target.value as "GTC" | "IOC" | "FOK"); clearPreview(); }} disabled={busy !== null}>
                  <option value="GTC">Good till cancelled</option>
                  <option value="IOC">Immediate or cancel</option>
                  <option value="FOK">Fill or kill</option>
                </select>
              </label>
            </>
          ) : null}
        </div>

        <div className="testnet-ticket-actions">
          <button className="testnet-ticket-primary" type="submit" disabled={busy !== null || !activeSession || !quantity || Number(quantity) <= 0 || (orderType === "limit" && (!limitPrice || Number(limitPrice) <= 0))}>
            {busy === "preview" ? <><LoaderCircle size={15} /> Checking risk…</> : <><ShieldCheck size={15} /> Preview order</>}
          </button>
          <button className="testnet-ticket-secondary" type="button" onClick={() => void reloadWorkspace()} disabled={busy !== null}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </form>

      {preview ? (
        <div className={`testnet-ticket-preview ${preview.allowed ? "allowed" : "blocked"}`}>
          <div className="testnet-ticket-preview-heading">
            <div>
              <span className="testnet-ticket-eyebrow">FRESH PRE-TRADE CHECK</span>
              <strong>{preview.allowed ? "Checks passed" : "Order blocked"}</strong>
            </div>
            <span className={`testnet-ticket-status ${preview.allowed ? "allowed" : "blocked"}`}>
              {preview.allowed ? <><CheckCircle2 size={14} /> Allowed</> : <><XCircle size={14} /> Blocked</>}
            </span>
          </div>
          <div className="testnet-ticket-metrics">
            <div><span>Account equity</span><strong>{formatAmount(preview.risk_evidence.account_equity)} USDT</strong></div>
            <div><span>Reference price</span><strong>{formatAmount(preview.risk_evidence.order_reference_price, 8)} USDT</strong></div>
            <div><span>Free USDT</span><strong>{formatAmount(preview.risk_evidence.available_quote_balance)} USDT</strong></div>
            <div><span>Free base</span><strong>{formatAmount(preview.risk_evidence.available_base_quantity, 8)}</strong></div>
          </div>
          <p className="testnet-ticket-risk-note">
            Risk basis: session opening equity, not a complete UTC-day loss calculation. Daily activity history is not yet established.
          </p>
          {preview.pretrade.risk?.rejection_codes?.length ? (
            <ul className="testnet-ticket-rejections">
              {preview.pretrade.risk.rejection_codes.map((code) => <li key={code}>{titleCase(code)}</li>)}
            </ul>
          ) : null}
          {preview.allowed && previewMatchesCurrentTicket && !latestOrder ? (
            <div className="testnet-ticket-confirmation">
              <p><strong>Confirm submission to Binance Spot Testnet?</strong> Atlas will refresh the account and market evidence, re-run all gates, record your approval and submit this order once. If the outcome is uncertain, Atlas will show it as unknown and require reconciliation; it will not retry blindly.</p>
              <button className="testnet-ticket-primary confirm" type="button" onClick={() => void handleExecute()} disabled={busy !== null || !activeSession}>
                {busy === "execute" ? <><LoaderCircle size={15} /> Submitting…</> : <><ArrowUpFromLine size={15} /> Place Testnet order</>}
              </button>
              <button className="testnet-ticket-secondary" type="button" onClick={clearPreview} disabled={busy !== null}>Edit ticket</button>
            </div>
          ) : null}
        </div>
      ) : null}

      {currentOrder ? (
        <div className="testnet-ticket-latest-order">
          <div className="testnet-ticket-preview-heading">
            <div><span className="testnet-ticket-eyebrow">LATEST ATLAS ORDER</span><strong>{titleCase(currentOrder.state)}</strong></div>
            <code>{currentOrder.order_id.slice(0, 8)}</code>
          </div>
          <p>{currentOrder.request.side.toUpperCase()} {currentOrder.request.quantity} {currentOrder.request.instrument_id} · {titleCase(currentOrder.request.order_type)} · {currentOrder.venue_order_id ? `Venue ${currentOrder.venue_order_id}` : "Venue acknowledgement pending"}</p>
          {latestOrder?.execution_outcome === "unknown_or_incompletely_reconciled" ? (
            <div className="testnet-ticket-notice error"><AlertTriangle size={14} /> Unknown outcome. Do not place another order; reconcile this one first.</div>
          ) : null}
          <div className="testnet-ticket-actions">
            <button className="testnet-ticket-secondary" type="button" onClick={() => void handleOrderAction(currentOrder.order_id, "reconcile")} disabled={busy !== null}>
              {busy === `reconcile:${currentOrder.order_id}` ? <LoaderCircle size={14} /> : <RefreshCw size={14} />} Reconcile
            </button>
            {["submitted", "partially_filled"].includes(currentOrder.state) ? (
              <button className="testnet-ticket-danger" type="button" onClick={() => void handleOrderAction(currentOrder.order_id, "cancel")} disabled={busy !== null}>
                {busy === `cancel:${currentOrder.order_id}` ? <LoaderCircle size={14} /> : <XCircle size={14} />} Cancel remainder
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="testnet-ticket-recent-orders">
        <div className="testnet-ticket-preview-heading"><strong>Recent Atlas orders</strong><span>{orders.length} records</span></div>
        {orders.length === 0 ? <p className="testnet-ticket-muted">No execution orders yet in this workspace.</p> : (
          <div className="testnet-ticket-order-list">
            {orders.slice(0, 6).map((order) => (
              <div key={order.order_id}>
                <span>{order.request.side.toUpperCase()} {order.request.instrument_id}</span>
                <strong>{titleCase(order.state)}</strong>
                <small>{new Date(order.created_at).toLocaleString()}</small>
                {["unknown", "submitted", "partially_filled"].includes(order.state) ? (
                  <div className="testnet-ticket-order-row-actions">
                    <button
                      className="testnet-ticket-secondary"
                      type="button"
                      onClick={() => void handleOrderAction(order.order_id, "reconcile")}
                      disabled={busy !== null}
                    >
                      Reconcile
                    </button>
                    {["submitted", "partially_filled"].includes(order.state) ? (
                      <button
                        className="testnet-ticket-danger"
                        type="button"
                        onClick={() => void handleOrderAction(order.order_id, "cancel")}
                        disabled={busy !== null}
                      >
                        Cancel
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="testnet-ticket-footer">
        <ShieldCheck size={14} />
        <span>Withdrawals, transfers, leverage, margin and derivatives are not available through this ticket. Agent/standing-mandate submission remains disabled.</span>
      </div>
    </section>
  );
}
