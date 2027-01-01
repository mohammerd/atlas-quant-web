import { expect, test } from "@playwright/test";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const sessionId = "00000000-0000-4000-8000-000000000102";
const jobId = "00000000-0000-4000-8000-000000000103";
const e2eJwt = "eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJlMmUtdXNlciJ9.ZW5kLXRlc3Qtc2lnbmF0dXJl";

type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

function makeJob(status: JobStatus, task = "Inspect the BTC/USDT dataset and run a bounded baseline.") {
  return {
    id: jobId,
    session_id: sessionId,
    workspace_id: workspaceId,
    role: "research",
    status,
    task,
    attempts: status === "queued" ? 0 : 1,
    max_attempts: 1,
    cancel_requested_at: status === "cancelled" ? "2026-12-29T12:00:02Z" : null,
    created_at: "2026-12-29T12:00:00Z",
    started_at: status === "queued" ? null : "2026-12-29T12:00:01Z",
    completed_at: ["succeeded", "failed", "cancelled"].includes(status)
      ? "2026-12-29T12:00:04Z"
      : null,
    result: status === "succeeded"
      ? {
          summary: "The dataset is valid and the baseline completed. The result is research evidence, not a trading instruction.",
          tool_results: [
            {
              tool_name: "research.backtest.run",
              effect: "research_job",
              output: { run_id: "run-e2e-001" }
            }
          ],
          evidence: [
            {
              kind: "dataset_checksum",
              identifier: "btc-1d",
              source: "registered_workspace_dataset",
              observed_at: "2026-12-29T12:00:03Z",
              sha256: "a".repeat(64)
            }
          ]
        }
      : null,
    error_code: null
  };
}

async function mockAgentApi(
  page: import("@playwright/test").Page,
  handlers: {
    onCreateJob?: () => JobStatus;
    onListJobs?: () => ReturnType<typeof makeJob>[];
    onReadJob?: () => JobStatus;
    onCancelJob?: () => JobStatus;
    failCancelJob?: boolean;
    failFirstReadJob?: boolean;
  } = {}
) {
  const requests: Array<{ path: string; method: string; body?: Record<string, unknown> }> = [];
  let readJobRequests = 0;

  await page.route("**/api/auth/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/token")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ token: e2eJwt })
      });
      return;
    }
    if (url.pathname.endsWith("/get-session")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          session: { id: "e2e-session", token: e2eJwt, userId: "e2e-user" },
          user: { id: "e2e-user", email: "owner@example.test", name: "Atlas Owner" }
        })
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

    if (path === "/api/v1/me" && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "e2e-user",
          email: "owner@example.test",
          display_name: "Atlas Owner",
          workspaces: [{ id: workspaceId, name: "Atlas Main", role: "owner" }]
        })
      });
      return;
    }

    if (path.endsWith("/agent-jobs") && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ jobs: handlers.onListJobs?.() ?? [], limit: 30 })
      });
      return;
    }

    if (path.endsWith("/agent-sessions") && method === "POST") {
      expect(body?.role).toBeTruthy();
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id: sessionId,
          workspace_id: workspaceId,
          role: body?.role,
          title: body?.title,
          status: "active",
          created_at: "2026-12-29T12:00:00Z",
          updated_at: "2026-12-29T12:00:00Z"
        })
      });
      return;
    }

    if (path.endsWith("/agent-jobs") && method === "POST") {
      expect(body?.session_id).toBe(sessionId);
      expect(typeof body?.task).toBe("string");
      const status = handlers.onCreateJob?.() ?? "queued";
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify(makeJob(status, String(body?.task ?? "")))
      });
      return;
    }

    if (path.endsWith(`/agent-jobs/${jobId}/cancel`) && method === "POST") {
      if (handlers.failCancelJob) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Temporary cancellation failure." })
        });
        return;
      }
      const status = handlers.onCancelJob?.() ?? "cancelled";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeJob(status))
      });
      return;
    }

    if (path.endsWith(`/agent-jobs/${jobId}`) && method === "GET") {
      readJobRequests += 1;
      if (handlers.failFirstReadJob && readJobRequests === 1) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Temporary status service failure." })
        });
        return;
      }
      const status = handlers.onReadJob?.() ?? "queued";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeJob(status))
      });
      return;
    }

    await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Not found" }) });
  });

  return requests;
}

