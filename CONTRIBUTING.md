# Contributing to Atlas Quant Web

Thank you for contributing. This repository contains the Next.js frontend only. Backend, database, research-engine and exchange-integration changes belong in [atlas-quant](https://github.com/mohammerd/atlas-quant).

## Local checks

Use Node.js 22.x or newer.

```bash
npm install
npm run typecheck
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

Keep API calls pointed at the configured `NEXT_PUBLIC_ATLAS_API_URL`. Do not add direct database access, Neon database credentials, exchange credentials or server secrets to the browser bundle. Keep authentication and authorization checks on the backend as well as the frontend.

Do not present missing data as zero or mock performance as real market results. Preserve accessible keyboard navigation and responsive behaviour.
