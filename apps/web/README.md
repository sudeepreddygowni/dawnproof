# Daybreak · standalone presentation app

Use Node 26.13.1 and npm 11.20.0 locally. No installation at the engine root is required to view the demo. From this directory:

```sh
npm ci --ignore-scripts
npm run dev
```

Open the printed loopback URL. Stop with Ctrl+C. Try Open demo → Night shifts → select a run → filter events by `api.http_failure`. Open the incident drawer and compare the fifth and sixth polls under Verification. Ctrl/Cmd+K opens page search. Choose Morning Report to download JSON or Markdown, or print to PDF. Choose the explicitly simulated shift for the local-only verification example.

## Local checks

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run qa
node brand/verify.ts
```

The production build uses Next App Router and static export. QA requires local Google Chrome, uses an ephemeral profile and intercepts requests against `out/`. By default, screenshots go to the ignored `test-results/screenshots/` directory. Never include a private run in screenshots. Only use `DAWNPROOF_RECORD=1 npm run qa` with local ffmpeg (libx264) when intentionally regenerating the gallery under `runs/stage-06-5/screenshots/` and the four motion clips. Recording looks for `ffmpeg` only in `/usr/bin`, `/opt/homebrew/bin` and `/usr/local/bin`, in that order. The build does not require Chrome or ffmpeg. No environment file is required; there are no application secrets or API routes. If the local port is busy, use the printed address. A load error on a saved file usually means unsupported schema, excessive size, missing fields or an invalid evidence reference. Re-export from a compatible engine; do not relax validation.

## Vercel after approval

1. From an approved GitHub revision, import the project and choose **Root Directory `apps/web`**. Do not include files outside that root. Choose Next.js, install `npm ci --ignore-scripts`, build `npm run build`, use the framework's static export (`out`). Select [Node 26.x](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) in Project Settings. Verified locally, not deployed.
2. Leave all integration secrets unset. With Vercel's production URL system variable available, the build emits the absolute Open Graph preview. No proxy to a worker or remote database is needed. The header policy lives in `vercel.json`.
3. On an authorized preview check the hard refresh of `/#/report`, the favicon, Open Graph metadata, report downloads, no external data requests and the applied security headers. Confirm a stopped worker does not affect the demo. Deployment and production promotion both require separate authorization.

See [architecture & security](../../docs/daybreak.md), [brand](brand-guidelines.md) and the [implementation record](../../runs/stage-06/README.md).
