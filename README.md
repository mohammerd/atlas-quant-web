# Atlas Quant Web

The independent web application for [Atlas Quant](https://github.com/mohammerd/atlas-quant), an open-source quantitative research and portfolio intelligence platform.

This repository contains the Next.js frontend only. The quantitative engine, FastAPI service, database access, migrations, risk controls and provider integrations live in the separate [atlas-quant backend repository](https://github.com/mohammerd/atlas-quant).

## Architecture

- **Web:** Next.js, React and TypeScript, deployed as its own Vercel project.
- **API:** FastAPI in the backend repository, deployed independently.
- **Database:** PostgreSQL on Neon. Only the backend connects to the database.
- **Authentication:** Neon Managed Better Auth in the web application; the API independently verifies short-lived bearer tokens and applies its own authorization rules.
- **Integration:** The web app calls the backend's versioned `/api/v1` API.

## Local development

Requirements: Node.js 22.x or newer and a running Atlas API.

```bash
cp .env.example .env.local
npm install
npm run dev
```

Set `NEXT_PUBLIC_ATLAS_API_URL` to the base URL of the running backend. For local development, the default is `http://127.0.0.1:8000`. Do not append `/api/v1`; the frontend API client adds endpoint paths.

Set `NEON_AUTH_BASE_URL` and `NEON_AUTH_COOKIE_SECRET` for the Neon Auth instance used by the frontend. Keep the cookie secret private. Never put database URLs, JWT signing keys, or exchange credentials in `NEXT_PUBLIC_*` variables.

## Vercel deployment

Create a separate Vercel project linked to this repository, using the repository root as the project root and Next.js as the framework.

Configure these environment variables:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_ATLAS_API_URL` | Base URL of the separately deployed FastAPI backend, e.g. `https://atlas-quant-mu.vercel.app` |
| `NEON_AUTH_BASE_URL` | Neon Managed Better Auth endpoint for the selected Neon branch |
| `NEON_AUTH_COOKIE_SECRET` | Random secret of at least 32 characters for signing Auth cookies |

Set the API URL separately for Preview and Production if the backend uses different environments. Configure the backend's `ATLAS_CORS_ORIGINS` to allow the exact frontend origin(s). The backend must never trust the browser for identity or permissions.

## Development notes

- The dashboard does not connect directly to Neon PostgreSQL.
- Local dataset/run-artifact routes are development-only and remain disabled in deployed environments until replaced by authenticated API endpoints.
- The current API integration is not evidence that live order execution is implemented or safe. Review the backend's current capability and release gates before enabling any trading workflow.
- See the backend's [API documentation](https://github.com/mohammerd/atlas-quant/blob/main/docs/API_BACKEND.md), [dashboard architecture](https://github.com/mohammerd/atlas-quant/blob/main/docs/DASHBOARD_ARCHITECTURE.md), and [release checklist](https://github.com/mohammerd/atlas-quant/blob/main/docs/V1_RELEASE_CHECKLIST.md).

## License

Apache-2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
