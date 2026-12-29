"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  KeyRound,
  Link2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  WalletCards
} from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { atlasApiUrl } from "@/lib/atlas-api";

type Exchange = "binance_spot" | "bitget_uta";
type Environment = "production" | "testnet" | "demo";

type Workspace = { id: string; name: string; role: string };

type Connection = {
  id: string;
  exchange: Exchange;
  environment: Environment;
  label: string;
  api_key_hint: string;
  status: "connected" | "revoked" | "permission_changed";
  permission_summary: {
    reading?: boolean;
    ip_restricted?: boolean | null;
    ip_whitelist_configured?: boolean;
    withdrawals?: boolean;
    transfers?: boolean;
    trading?: boolean;
    spot_trading?: boolean;
    signature_type?: "hmac" | "ed25519";
    environment?: Environment;
    spot_trading_verified?: boolean;
    account_spot_trading_enabled?: boolean;
    key_trade_permission_verified?: boolean;
    verification_method?: string;
    trade_permission_verification_method?: string;
    test_order_validation?: {
      validated: boolean;
      matching_engine_submission: boolean;
      symbol: string;
      quote_order_qty: string;
    };
    test_order_validated_at?: string;
    trade_permission?: boolean;
    permissions?: string[];
    same_account?: boolean;
    account_key?: {
      account_read?: boolean;
      permType?: string;
      permissions?: string[];
      ip_whitelist_configured?: boolean;
      withdraw_permission?: boolean;
    };
    trade_key?: {
      spot_trading?: boolean;
      permType?: string;
      permissions?: string[];
      ip_whitelist_configured?: boolean;
      withdraw_permission?: boolean;
      transfer_permission?: boolean;
      management_write_scope?: boolean;
    };
  };
  last_synced_at: string | null;
  created_at: string;
};

type Asset = {
  asset: string;
  available: string;
  locked: string;
  total?: string;
  equity?: string;
  usd_value?: string;
  balance?: string;
  debt?: string;
};

type AccountSnapshot = {
  exchange: Exchange;
  environment: Environment;
  account_scope: string;
  account_mode: string | null;
  account_level?: string | null;
  equity_usd: string | null;
  equity_usdt?: string | null;
  unrealised_pnl_usd?: string | null;
  assets: Asset[];
  open_orders: Array<{
    symbol: string;
    order_id: string;
    side: string;
    type: string;
    price: string;
    quantity: string;
    filled_quantity: string;
    status: string;
    created_at: number | string | null;
  }>;
  activity_read_available: boolean;
  activity_note: string | null;
  last_synced_at: string;
};

type ActivityCoverage = {
  status: "complete" | "incomplete" | "not_established";
  complete: boolean;
  window_start?: string;
  window_end?: string;
  orders_complete?: boolean;
  fills_complete?: boolean;
  order_requests?: number;
  fill_requests?: number;
  unresolved_order_windows?: number[][];
  unresolved_fill_windows?: number[][];
  reason?: string;
};

type Activity = {
  exchange: Exchange;
  environment: Environment;
  symbol: string;
  orders: Array<{
    symbol: string;
    order_id: string;
    side: string;
    type: string;
    price: string;
    quantity: string;
    filled_quantity: string;
    status: string;
    created_at: number | string | null;
  }>;
  fills: Array<{
    symbol: string;
    trade_id: string;
    order_id: string;
    side: string;
    price: string;
    quantity: string;
    quote_quantity: string;
    fee: string | null;
    fee_asset: string | null;
    created_at: number | string | null;
  }>;
  coverage?: ActivityCoverage;
  fetched_at: string;
};

type UserProfile = {
  workspaces: Workspace[];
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
  status: "active" | "closed";
  execution_ready: boolean;
  readiness_blockers: string[];
};

type Notice = { kind: "success" | "error" | "info"; message: string };

const DEFAULT_SYMBOL = "BTCUSDT";

function formatQuantity(value: string | undefined): string {
  if (!value) return "0";
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 }).format(number);
}

