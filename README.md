# Atlas Quant Web

This repository contains the Next.js trading and research interface for [Atlas Quant](https://github.com/mohammerd/atlas-quant). The Markets workspace is the primary landing page.

The quantitative engine, FastAPI backend, Neon PostgreSQL access, migrations, risk controls and provider integrations are maintained in the separate [backend repository](https://github.com/mohammerd/atlas-quant).

## Architecture

- **Frontend:** Next.js App Router, React and TypeScript.
- **Backend:** FastAPI deployed separately from this repository.
- **Database:** Neon PostgreSQL. Only the backend connects directly to the database.
- **Authentication:** Neon Managed Better Auth in the frontend; the backend independently verifies short-lived bearer tokens and enforces authorization.
- **API:** The browser calls same-origin `/api/v1` routes. Next.js rewrites proxy those requests internally to the separately deployed FastAPI service, so users need only one public application URL.

## Local development

Requirements: Node.js 22.x or newer, plus a running Atlas API.

```bash
cp .env.example .env.local
npm install
npm run dev
```

Set `ATLAS_API_URL` to the backend origin. For local development, use `http://127.0.0.1:8000`. Do not append `/api/v1`; the Next.js rewrite adds that path. The variable is server-side only and must not use the `NEXT_PUBLIC_` prefix.

Set `NEON_AUTH_BASE_URL` and `NEON_AUTH_COOKIE_SECRET` for the Neon Auth instance used by the frontend. Keep the cookie secret private. Never put database URLs, JWT signing keys or exchange credentials in `NEXT_PUBLIC_*` variables.

## Vercel deployment

Create a separate Vercel project linked to this repository, using the repository root and the Next.js framework.

Configure:

| Variable | Purpose |
| --- | --- |
| `ATLAS_API_URL` | Private server-side origin of the matching FastAPI deployment, e.g. `https://atlas-quant-mu.vercel.app` |
| `NEON_AUTH_BASE_URL` | Neon Managed Better Auth endpoint for the selected Neon branch |
| `NEON_AUTH_COOKIE_SECRET` | Random secret of at least 32 characters used to sign Auth cookies |

Set `ATLAS_API_URL` separately for Preview and Production so each frontend environment talks to the matching backend environment. The public browser URL remains the frontend domain; API traffic is proxied internally under `/api/v1`. Configure Neon Auth trusted origins for the frontend's public domain. The API must independently verify identity and permissions.

## Current V1 capabilities and boundaries

- The frontend does not connect directly to Neon PostgreSQL. It authenticates with Neon Managed Better Auth and calls the separately deployed FastAPI backend through same-origin `/api/v1` routes. The backend verifies bearer tokens and applies workspace authorization.
- Local dataset inventory and experiment-artifact file routes are development-only and remain disabled in deployed environments. The hosted UI must use authenticated backend APIs for private workspace data.
- The `/markets` workspace reads public Binance Spot and Bitget Spot tickers and historical candles, then consumes public exchange candlestick WebSocket updates. Public market data does not require exchange credentials.
- The Exchange Accounts workspace connects owner-controlled Binance Spot and Bitget UTA accounts through encrypted backend credential storage and private account-read APIs. These private readers expose account information and activity; they are not equivalent to production order execution. Keep API keys least-privilege and never commit credentials.
- The Execution workspace currently exposes a **human-confirmed Binance Spot Testnet** lifecycle for a dedicated BTC/USDT session: account/session evidence, server-side risk and policy checks, per-order confirmation, order status reconciliation and human-initiated cancellation. Testnet balances are virtual. This is not a production trading route and must not be described as real-money trading.
- Bitget UTA Demo environment selection and a trusted host-side adapter factory are implemented in the backend, but a Bitget Demo order-submission/reconciliation/cancellation API is not yet wired into the dashboard.
- The Agent Workbench exposes six specialist roles: Scout, Quant, Research, Trader, Portfolio and Audit. It creates workspace-scoped sessions and durable jobs, shows job status/history, supports cancellation, and renders tool activity and evidence. A separate `atlas-agent-worker` process must be deployed with the backend and a persistent workspace volume before queued tasks can execute outside local development.
- Agent tools are deliberately bounded to registered dataset and market-data reads, historical research/backtests, historical paper simulation, paper-portfolio inspection and audit checks. Trader can run historical paper simulations only. Agents do not receive exchange credentials, cannot approve mandates or alter risk limits, and cannot submit or cancel live exchange orders.
- **Production autonomous live-order execution is not implemented.** There is no production order-submission route, complete separately reconciled live-account ledger, or end-to-end standing-mandate-to-broker execution path. Persisted mandate approval and deterministic authorization foundations do not by themselves enable autonomous order placement. Keep production execution disabled until the backend's documented data, risk, venue qualification, ledger, identity and operational release gates pass.
- For local development with the backend checked out beside this repository, set `ATLAS_DATA_INVENTORY_PATH=../atlas-quant/.atlas/dataset-inventory.json` and `ATLAS_RUNS_DIR=../atlas-quant/.atlas/runs` in `.env.local`. Adjust the paths if the two repositories are not sibling directories. These are server-only local file paths, not browser variables.

See the backend's [API documentation](https://github.com/mohammerd/atlas-quant/blob/main/docs/API_BACKEND.md), [agent architecture](https://github.com/mohammerd/atlas-quant/blob/main/docs/AGENTS.md), [agent worker deployment contract](https://github.com/mohammerd/atlas-quant/blob/main/docs/AGENT_WORKER_DEPLOYMENT.md), [live execution V0.1 status](https://github.com/mohammerd/atlas-quant/blob/main/docs/LIVE_EXECUTION_V01.md), [automated V1 roadmap](https://github.com/mohammerd/atlas-quant/blob/main/docs/AUTOMATED_V1_ROADMAP.md), and [V1 release checklist](https://github.com/mohammerd/atlas-quant/blob/main/docs/V1_RELEASE_CHECKLIST.md).

## License

Apache-2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