test.describe("Atlas agent workbench", () => {
  test("queues a workspace-authenticated research task and renders the completed evidence", async ({ page }) => {
    const requests = await mockAgentApi(page, {
      onCreateJob: () => "queued",
      onReadJob: () => "succeeded"
    });

    await page.goto("/agents");

    await expect(page.getByRole("heading", { name: "Agent workbench" })).toBeVisible();
    await expect(page.locator("p").filter({ hasText: "inside Atlas Main" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Assign the right specialist" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Scout/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Quant/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Research/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Trader/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Portfolio/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Audit/ })).toBeVisible();

    await page.getByLabel("Agent task").fill("Inspect the BTC/USDT dataset and run a bounded baseline.");
    await page.getByRole("button", { name: "Run agent" }).click();

    await expect(page.locator("aside section").filter({ has: page.getByRole("heading", { name: "Execution status" }) }).getByText("queued", { exact: true })).toBeVisible();
    await expect(page.getByText("The dataset is valid and the baseline completed.", { exact: false })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("research.backtest.run", { exact: true })).toBeVisible();
    await expect(page.getByText("dataset_checksum", { exact: true })).toBeVisible();

    expect(requests.some((request) =>
      request.path.endsWith("/agent-sessions")
      && request.method === "POST"
      && request.body?.role === "research"
    )).toBe(true);
    expect(requests.some((request) =>
      request.path.endsWith("/agent-jobs")
      && request.method === "POST"
      && request.body?.session_id === sessionId
      && request.body?.task === "Inspect the BTC/USDT dataset and run a bounded baseline."
    )).toBe(true);
  });

  test("restores a pending run after reload and retries a temporary status failure", async ({ page }) => {
    const requests = await mockAgentApi(page, {
      onListJobs: () => [makeJob("queued")],
      onReadJob: () => "succeeded",
      failFirstReadJob: true
    });

    await page.goto("/agents");

    await expect(page.getByText("Waiting for an available worker.", { exact: true })).toBeVisible();
    await expect(
      page.getByText("The dataset is valid and the baseline completed.", { exact: false })
    ).toBeVisible({ timeout: 10_000 });

    const statusReads = requests.filter((request) =>
      request.path.endsWith(`/agent-jobs/${jobId}`) && request.method === "GET"
    );
    expect(statusReads.length).toBeGreaterThanOrEqual(2);
    await expect(
      page.getByText("Temporary status service failure.", { exact: false })
    ).toHaveCount(0);
  });

  test("preserves action errors when a later status poll succeeds", async ({ page }) => {
    const requests = await mockAgentApi(page, {
      onListJobs: () => [makeJob("queued")],
      onReadJob: () => "queued",
      failCancelJob: true
    });

    await page.goto("/agents");
    await expect(page.getByText("Waiting for an available worker.", { exact: true })).toBeVisible();

    const statusReadsBeforeCancel = requests.filter((request) =>
      request.path.endsWith(`/agent-jobs/${jobId}`) && request.method === "GET"
    ).length;

    await page.getByRole("button", { name: "Cancel run" }).click();
    await expect(page.getByText("Temporary cancellation failure.", { exact: false })).toBeVisible();

    await expect.poll(() => requests.filter((request) =>
      request.path.endsWith(`/agent-jobs/${jobId}`) && request.method === "GET"
    ).length).toBeGreaterThan(statusReadsBeforeCancel);

    await expect(page.getByText("Temporary cancellation failure.", { exact: false })).toBeVisible();
  });

  test("explains the Trader's paper-only boundary and supports cancellation", async ({ page }) => {
    await mockAgentApi(page, {
      onCreateJob: () => "queued",
      onCancelJob: () => "cancelled"
    });

    await page.goto("/agents");
    await page.getByRole("button", { name: /Trader/ }).click();

    await expect(page.getByRole("heading", { name: "What should Trader work on?" })).toBeVisible();
    await expect(page.getByText(/historical paper simulations only/i)).toBeVisible();
    await expect(page.getByText(/cannot send exchange orders/i)).toBeVisible();

    await page.getByLabel("Agent task").fill("Run a historical paper simulation for the registered BTC/USDT dataset.");
    await page.getByRole("button", { name: "Run agent" }).click();
    await expect(page.getByRole("button", { name: "Cancel run" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel run" }).click();

    await expect(page.getByText("Cancellation confirmed for this job.", { exact: true })).toBeVisible();
  });
});
