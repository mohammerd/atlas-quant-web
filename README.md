# Atlas Quant Web

This repository contains the independent Next.js frontend for [Atlas Quant](https://github.com/mohammerd/atlas-quant).

The quantitative engine, FastAPI backend, Neon PostgreSQL access, migrations, risk controls and provider integrations are maintained in the separate [backend repository](https://github.com/mohammerd/atlas-quant).

## Architecture

- **Frontend:** Next.js App Router, React and TypeScript.
- **Backend:** FastAPI deployed separately from this repository.
- **Database:** Neon PostgreSQL. Only the backend connects directly to the database.
- **Authentication:** Neon Managed Better Auth in the frontend; the backend independently verifies short-lived bearer tokens and enforces authorization.
- **API:** The frontend calls the backend's versioned `/api/v1` endpoints over HTTPS.

## Local development

Requirements: Node.js 22.x or newer, plus a running Atlas API.

```bash
cp .env.example .env.local
npm install
npm run dev
```

Set `NEXT_PUBLIC_ATLAS_API_URL` to the backend's base URL. For local development, this can be `http://127.0.0.1:8000`. Do not append `/api/v1`; the frontend client adds endpoint paths.

Set `NEON_AUTH_BASE_URL` and `NEON_AUTH_COOKIE_SECRET` for the Neon Auth instance used by the frontend. Keep the cookie secret private. Never put database URLs, JWT signing keys or exchange credentials in `NEXT_PUBLIC_*` variables.

## Vercel deployment

Create a separate Vercel project linked to this repository, using the repository root and the Next.js framework.

Configure:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_ATLAS_API_URL` | Public base URL of the separately deployed FastAPI backend, e.g. `https://atlas-quant-mu.vercel.app` |
| `NEON_AUTH_BASE_URL` | Neon Managed Better Auth endpoint for the selected Neon branch |
| `NEON_AUTH_COOKIE_SECRET` | Random secret of at least 32 characters used to sign Auth cookies |

Set the API URL separately for Preview and Production when the backend uses different environments. Configure the backend's `ATLAS_CORS_ORIGINS` with the exact frontend origin(s). The API must independently verify identity and permissions.

## Important boundaries

- The frontend does not connect directly to Neon PostgreSQL.
- Local dataset and experiment-artifact routes are development-only; they are disabled in deployed environments until replaced with authenticated API endpoints.
- For local development with the backend checked out beside this repository, set `ATLAS_DATA_INVENTORY_PATH=../atlas-quant/.atlas/dataset-inventory.json` and `ATLAS_RUNS_DIR=../atlas-quant/.atlas/runs` in `.env.local`. Adjust the paths if your checkout directories are arranged differently. These are server-only local file paths, not browser variables.
- The current API integration does not mean live order execution is implemented or safe. Check the backend's current capabilities and release gates before enabling any trading workflow.

See the backend's [API documentation](https://github.com/mohammerd/atlas-quant/blob/main/docs/API_BACKEND.md), [dashboard architecture](https://github.com/mohammerd/atlas-quant/blob/main/docs/DASHBOARD_ARCHITECTURE.md), and [V1 release checklist](https://github.com/mohammerd/atlas-quant/blob/main/docs/V1_RELEASE_CHECKLIST.md).

## License

Apache-2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
