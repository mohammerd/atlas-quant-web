import { expect, test, type Page } from "@playwright/test";

type MockOptions = { allowed?: boolean };

async function mockExecutionWorkspace(page: Page, options: MockOptions = {}) {
  let sessionOpen = false;
  let orders: Array<Record<string, unknown>> = [];
  const submissions: Array<Record<string, unknown>> = [];

  await page.route("**/api/auth/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/get-session")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          session: { id: "session-test", userId: "user-test", expiresAt: "2027-01-01T00:00:00.000Z" },
          user: { id: "user-test", name: "Test Operator", email: "operator@example.test" }
        })
      });
      return;
    }
    if (url.pathname.endsWith("/token")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ token: "atlas-e2e-token" })
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();

    if (path === "/api/v1/me") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          workspaces: [{ id: "workspace-test", name: "Atlas Test Workspace", role: "owner" }]
        })
      });
      return;
    }

    if (path.endsWith("/exchange-connections") && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          id: "connection-testnet",
          exchange: "binance_spot",
          environment: "testnet",
          label: "Dedicated Binance Testnet",
          api_key_hint: "7f2a",
          status: "connected"
        }])
      });
      return;
    }

    if (path.endsWith("/execution/sessions/active") && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          sessions: sessionOpen ? [{
            id: "session-testnet",
            connection_id: "connection-testnet",
            exchange: "binance_spot",
            environment: "testnet",
            quote_currency: "USDT",
            baseline_equity: "1000",
            peak_equity: "1000",
            started_at: "2026-12-29T17:00:00.000Z",
            status: "active",
            execution_ready: false,
            supervised_testnet_order_api_available: true,
            human_confirmation_required: true
          }] : []
        })
      });
      return;
    }

    if (path.endsWith("/execution/readiness") && method === "GET") {
      const active = sessionOpen ? {
        session: {
          id: "session-testnet",
          connection_id: "connection-testnet",
          exchange: "binance_spot",
          environment: "testnet",
          quote_currency: "USDT",
          baseline_equity: "1000",
          peak_equity: "1000",
          started_at: "2026-12-29T17:00:00.000Z",
          status: "active",
          execution_ready: false
        },
        supervised_testnet_order_api_available: true,
        autonomous_execution_ready: false,
        daily_baseline: { status: "unavailable", reason_code: "utc_daily_baseline_missing" },
        activity_coverage: { status: "not_established", orders_today: null, daily_loss: null },
        readiness_blockers: [{ code: "utc_daily_baseline_missing", message: "Daily baseline missing." }]
      } : null;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          halted: false,
          execution_ready: false,
          autonomous_execution_ready: false,
          order_submission_enabled: false,
          supervised_testnet_order_api_available: sessionOpen,
          human_confirmation_required: true,
          sessions: active ? [active] : [],
          readiness_blockers: sessionOpen ? [] : [{ code: "active_execution_session_required", message: "Open a session." }]
        })
      });
      return;
    }

    if (path.endsWith("/execution/orders") && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ orders })
      });
      return;
    }

    if (path.endsWith("/execution/sessions") && method === "POST") {
      const body = route.request().postDataJSON() as { connection_id: string; exclusive_atlas_control: boolean };
      expect(body.connection_id).toBe("connection-testnet");
      expect(body.exclusive_atlas_control).toBe(true);
      sessionOpen = true;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ session: { id: "session-testnet", status: "active" } })
      });
      return;
    }

    if (path.endsWith("/execution/orders/preview") && method === "POST") {
      const body = route.request().postDataJSON() as { confirm?: boolean; intent_id?: string };
      expect(body.confirm).toBe(false);
      const allowed = options.allowed ?? true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          allowed,
          intent: { intent_id: body.intent_id, side: "buy", instrument_id: "BTC/USDT", quantity: "0.001", order_type: "market" },
          pretrade: {
            allowed,
            rejection_code: allowed ? null : "insufficient_available_cash",
            compliance: {
              policy_checks_passed: allowed,
              code: allowed ? "policy_checks_passed" : "asset_class_disabled",
              explanation: allowed ? "Policy checks passed." : "The order is blocked by policy."
            },
            risk: {
              outcome: allowed ? "approved" : "rejected",
              rejection_codes: allowed ? [] : ["insufficient_available_cash"],
              explanation: allowed ? "Risk checks passed." : "Insufficient USDT balance."
            }
          },
          risk_evidence: {
            environment: "testnet",
            session_id: "session-testnet",
            instrument_id: "BTC/USDT",
            order_reference_price: "64000",
            current_market_mark: "64000",
            market_data_at: "2026-12-29T17:01:00.000Z",
            account_equity: "1000",
            session_start_equity: "1000",
            available_quote_balance: "800",
            available_base_quantity: "0.01",
            gross_exposure: "200",
            daily_loss_scope: "session_start_equity_only",
            daily_activity_history: "not_established"
          },
          execution_environment: "Binance Spot Testnet",
          human_confirmation_required: true,
          autonomous_execution_enabled: false
        })
      });
      return;
    }

    if (path.endsWith("/execution/orders/execute") && method === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      submissions.push(body);
      expect(body.confirm).toBe(true);
      const order = {
        order_id: "atlas-order-001",
        client_order_id: "aq-test-client-order",
        state: "submitted",
        created_at: "2026-12-29T17:02:00.000Z",
        updated_at: "2026-12-29T17:02:00.000Z",
        approval_actor_id: "user-test",
        venue_order_id: "binance-test-order",
        request: {
          intent_id: body.intent_id,
          instrument_id: body.instrument_id,
          side: body.side,
          quantity: body.quantity,
          order_type: body.order_type,
          limit_price: body.limit_price ?? null,
          time_in_force: body.time_in_force
        },
        pretrade: { allowed: true, risk: { outcome: "approved", rejection_codes: [] } }
      };
      orders = [order];
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ order, duplicate_request: false })
      });
      return;
    }

    if (path.includes("/execution/orders/") && (path.endsWith("/reconcile") || path.endsWith("/cancel")) && method === "POST") {
      const order = orders[0] as Record<string, unknown> | undefined;
      const request = order?.request as Record<string, unknown> | undefined;
      const action = path.endsWith("/cancel") ? "cancelled" : "submitted";
      const updated = { ...order, state: action, request };
      orders = [updated];
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ order: updated, duplicate_request: false })
      });
      return;
    }

    if (path.includes("/execution/sessions/") && path.endsWith("/close") && method === "POST") {
      sessionOpen = false;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ session: { id: "session-testnet", status: "closed" } })
      });
      return;
    }

    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ detail: "Unhandled mock route" })
    });
  });

  return { submissions };
}

