import { expect, test } from "@playwright/test";

test("execution workspace requires a dedicated session, preview and explicit order confirmation", async ({ page }) => {
  const workspaceId = "00000000-0000-4000-8000-000000000001";
  const connectionId = "00000000-0000-4000-8000-000000000002";
  const sessionId = "00000000-0000-4000-8000-000000000003";
  let activeSession: Record<string, unknown> | null = null;
  let activityRefreshed = false;
  let savedOrder: Record<string, unknown> | null = null;
  const requests: Array<{ path: string; method: string; body?: Record<string, unknown> }> = [];

  const connection = {
    id: connectionId,
    exchange: "binance_spot",
    environment: "testnet",
    label: "Atlas Testnet",
    status: "connected",
    permission_summary: {
      environment: "testnet",
      key_trade_permission_verified: true,
      test_order_validation: {
        validated: true,
        matching_engine_submission: false
      }
    }
  };

  const makeSession = () => ({
    id: sessionId,
    connection_id: connectionId,
    exchange: "binance_spot",
    environment: "testnet",
    quote_currency: "USDT",
    baseline_equity: "1000",
    peak_equity: "1000",
    started_at: "2026-12-29T12:00:00Z",
    status: "active",
    execution_ready: false,
    readiness_blockers: []
  });

  await page.route("**/api/auth/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/get-session")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          session: { id: "test-session", token: "test-token", userId: "test-user" },
          user: { id: "test-user", email: "owner@example.test", name: "Test Owner" }
        })
      });
      return;
    }
    if (url.pathname.endsWith("/token")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ token: "test-token" })
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    const body = route.request().postDataJSON?.() as Record<string, unknown> | undefined;
    requests.push({ path, method, body });

    if (path === "/api/v1/me") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ workspaces: [{ id: workspaceId, name: "Atlas", role: "owner" }] })
      });
      return;
    }
    if (path.endsWith("/exchange-connections") && method === "GET") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([connection]) });
      return;
    }
    if (path.endsWith("/execution/sessions/active")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ sessions: activeSession ? [activeSession] : [] })
      });
      return;
    }
    if (path.endsWith("/execution/readiness")) {
      const current = activeSession ? [{
        session: activeSession,
        connection_status: "connected",
        daily_baseline: { status: activityRefreshed ? "available" : "unavailable", reason_code: activityRefreshed ? undefined : "utc_daily_baseline_missing" },
        latest_account_snapshot: { status: "fresh", age_seconds: 3, open_order_count: 0 },
        activity_coverage: activityRefreshed ? { status: "complete", orders_today: 0, daily_loss: "0" } : { status: "not_established", orders_today: null, daily_loss: null },
        execution_ready: false,
        order_submission_enabled: false,
        autonomous_execution_enabled: false,
        supervised_testnet_ordering_available: true,
        readiness_blockers: [
          { code: "utc_daily_baseline_missing", message: "No verified UTC-day opening equity baseline exists for this account today." },
          { code: "account_wide_activity_coverage_not_established", message: "Complete account-wide order and fill history is not yet persisted and reconciled for this session." },
          { code: "autonomous_order_execution_not_enabled", message: "Only supervised per-order human confirmation is enabled." }
        ]
      }] : [];
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          checked_at: "2026-12-29T12:05:00Z",
          halted: false,
          execution_ready: false,
          order_submission_enabled: false,
          autonomous_execution_enabled: false,
          supervised_testnet_ordering_available: true,
          sessions: current,
          readiness_blockers: []
        })
      });
      return;
    }
    if (path.endsWith("/execution/status")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ halted: false }) });
      return;
    }
    if (path.endsWith("/execution/orders") && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ orders: savedOrder ? [savedOrder] : [] })
      });
      return;
    }
    if (path.endsWith("/execution/sessions") && method === "POST") {
      expect(body?.exclusive_atlas_control).toBe(true);
      activeSession = makeSession();
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ session: activeSession })
      });
      return;
    }
    if (path.endsWith(`/execution/sessions/${sessionId}/refresh-evidence`) && method === "POST") {
      activityRefreshed = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          snapshot_id: "activity-snapshot-001",
          snapshot_hash: "b".repeat(64),
          captured_at: "2026-12-29T12:05:30Z",
          activity_coverage: { status: "complete", orders_today: 0, daily_loss: "0" },
          execution_ready: false,
          order_submission_enabled: false
        })
      });
      return;
    }
    if (path.endsWith("/orders/preview") && method === "POST") {
      expect(body?.connection_id).toBe(connectionId);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          allowed: true,
          intent: {
            intent_id: body?.intent_id,
            instrument_id: body?.instrument_id,
            side: body?.side,
            quantity: body?.quantity,
            reference_price: "50000"
          },
          pretrade: {
            allowed: true,
            compliance: { code: "policy_checks_passed", explanation: "Policy checks passed." },
            risk: { rejection_codes: [], explanation: "Risk checks passed." }
          },
          risk_evidence: { environment: "testnet", session_loss_scope: "session_start_equity_only" },
          session_id: sessionId,
          connection_id: connectionId,
          execution_environment: "Binance Spot Testnet",
          human_confirmation_required: true,
          autonomous_execution_enabled: false
        })
      });
      return;
    }
    if (path.endsWith("/orders/execute") && method === "POST") {
      expect(body?.confirm).toBe(true);
      savedOrder = {
        order_id: "atlas-order-001",
        workspace_id: workspaceId,
        intent_id: body?.intent_id,
        client_order_id: "aq-test-order-001",
        fingerprint: "a".repeat(64),
        state: "submitted",
        request: {
          instrument_id: body?.instrument_id,
          side: body?.side,
          quantity: body?.quantity,
          order_type: body?.order_type,
          limit_price: null
        },
        pretrade: { allowed: true, risk: { rejection_codes: [] } },
        created_at: "2026-12-29T12:06:00Z",
        updated_at: "2026-12-29T12:06:00Z",
        account_connection_id: connectionId
      };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ order: savedOrder, duplicate_request: false })
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) });
  });

  await page.goto("/execution");

  await expect(page.getByRole("heading", { name: "Execute through Atlas." })).toBeVisible();
  await expect(page.getByText("Sandbox only. No Production orders.")).toBeVisible();
  await expect(page.getByText("Bitget remains connected, not executable")).toBeVisible();

  await page.getByRole("checkbox", {
    name: /I confirm this is a dedicated Binance Spot Testnet account/
  }).check();
  await page.getByRole("button", { name: "Open session" }).click();
  await expect(page.getByText("SESSION ACTIVE")).toBeVisible();
  await page.getByRole("button", { name: "Refresh BTC/USDT evidence" }).click();
  await expect(page.getByText(/BTC\/USDT orders, fills and balances reconciled/)).toBeVisible();

  await page.getByLabel("Quantity (base)").fill("0.002");
  await page.getByRole("button", { name: "Preview order" }).click();
  await expect(page.getByText("Pre-trade checks passed")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm and submit" })).toBeDisabled();

  await page.getByRole("checkbox", {
    name: /I explicitly approve this order for submission to Binance Spot Testnet/
  }).check();
  await expect(page.getByRole("button", { name: "Confirm and submit" })).toBeEnabled();
  await page.getByRole("button", { name: "Confirm and submit" }).click();

  await expect(page.getByText("submitted", { exact: false }).last()).toBeVisible();
  expect(requests.filter((item) => item.path.endsWith("/orders/execute"))).toHaveLength(1);
  expect(requests.find((item) => item.path.endsWith("/orders/execute"))?.body?.confirm).toBe(true);
});
