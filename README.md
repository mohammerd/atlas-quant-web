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

## Important boundaries

- The frontend does not connect directly to Neon PostgreSQL.
- Local dataset and experiment-artifact routes are development-only; they are disabled in deployed environments until replaced with authenticated API endpoints.
- For local development with the backend checked out beside this repository, set `ATLAS_DATA_INVENTORY_PATH=../atlas-quant/.atlas/dataset-inventory.json` and `ATLAS_RUNS_DIR=../atlas-quant/.atlas/runs` in `.env.local`. Adjust the paths if your checkout directories are arranged differently. These are server-only local file paths, not browser variables.
- The `/markets` workspace reads real public Binance Spot and Bitget Spot tickers and historical candles through the backend `/api/v1/markets` endpoints, then consumes public exchange candlestick WebSocket updates. Public market data does not require exchange credentials.
- Private account balances and order history are not yet connected to the hosted dashboard. The current Binance/Bitget private clients are read-only source implementations; there is no production account-key onboarding, live order adapter, live ledger or automated execution worker yet.
- The current API integration does not mean live order execution is implemented or safe. Check the backend's current capabilities and release gates before enabling any trading workflow.

See the backend's [API documentation](https://github.com/mohammerd/atlas-quant/blob/main/docs/API_BACKEND.md), [dashboard architecture](https://github.com/mohammerd/atlas-quant/blob/main/docs/DASHBOARD_ARCHITECTURE.md), and [V1 release checklist](https://github.com/mohammerd/atlas-quant/blob/main/docs/V1_RELEASE_CHECKLIST.md).

## License

Apache-2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