function formatDate(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const date = typeof value === "number"
    ? new Date(value < 10_000_000_000 ? value * 1000 : value)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function providerLabel(exchange: Exchange, environment: Environment = "production"): string {
  if (exchange === "bitget_uta") return environment === "demo" ? "Bitget UTA Demo" : "Bitget UTA";
  return environment === "testnet" ? "Binance Spot Testnet" : "Binance Spot";
}

function apiErrorMessage(body: unknown, fallback: string): string {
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

export function ExchangeAccounts() {
  const { data: session, isPending } = authClient.useSession();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [executionSessions, setExecutionSessions] = useState<ExecutionSession[]>([]);
  const [sessionAcknowledgements, setSessionAcknowledgements] = useState<Record<string, boolean>>({});
  const [snapshots, setSnapshots] = useState<Record<string, AccountSnapshot>>({});
  const [activities, setActivities] = useState<Record<string, Activity>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [exchange, setExchange] = useState<Exchange>("binance_spot");
  const [binanceEnvironment, setBinanceEnvironment] = useState<Environment>("testnet");
  const [bitgetEnvironment, setBitgetEnvironment] = useState<Environment>("demo");
  const [binanceKeyType, setBinanceKeyType] = useState<"hmac" | "ed25519">("hmac");
  const [label, setLabel] = useState("Binance Spot Testnet");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [apiPassphrase, setApiPassphrase] = useState("");
  const [tradeApiKey, setTradeApiKey] = useState("");
  const [tradeApiSecret, setTradeApiSecret] = useState("");
  const [tradeApiPassphrase, setTradeApiPassphrase] = useState("");
  const [activitySymbols, setActivitySymbols] = useState<Record<string, string>>({});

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
      throw new Error(apiErrorMessage(body, `Atlas request failed (${response.status}).`));
    }
    if (response.status === 204) return undefined as T;
    return await response.json() as T;
  }, [getToken]);

  const loadConnections = useCallback(async (workspaceId: string) => {
    const rows = await apiFetch<Connection[]>(
      `/api/v1/workspaces/${workspaceId}/exchange-connections`
    );
    setConnections(rows);
  }, [apiFetch]);

  const loadExecutionSessions = useCallback(async (workspaceId: string) => {
    const result = await apiFetch<{ sessions: ExecutionSession[] }>(
      `/api/v1/workspaces/${workspaceId}/execution/sessions/active`
    );
    setExecutionSessions(result.sessions);
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      if (isPending || !session?.user) return;
      setLoading(true);
      try {
        const profile = await apiFetch<UserProfile>("/api/v1/me");
        if (!active) return;
        const firstWorkspace = profile.workspaces[0] ?? null;
        setWorkspace(firstWorkspace);
        if (firstWorkspace) {
          const [rows, sessionResult] = await Promise.all([
            apiFetch<Connection[]>(
              `/api/v1/workspaces/${firstWorkspace.id}/exchange-connections`
            ),
            apiFetch<{ sessions: ExecutionSession[] }>(
              `/api/v1/workspaces/${firstWorkspace.id}/execution/sessions/active`
            )
          ]);
          if (active) {
            setConnections(rows);
            setExecutionSessions(sessionResult.sessions);
          }
        } else if (active) {
          setNotice({ kind: "error", message: "No Atlas workspace is available for this account." });
        }
      } catch (error) {
        if (active) setNotice({
          kind: "error",
          message: error instanceof Error ? error.message : "Could not load exchange connections."
        });
      } finally {
        if (active) setLoading(false);
      }
    }
    void bootstrap();
    return () => { active = false; };
  }, [apiFetch, isPending, session?.user]);


  async function startTestnetSession(connection: Connection) {
    if (!workspace || connection.exchange !== "binance_spot" || connection.environment !== "testnet") return;
    if (!connection.permission_summary.key_trade_permission_verified) {
      setNotice({ kind: "error", message: "Verify this Binance Testnet API key before starting an execution session." });
      return;
    }
    if (sessionAcknowledgements[connection.id] !== true) return;
    setBusy(`session-start:${connection.id}`);
    setNotice(null);
    try {
      const result = await apiFetch<{
        session: ExecutionSession;
        execution_ready: boolean;
        readiness_blockers: string[];
      }>(`/api/v1/workspaces/${workspace.id}/execution/sessions`, {
        method: "POST",
        body: JSON.stringify({
          connection_id: connection.id,
          exclusive_atlas_control: true
        })
      });
      setExecutionSessions((items) => [
        ...items.filter((item) => item.status !== "active"),
        result.session
      ]);
      setNotice({
        kind: "success",
        message: "Binance Spot Testnet session opened. Atlas is limited to supervised human-approved orders; agent and standing-mandate execution remain disabled."
      });
      await refreshAccount(connection.id, false);
    } catch (error) {
      setNotice({
        kind: "error",
        message: error instanceof Error ? error.message : "Could not open the Testnet execution session."
      });
      await loadExecutionSessions(workspace.id).catch(() => undefined);
    } finally {
      setBusy(null);
    }
  }

  async function closeTestnetSession(activeSession: ExecutionSession) {
    if (!workspace) return;
    setBusy(`session-close:${activeSession.id}`);
    setNotice(null);
    try {
      await apiFetch<{ session: ExecutionSession }>(
        `/api/v1/workspaces/${workspace.id}/execution/sessions/${activeSession.id}/close`,
        {
          method: "POST",
          body: JSON.stringify({ reason: "Session closed by the workspace operator in Atlas Accounts." })
        }
      );
      setExecutionSessions((items) => items.map((item) =>
        item.id === activeSession.id ? { ...item, status: "closed" } : item
      ));
      setNotice({ kind: "success", message: "Testnet execution session closed." });
    } catch (error) {
      setNotice({
        kind: "error",
        message: error instanceof Error ? error.message : "Could not close the Testnet session."
      });
      await loadExecutionSessions(workspace.id).catch(() => undefined);
    } finally {
      setBusy(null);
    }
  }

  async function handleConnect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    setBusy("connect");
    setNotice(null);
    try {
      const body: Record<string, string> = {
        exchange,
        label: label.trim(),
        api_key: apiKey,
        api_secret: apiSecret
      };
      if (exchange === "binance_spot") {
        body.environment = binanceEnvironment;
        body.binance_key_type = binanceKeyType;
      } else {
        body.environment = bitgetEnvironment;
        body.api_passphrase = apiPassphrase;
        body.trade_api_key = tradeApiKey;
        body.trade_api_secret = tradeApiSecret;
        body.trade_api_passphrase = tradeApiPassphrase;
      }
      const created = await apiFetch<Connection>(
        `/api/v1/workspaces/${workspace.id}/exchange-connections`,
        { method: "POST", body: JSON.stringify(body) }
      );
      setApiKey("");
      setApiSecret("");
      setApiPassphrase("");
      setTradeApiKey("");
      setTradeApiSecret("");
      setTradeApiPassphrase("");
      setLabel(providerLabel(created.exchange, created.environment));
      setShowForm(false);
      setNotice({
        kind: "success",
        message: `${providerLabel(created.exchange, created.environment)} connected. Credentials are stored encrypted; only the key suffix is shown here.`
      });
      await loadConnections(workspace.id);
      await refreshAccount(created.id, false);
    } catch (error) {
      setNotice({
        kind: "error",
        message: error instanceof Error ? error.message : "Could not connect this exchange account."
      });
    } finally {
      setBusy(null);
    }
  }

  async function refreshAccount(connectionId: string, showNotice = true) {
    if (!workspace) return;
    setBusy(`account:${connectionId}`);
    if (showNotice) setNotice(null);
    try {
      const result = await apiFetch<{ connection: Connection; account: AccountSnapshot }>(
        `/api/v1/workspaces/${workspace.id}/exchange-connections/${connectionId}/account`,
        { method: "POST" }
      );
      setConnections((items) => items.map((item) => item.id === connectionId ? result.connection : item));
      setSnapshots((items) => ({ ...items, [connectionId]: result.account }));
      if (showNotice) setNotice({ kind: "success", message: `${providerLabel(result.connection.exchange, result.connection.environment)} account refreshed.` });
    } catch (error) {
      setSnapshots((items) => {
        const next = { ...items };
        delete next[connectionId];
        return next;
      });
      await loadConnections(workspace.id).catch(() => undefined);
      if (showNotice) setNotice({ kind: "error", message: error instanceof Error ? error.message : "Account refresh failed." });
    } finally {
      setBusy(null);
    }
  }


  async function verifyTestnetTradingPermission(connection: Connection) {
    if (!workspace || connection.exchange !== "binance_spot" || connection.environment !== "testnet") return;
    setBusy(`trade-check:${connection.id}`);
    setNotice(null);
    try {
      const result = await apiFetch<{
        connection: Connection;
        validation: {
          validated: boolean;
          matching_engine_submission: boolean;
          symbol: string;
          quote_order_qty: string;
          validated_at: string;
          note: string;
        };
      }>(
        `/api/v1/workspaces/${workspace.id}/exchange-connections/${connection.id}/verify-trading`,
        { method: "POST" }
      );
      if (!result.validation.validated || result.validation.matching_engine_submission) {
        setNotice({
          kind: "error",
          message: result.validation.matching_engine_submission
            ? "The Testnet validation response was unexpected. Key permission remains unverified."
            : "Binance did not confirm the Testnet order request. Key permission remains unverified."
        });
        return;
      }
      setConnections((items) => items.map((item) => item.id === connection.id ? result.connection : item));
      setNotice({
        kind: "success",
        message: "Binance accepted the non-executing Testnet order validation. No order was sent to the matching engine."
      });
    } catch (error) {
      setNotice({
        kind: "error",
        message: error instanceof Error ? error.message : "Could not verify the Binance Testnet API key."
      });
    } finally {
      setBusy(null);
    }
  }

  async function loadActivity(connection: Connection) {
    if (!workspace) return;
    const symbol = (activitySymbols[connection.id] || DEFAULT_SYMBOL).trim().toUpperCase();
    setBusy(`activity:${connection.id}`);
    setNotice(null);
    try {
      const result = await apiFetch<Activity>(
        `/api/v1/workspaces/${workspace.id}/exchange-connections/${connection.id}/activity?symbol=${encodeURIComponent(symbol)}&limit=50`
      );
      setActivities((items) => ({ ...items, [connection.id]: result }));
      setNotice({ kind: "success", message: `Loaded ${symbol} order and fill history.` });
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Could not load exchange activity." });
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(connection: Connection) {
    if (!workspace) return;
    const confirmed = window.confirm(`Disconnect ${providerLabel(connection.exchange, connection.environment)} from this Atlas workspace? Its encrypted API credentials will be deleted.`);
    if (!confirmed) return;
    setBusy(`disconnect:${connection.id}`);
    setNotice(null);
    try {
      await apiFetch<void>(
        `/api/v1/workspaces/${workspace.id}/exchange-connections/${connection.id}`,
        { method: "DELETE" }
      );
      setConnections((items) => items.filter((item) => item.id !== connection.id));
      setSnapshots((items) => {
        const next = { ...items };
        delete next[connection.id];
        return next;
      });
      setActivities((items) => {
        const next = { ...items };
        delete next[connection.id];
        return next;
      });
      setNotice({ kind: "success", message: `${providerLabel(connection.exchange, connection.environment)} disconnected; the stored encrypted credentials were deleted.` });
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Could not disconnect this account." });
    } finally {
      setBusy(null);
    }
  }

  if (isPending || loading) {
    return (
      <div className="exchange-page">
        <div className="exchange-page-header">
          <p className="exchange-eyebrow">ATLAS / PRIVATE ACCOUNTS</p>
          <h1>Exchange accounts</h1>
          <p>Loading your workspace and connection status…</p>
        </div>
      </div>
    );
  }

  if (!session?.user) {
    return (
      <div className="exchange-page">
        <div className="exchange-page-header">
          <p className="exchange-eyebrow">ATLAS / PRIVATE ACCOUNTS</p>
          <h1>Exchange accounts</h1>
          <p>Sign in to manage workspace exchange connections.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="exchange-page">
      <section className="exchange-page-header">
        <div>
          <p className="exchange-eyebrow">ATLAS / PRIVATE ACCOUNTS</p>
          <h1>Exchange accounts</h1>
          <p>Connect exchange accounts for private balances and account activity. Public market feeds remain separate.</p>
        </div>
        <button className="exchange-primary-button" type="button" onClick={() => setShowForm((value) => !value)}>
          <Link2 size={16} aria-hidden="true" />
          {showForm ? "Close connection form" : "Connect exchange"}
        </button>
      </section>

      {notice ? (
        <div className={`exchange-notice ${notice.kind}`} role="status">
          {notice.kind === "success" ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}
          <span>{notice.message}</span>
        </div>
      ) : null}

      <section className="exchange-safety-panel">
        <div className="exchange-safety-icon"><ShieldCheck size={20} aria-hidden="true" /></div>
        <div>
          <strong>Private exchange account access</strong>
          <p>Atlas encrypts credentials and verifies account access before saving. Binance Testnet key-write permission is checked separately with a non-executing order validation; Production order submission remains behind separate execution gates. Transfers and withdrawals are not exposed.</p>
        </div>
      </section>

      {showForm ? (
        <section className="exchange-form-panel">
          <div className="exchange-section-heading">
            <div>
              <h2>Connect an exchange</h2>
              <p>Use a dedicated API key created for Atlas. Never paste keys into chat or commit them to source control.</p>
            </div>
            <KeyRound size={19} aria-hidden="true" />
          </div>
          <form className="exchange-form" onSubmit={(event) => void handleConnect(event)}>
            <div className="exchange-form-row">
              <label>
                Exchange
                <select value={exchange} onChange={(event) => {
                  const next = event.target.value as Exchange;
                  setExchange(next);
                  setLabel(providerLabel(next, next === "binance_spot" ? binanceEnvironment : bitgetEnvironment));
                  setNotice(null);
                }}>
                  <option value="binance_spot">Binance Spot</option>
                  <option value="bitget_uta">Bitget UTA</option>
                </select>
              </label>
              <label>
                Connection label
                <input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={80} required />
              </label>
            </div>
            {exchange === "binance_spot" ? (
              <label>
                Binance environment
                <select
                  value={binanceEnvironment}
                  onChange={(event) => {
                    const next = event.target.value as Environment;
                    setBinanceEnvironment(next);
                    setBinanceKeyType(next === "testnet" ? "hmac" : "ed25519");
                    setLabel(providerLabel("binance_spot", next));
                    setNotice(null);
                  }}
                >
                  <option value="testnet">Spot Testnet · virtual funds</option>
                  <option value="production">Production · real funds</option>
                </select>
              </label>
            ) : null}
            {exchange === "bitget_uta" ? (
              <label>
                Bitget environment
                <select
                  value={bitgetEnvironment}
                  onChange={(event) => {
                    const next = event.target.value as Environment;
                    setBitgetEnvironment(next);
                    setLabel(providerLabel("bitget_uta", next));
                    setNotice(null);
                  }}
                >
                  <option value="demo">UTA Demo · virtual funds</option>
                  <option value="production">Production · real funds</option>
                </select>
              </label>
            ) : null}
            {exchange === "binance_spot" ? (
              <label>
                Binance API key type
                <select value={binanceKeyType} onChange={(event) => setBinanceKeyType(event.target.value as "hmac" | "ed25519")}>
                  <option value="ed25519">Self-generated Ed25519</option>
                  <option value="hmac">{binanceEnvironment === "testnet" ? "System-generated HMAC (Testnet key)" : "System-generated HMAC (requires trusted IP)"}</option>
                </select>
              </label>
            ) : null}
            <label>
              API key
              <input type="password" autoComplete="off" spellCheck={false} value={apiKey} onChange={(event) => setApiKey(event.target.value)} required minLength={8} maxLength={256} />
            </label>
            <label>
              {exchange === "binance_spot" && binanceKeyType === "ed25519" ? "Ed25519 private key (PEM)" : "API secret"}
              <textarea
                rows={exchange === "binance_spot" && binanceKeyType === "ed25519" ? 4 : 1}
                autoComplete="new-password"
                spellCheck={false}
                value={apiSecret}
                onChange={(event) => setApiSecret(event.target.value)}
                required
                minLength={8}
                maxLength={256}
              />
            </label>
            {exchange === "bitget_uta" ? (
              <label>
                API passphrase
                <input type="password" autoComplete="new-password" value={apiPassphrase} onChange={(event) => setApiPassphrase(event.target.value)} required maxLength={256} />
              </label>
            ) : null}
            <div className="exchange-provider-guidance">
              {exchange === "binance_spot" ? (
                binanceEnvironment === "testnet" ? (
                  <>
                    <strong>Binance Spot Testnet · no real funds</strong>
                    <ul>
                      <li>Create a separate Testnet API key at <a href="https://testnet.binance.vision/" target="_blank" rel="noreferrer">testnet.binance.vision</a>. A Production Binance key will not connect to this environment.</li>
                      <li>Atlas checks the signed Spot account endpoint and requires <code>canTrade: true</code>. Binance does not expose its production API-restrictions endpoint on Spot Testnet.</li>
                      <li>Testnet balances are virtual and cannot be transferred to or from Production. Testnet orders never use your real exchange balance.</li>
                      <li>Testnet data and orders may be reset periodically. Use this mode for connector and execution testing only.</li>
                    </ul>
                  </>
                ) : (
                  <>
                    <strong>Binance Production key requirements</strong>
                    <ul>
                      <li>Preferred: create a self-generated Ed25519 key in Binance API Management and paste its PEM private key here. Enable Reading and Spot &amp; Margin Trading.</li>
                      <li>Alternative: use a system-generated HMAC key with trusted-IP restriction. Atlas will reject unrestricted HMAC trading keys.</li>
                      <li>Keep withdrawals, internal transfers, universal transfers, margin borrowing, Futures, Options and Portfolio Margin permissions disabled. Atlas only submits Spot orders.</li>
                      <li>Do not reuse a key used by another bot. Atlas verifies the key restrictions before connecting.</li>
                    </ul>
                  </>
                )
              ) : (
                <>
                  <strong>{bitgetEnvironment === "demo" ? "Bitget UTA Demo · virtual funds only" : "Bitget UTA Production · real funds"}</strong>
                  <ul>
                    <li>{bitgetEnvironment === "demo" ? "Create both API keys while Bitget is switched to UTA Demo mode. Production API keys do not work in Demo mode." : "Use dedicated Production API keys. Production credentials are kept separate from UTA Demo credentials."}</li>
                    <li>Account key: set permission type to <strong>Read-only</strong> and select <strong>UTA management</strong> only. Atlas uses it for account settings and balances.</li>
                    <li>Trading key: set permission type to <strong>Read &amp; write</strong> and select <strong>UTA trade</strong> only. Atlas uses it for order placement, cancellation and order/fill reads.</li>
                    <li>Do not select withdrawals, futures-copy permissions or UTA management write. Both keys must be IP-whitelisted and belong to the same Bitget UID.</li>
                    <li>Bitget requires an IP whitelist. The hosted Vercel deployment needs a stable outbound IP before private Bitget requests will pass the exchange&apos;s IP check.</li>
                    {bitgetEnvironment === "demo" ? <li>Atlas automatically sends Bitget&apos;s required <code>paptrading: 1</code> header for Demo requests. The header does not convert Production keys into Demo keys.</li> : null}
                  </ul>
                </>
              )}
            </div>
            <div className="exchange-form-actions">
              <span>Credentials are sent only to the authenticated Atlas API over HTTPS and encrypted before database storage.</span>
              <button className="exchange-primary-button" type="submit" disabled={busy === "connect" || !workspace}>
                {busy === "connect" ? "Verifying permissions…" : "Verify and connect"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="exchange-connections-section">
        <div className="exchange-section-heading">
          <div>
            <h2>Connected accounts</h2>
            <p>{workspace?.name ?? "Atlas workspace"} · {connections.length} connection{connections.length === 1 ? "" : "s"}</p>
          </div>
          <button className="exchange-quiet-button" type="button" onClick={() => workspace && void loadConnections(workspace.id)} disabled={!workspace || busy !== null}>
            <RefreshCw size={15} aria-hidden="true" /> Refresh list
          </button>
        </div>

        {connections.length === 0 ? (
          <div className="exchange-empty-state">
            <WalletCards size={25} aria-hidden="true" />
            <strong>No exchange accounts connected</strong>
            <p>Connect a trading-enabled Binance Spot key, or link Bitget with separate account-read and Spot-trading keys.</p>
          </div>
        ) : (
          <div className="exchange-connection-list">
            {connections.map((connection) => {
              const account = snapshots[connection.id];
              const activity = activities[connection.id];
              const isRefreshing = busy === `account:${connection.id}`;
              const isVerifyingTestnet = busy === `trade-check:${connection.id}`;
              const isLoadingActivity = busy === `activity:${connection.id}`;
              const isDisconnecting = busy === `disconnect:${connection.id}`;
              const activeExecutionSession = executionSessions.find((item) =>
                item.connection_id === connection.id && item.status === "active"
              ) ?? null;
              const isStartingSession = busy === `session-start:${connection.id}`;
              const isClosingSession = activeExecutionSession
                ? busy === `session-close:${activeExecutionSession.id}`
                : false;
              return (
                <article className="exchange-connection-card" key={connection.id}>
                  <div className="exchange-connection-header">
                    <div className="exchange-provider-mark"><WalletCards size={18} aria-hidden="true" /></div>
                    <div className="exchange-connection-copy">
                      <div className="exchange-connection-title-row">
                        <h3>{connection.label}</h3>
                        <span className={connection.status === "connected" ? "exchange-status connected" : "exchange-status warning"}>
                          {connection.status === "connected" ? "Connected" : connection.status.replace("_", " ")}
                        </span>
                      </div>
                      <p>{providerLabel(connection.exchange, connection.environment)} · key ending in {connection.api_key_hint} · added {formatDate(connection.created_at)}</p>
                    </div>
                    <div className="exchange-connection-actions">
                      <button className="exchange-quiet-button" type="button" onClick={() => void refreshAccount(connection.id)} disabled={isRefreshing || connection.status !== "connected" || busy !== null}>
                        <RefreshCw size={14} className={isRefreshing ? "exchange-spinning" : ""} /> {isRefreshing ? "Refreshing" : "Refresh account"}
                      </button>
                      {connection.exchange === "binance_spot" &&
                      connection.environment === "testnet" &&
                      !connection.permission_summary.key_trade_permission_verified ? (
                        <button
                          className="exchange-quiet-button"
                          type="button"
                          onClick={() => void verifyTestnetTradingPermission(connection)}
                          disabled={busy !== null || connection.status !== "connected"}
                        >
                          <ShieldCheck size={14} className={isVerifyingTestnet ? "exchange-spinning" : ""} />
                          {isVerifyingTestnet ? "Checking key…" : "Verify Testnet key"}
                        </button>
                      ) : null}
                      <button className="exchange-danger-button" type="button" onClick={() => void disconnect(connection)} disabled={isDisconnecting || busy !== null}>
                        <Trash2 size={14} /> Disconnect
                      </button>
                    </div>
                  </div>

                  <div className="exchange-permission-chips">
                    <span><ShieldCheck size={13} /> Read access verified</span>
                    {connection.exchange === "bitget_uta" && connection.environment === "demo" ? (
                      <span>UTA Demo · virtual funds only</span>
                    ) : null}
                    {connection.exchange === "binance_spot" && connection.environment === "testnet" ? (
                      <>
                        <span>Account Spot trading {connection.permission_summary.account_spot_trading_enabled ? "enabled" : "not confirmed"}</span>
                        <span>API key order permission {connection.permission_summary.key_trade_permission_verified ? "verified" : "not yet verified"}</span>
                        <span>Sandbox · virtual funds only</span>
                      </>
                    ) : (
                      <span>Spot order access {connection.permission_summary.spot_trading_verified ? "verified" : "reported"}</span>
                    )}
                    {connection.environment === "testnet" ? null : (
                      <span>Withdrawals excluded from Atlas</span>
                    )}
                    {connection.exchange === "binance_spot" ? <span>{connection.permission_summary.signature_type === "ed25519" ? "Ed25519 key" : "HMAC key"}</span> : null}
                    {connection.exchange === "bitget_uta" ? (
                      <span>IP whitelist {connection.permission_summary.ip_whitelist_configured ? "configured" : "missing"}</span>
                    ) : connection.environment !== "testnet" ? (
                      <span>IP restriction {connection.permission_summary.ip_restricted ? "enabled" : "not enabled"}</span>
                    ) : (
                      <span>Testnet account capability checked</span>
                    )}
                    {connection.exchange === "bitget_uta" ? (
                      <>
                        <span>Account read {connection.permission_summary.account_key?.account_read ? "verified" : "unverified"}</span>
                        <span>Trade-only key {connection.permission_summary.trade_key?.spot_trading ? "verified" : "unverified"}</span>
                        <span>Same UID {connection.permission_summary.same_account ? "verified" : "unverified"}</span>
                      </>
                    ) : null}
                  </div>

                  {connection.exchange === "binance_spot" && connection.environment === "testnet" ? (
                    <div className="exchange-session-panel">
                      <div className="exchange-session-heading">
                        <div>
                          <span className="exchange-session-eyebrow">SUPERVISED EXECUTION</span>
                          <strong>{activeExecutionSession ? "Testnet session active" : "No active Testnet session"}</strong>
                          <p>Virtual funds only. One supervised session is required before placing a Testnet order.</p>
                        </div>
                        <span className={activeExecutionSession ? "exchange-session-status active" : "exchange-session-status idle"}>
                          {activeExecutionSession ? "ACTIVE" : "INACTIVE"}
                        </span>
                      </div>
                      {activeExecutionSession ? (
                        <>
                          <div className="exchange-session-meta">
                            <span>Started {formatDate(activeExecutionSession.started_at)}</span>
                            <span>Baseline {formatQuantity(activeExecutionSession.baseline_equity)} {activeExecutionSession.quote_currency}</span>
                          </div>
                          <p className="exchange-session-warning">
                            This session allows human-confirmed Testnet orders only. UTC-day activity history is not established; agent and standing-mandate execution remain disabled.
                          </p>
                          <button
                            className="exchange-session-close"
                            type="button"
                            onClick={() => void closeTestnetSession(activeExecutionSession)}
                            disabled={busy !== null}
                          >
                            {isClosingSession ? "Closing session…" : "Close Testnet session"}
                          </button>
                        </>
                      ) : (
                        <>
                          <label className="exchange-session-ack">
                            <input
                              type="checkbox"
                              checked={sessionAcknowledgements[connection.id] === true}
                              onChange={(event) => setSessionAcknowledgements((items) => ({
                                ...items,
                                [connection.id]: event.target.checked
                              }))}
                              disabled={busy !== null}
                            />
                            <span>I will use this dedicated Testnet account exclusively through Atlas for this session. I will not trade it manually or through another bot.</span>
                          </label>
                          {!connection.permission_summary.key_trade_permission_verified ? (
                            <p className="exchange-session-warning">Verify the Testnet API key&apos;s non-executing order permission before opening a session.</p>
                          ) : null}
                          <button
                            className="exchange-session-start"
                            type="button"
                            onClick={() => void startTestnetSession(connection)}
                            disabled={
                              busy !== null ||
                              !sessionAcknowledgements[connection.id] ||
                              !connection.permission_summary.key_trade_permission_verified
                            }
                          >
                            {isStartingSession ? "Capturing account baseline…" : "Start Testnet session"}
                          </button>
                        </>
                      )}
                    </div>
                  ) : null}

                  {account ? (
                    <div className="exchange-account-snapshot">
                      <div className="exchange-account-summary">
                        <div>
                          <span>Account scope</span>
                          <strong>{account.account_scope}</strong>
                        </div>
                        <div>
                          <span>Account mode</span>
                          <strong>{account.account_mode ?? "Spot"}</strong>
                        </div>
                        {account.equity_usd !== null ? (
                          <div>
                            <span>Account equity (USD)</span>
                            <strong>${formatQuantity(account.equity_usd)}</strong>
                          </div>
                        ) : null}
                        {account.equity_usdt ? (
                          <div>
                            <span>USDT equity</span>
                            <strong>{formatQuantity(account.equity_usdt)} USDT</strong>
                          </div>
                        ) : null}
                        {account.unrealised_pnl_usd ? (
                          <div>
                            <span>Unrealised P&L (USD)</span>
                            <strong>{formatQuantity(account.unrealised_pnl_usd)}</strong>
                          </div>
                        ) : null}
                      </div>
                      <div className="exchange-assets-wrap">
                        <div className="exchange-subheading">
                          <h4>Assets</h4>
                          <span>Last sync {formatDate(account.last_synced_at)}</span>
                        </div>
                        {account.assets.length === 0 ? (
                          <p className="exchange-muted-copy">No non-zero assets returned by the exchange.</p>
                        ) : (
                          <div className="exchange-table-scroll">
                            <table className="exchange-data-table">
                              <thead>
                                <tr>
                                  <th>Asset</th>
                                  <th>Available</th>
                                  <th>Locked</th>
                                  <th>Total / Equity</th>
                                </tr>
                              </thead>
                              <tbody>
                                {account.assets.map((asset) => (
                                  <tr key={asset.asset}>
                                    <td>{asset.asset}</td>
                                    <td>{formatQuantity(asset.available)}</td>
                                    <td>{formatQuantity(asset.locked)}</td>
                                    <td>{formatQuantity(asset.total ?? asset.equity ?? asset.balance)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                      <div className="exchange-subheading">
                        <h4>Open orders</h4>
                        <span>{account.open_orders.length} shown</span>
                      </div>
                      {account.open_orders.length === 0 ? (
                        <p className="exchange-muted-copy">No open Spot orders returned.</p>
                      ) : (
                        <div className="exchange-table-scroll">
                          <table className="exchange-data-table">
                            <thead><tr><th>Pair</th><th>Side</th><th>Type</th><th>Price</th><th>Filled / Qty</th><th>Status</th></tr></thead>
                            <tbody>
                              {account.open_orders.map((order) => (
                                <tr key={order.order_id}>
                                  <td>{order.symbol}</td>
                                  <td>{order.side}</td>
                                  <td>{order.type}</td>
                                  <td>{formatQuantity(order.price)}</td>
                                  <td>{formatQuantity(order.filled_quantity)} / {formatQuantity(order.quantity)}</td>
                                  <td>{order.status}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="exchange-connect-placeholder">
                      <span>{connection.status === "connected" ? "Refresh the account to load live balances and open orders." : "This connection is not active. Reconnect after fixing its permissions."}</span>
                    </div>
                  )}

                  <div className="exchange-activity-tools">
                    <div>
                      <strong>Recent activity</strong>
                      <p>Read-only order history and fills for one Spot symbol.</p>
                    </div>
                    <div className="exchange-activity-controls">
                      <input
                        aria-label={`Activity symbol for ${connection.label}`}
                        value={activitySymbols[connection.id] ?? DEFAULT_SYMBOL}
                        onChange={(event) => {
                          setActivitySymbols((items) => ({ ...items, [connection.id]: event.target.value.toUpperCase() }));
                          setActivities((items) => {
                            const next = { ...items };
                            delete next[connection.id];
                            return next;
                          });
                        }}
                        maxLength={20}
                        pattern="[A-Z0-9]{5,20}"
                      />
                      <button className="exchange-quiet-button" type="button" onClick={() => void loadActivity(connection)} disabled={isLoadingActivity || connection.status !== "connected"}>
                        {isLoadingActivity ? "Loading…" : "Load activity"}
                      </button>
                    </div>
                  </div>

                  {account?.activity_note && !account.activity_read_available ? (
                    <div className="exchange-inline-info"><CircleHelp size={15} /> {account.activity_note}</div>
                  ) : null}
                  {activity ? (
                    <div className="exchange-activity-results">
                      {activity.coverage ? (
                        <div className="exchange-inline-info" role="status">
                          {activity.coverage.complete
                            ? `Complete ${activity.symbol} order and fill coverage for the UTC-day window.`
                            : `History coverage is ${activity.coverage.status.replace("_", " ")} for ${activity.symbol}; do not treat missing activity as zero.`}
                          {activity.coverage.window_start && activity.coverage.window_end
                            ? ` Window: ${formatDate(activity.coverage.window_start)} – ${formatDate(activity.coverage.window_end)}.`
                            : null}
                          {activity.coverage.reason ? ` ${activity.coverage.reason}` : null}
                          {activity.coverage.orders_complete === false ? " Order history is incomplete." : null}
                          {activity.coverage.fills_complete === false ? " Fill history is incomplete." : null}
                        </div>
                      ) : null}
                      <div className="exchange-subheading"><h4>{activity.symbol} orders</h4><span>{activity.orders.length} results</span></div>
                      {activity.orders.length === 0 ? <p className="exchange-muted-copy">No orders returned for this pair.</p> : (
                        <div className="exchange-table-scroll">
                          <table className="exchange-data-table">
                            <thead><tr><th>Order</th><th>Side</th><th>Type</th><th>Quantity</th><th>Filled</th><th>Status</th><th>Created</th></tr></thead>
                            <tbody>{activity.orders.map((order) => <tr key={order.order_id}><td>{order.order_id}</td><td>{order.side}</td><td>{order.type}</td><td>{formatQuantity(order.quantity)}</td><td>{formatQuantity(order.filled_quantity)}</td><td>{order.status}</td><td>{formatDate(order.created_at)}</td></tr>)}</tbody>
                          </table>
                        </div>
                      )}
                      <div className="exchange-subheading"><h4>{activity.symbol} fills</h4><span>{activity.fills.length} results</span></div>
                      {activity.fills.length === 0 ? <p className="exchange-muted-copy">No fills returned for this pair in the requested window.</p> : (
                        <div className="exchange-table-scroll">
                          <table className="exchange-data-table">
                            <thead><tr><th>Trade</th><th>Side</th><th>Price</th><th>Quantity</th><th>Quote</th><th>Fee</th><th>Time</th></tr></thead>
                            <tbody>{activity.fills.map((fill) => <tr key={fill.trade_id}><td>{fill.trade_id}</td><td>{fill.side}</td><td>{formatQuantity(fill.price)}</td><td>{formatQuantity(fill.quantity)}</td><td>{formatQuantity(fill.quote_quantity)}</td><td>{fill.fee === null ? "—" : `${formatQuantity(fill.fee)} ${fill.fee_asset ?? ""}`}</td><td>{formatDate(fill.created_at)}</td></tr>)}</tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="exchange-footer-note">
        <strong>Data interpretation</strong>
        <p>Binance Spot reports free and locked balances; Atlas does not convert these into a total USD portfolio valuation. Testnet balances are virtual and separate from Production. Bitget UTA equity can include products outside Spot, so its account-wide equity is displayed separately from the asset rows. This screen is an account reader, not a trading interface.</p>
      </section>
    </div>
  );
}