test("execution workspace requires a dedicated Testnet session and explicit order confirmation", async ({ page }) => {
  const { submissions } = await mockExecutionWorkspace(page);
  await page.goto("/trade");

  await expect(page.getByRole("heading", { name: "Execution workspace" })).toBeVisible();
  await expect(page.getByText("Binance Spot Testnet · virtual funds only")).toBeVisible();
  await expect(page.getByText("No active session", { exact: false })).toBeVisible();

  await page.getByLabel(/I confirm this Binance Spot Testnet account/).check();
  await page.getByRole("button", { name: "Open Testnet session" }).click();

  await expect(page.getByText("Atlas controls this Testnet session")).toBeVisible();
  await page.getByRole("button", { name: "Preview order" }).click();

  await expect(page.getByText("PRE-TRADE PASSED")).toBeVisible();
  await expect(page.getByText("Full UTC daily loss and complete account-wide daily order history are not established.", { exact: false })).toBeVisible();
  const placeButton = page.getByRole("button", { name: "Place Testnet order" });
  await expect(placeButton).toBeDisabled();

  await page.getByLabel(/I reviewed the order terms and evidence/).check();
  await expect(placeButton).toBeEnabled();
  await placeButton.click();

  await expect(page.getByText("Testnet order recorded by Atlas: submitted.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "submitted" })).toBeVisible();
  expect(submissions).toHaveLength(1);
  expect(submissions[0].confirm).toBe(true);
});

test("blocked order preview does not expose a place-order action", async ({ page }) => {
  await mockExecutionWorkspace(page, { allowed: false });
  await page.goto("/trade");

  await page.getByLabel(/I confirm this Binance Spot Testnet account/).check();
  await page.getByRole("button", { name: "Open Testnet session" }).click();
  await expect(page.getByText("Atlas controls this Testnet session")).toBeVisible();

  await page.getByRole("button", { name: "Preview order" }).click();
  await expect(page.getByText("ORDER BLOCKED")).toBeVisible();
  await expect(page.getByText("Insufficient USDT balance.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Place Testnet order" })).toHaveCount(0);
});

test("execution workspace remains usable on a narrow mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockExecutionWorkspace(page);
  await page.goto("/trade");

  await expect(page.getByRole("heading", { name: "Execution workspace" })).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
});
