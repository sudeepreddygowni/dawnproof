# Daybreak · public demo and private Control Center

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

The production build uses the Next App Router and server routes. Public QA requires local Google Chrome, uses an ephemeral profile and intercepts requests against the built root HTML, static assets and `public/`. To also exercise real HTTP, synthetic login and an independent Node runner, first build the engine in the root, then run `DAWNPROOF_CONNECTED_QA=1 DAWNPROOF_RECORD=0 npm run qa` here with port 3123 free. See the [operator guide](../../runs/stage-08/operations.md) for manual pairing and the data boundary. By default, screenshots go to the ignored `test-results/screenshots/` directory. Never include a private run in screenshots. Only use `DAWNPROOF_RECORD=1 npm run qa` with local ffmpeg (libx264) when intentionally regenerating the gallery under `runs/stage-06-5/screenshots/` and the four motion clips. Recording looks for `ffmpeg` only in `/usr/bin`, `/opt/homebrew/bin` and `/usr/local/bin`, in that order. The build does not require Chrome or ffmpeg. The demo needs no environment file. Hosted sign-in is unavailable unless configured. Never use hosted credentials for synthetic tests. If the local port is busy, use the printed address. A load error on a saved file usually means unsupported schema, excessive size, missing fields or an invalid evidence reference. Re-export from a compatible engine; do not relax validation.

## Vercel after approval

1. From an approved GitHub revision, import the project and choose **Root Directory `apps/web`**. Do not include files outside that root. Choose Next.js, install `npm ci --ignore-scripts`, build `npm run build`, leave the output directory at the Next.js default (remove any `out` override). Select [Node 26.x](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) in Project Settings. Verified locally, not deployed.
2. Leave integration secrets unset for demo-only previews. With Vercel's production URL system variable available, the build emits the absolute Open Graph preview. Configure protected deployments separately per the operator guide. Never expose a runner port or forward SQLite. The header policy lives in `vercel.json`.
3. On an authorized preview check the hard refresh of `/#/report`, the favicon, Open Graph metadata, report downloads, no external data requests and the applied security headers. Confirm a stopped worker does not affect the demo. Deployment and production promotion both require separate authorization.

See [architecture & security](../../docs/daybreak.md), [brand](brand-guidelines.md) and the [implementation record](../../runs/stage-06/README.md).
