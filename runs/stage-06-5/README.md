# Dawnproof · Daybreak II — 18 December 2026

**[Publication update](publication.md): GitHub publication PASS · hosted CI PASS · hosted quality gate BLOCKED.** See that receipt for the published revision, fresh analysis, and separate follow-up scope. First Night remains BLOCKED. No public deployment, live repair, model request, evaluation upload or new monitoring window. Nothing here proves six hours of autonomous AI repair.

The comparisons, acceptance results and proposal below are the original **pre-publication** record, not current remote status.

[All 88 captures and four clips](index.html) · [Story contact sheet](review.html) · [Tint comparison](compare.jpg) · [Previous landing](../stage-06/screenshots/landing-full.png) · [Engine acceptance](engine.md) · [GitHub](github.md) · [SonarQube](sonar.md) · [Public service receipts](hosted.json) · [Future AGI cases](evaluation.md) · [Launch, recovery and status decision](operations.md)

## Before and after

The contour backdrop, early metrics and large amber handover have given way to an interactive terminal, short introduction, editorial argument and a five-stage evidence walkthrough **before** the workspace. A restrained queue excerpt links to the full report. The remaining sections cover reliability, install, FAQ and footer. Same Rising Horizon logo, local Hanken Grotesk, square geometry, 1240 px boundary, sticky header and bottom-up button fill. Project-specific differences from the reference: Midnight to Dawn instead of its original palette, actual receipt content instead of client feedback, a safety pause for each animation and a non-executing inspection workspace. No reference HTML or embedded artwork distributed. Rechecked SHA-256 `bf2ddba66b074ed16ebba3e83e04f52404c873357159077cc55f2f41a7eabe6e` against the [original audit](../stage-06/audit.md).

- **[Terminal](motion/terminal.mp4), 4 s.** Native WebGL2 in `apps/web/app/terminal/`; TypeScript adaptation of the supplied React Bits cells and display shaders, two alternating framebuffers, four phosphor textures, pointer heating and click distortion. [Notice and redistribution conditions](../../apps/web/public/react-bits-license.txt) from [React Bits](https://github.com/DavidHDev/react-bits/blob/main/LICENSE.md) travel with this application; not a standalone component distribution. Compare [initial yellow](screenshots/baseline.png) with [final amber](screenshots/landing-1440.png) at rest. Yellow read as a separate olive grid behind the amber heading. The warmer `#F5B96B` ties the frame to the wordmark. Reduced ambient glitch to 0.35, removed flicker and rate-limited clicks. The tint choice and safety settings are deliberate. Center scrim, edge fade, pointer-transparent decorative canvas, [light](screenshots/light.png), [fallback](screenshots/fallback.png) and [no JavaScript](screenshots/no-script.png) views. Navigation into the interactive app requires JavaScript.
- Measured **30.0 display draws/s** over 2.4 s at 1440×900 on this MacBook in headless Chrome, counting pairs of actual WebGL draw calls, not monitor presentation or a battery benchmark. Cap 1.3M pixels, DPR 1.5 desktop / 1 mobile, draw intervals at least 32 / 48 ms. Offscreen and pause produced no additional draws after settling. Context loss/restoration, partial allocation failure, unavailable context, theme reuse and navigation cleanup exercised (four programs and eight textures deleted across the two pipelines). Visibility listener cancels frames; reduced motion draws a still. True background-tab suspension, Strict Mode dev remount stress, physical touch hardware, Safari and sustained power draw: NOT TESTED. No heavy QA left running.
- **[Editorial](motion/editorial.mp4), 6 s.** Reference thresholds retained: `p=clamp((.85*vh-top)/(.55*vh+height))`, opacity `.16+.84*clamp((1.15*p*wordCount-index)/4)` with a 150 ms linear transition. 22ch, 28–70 px at 4.4vw, 1.05 line-height, −.045em, 72–150 px padding. One semantic paragraph, visual words hidden from accessibility APIs. At [0](screenshots/words-0.png), [25](screenshots/words-25.png), [50](screenshots/words-50.png), [75](screenshots/words-75.png), [100](screenshots/words-100.png) percent and [reverse to 50](screenshots/reverse.png), fully lit counts were 0, 6, 16, 26, 34, 16 of 34. All computed opacities checked; reduced motion made every word opaque. Low opacity is transitional, not the final reading state.
- **[Walkthrough](motion/walkthrough.mp4), 8 s.** 5:6 columns, 32–72 px gutter, 2 px progress line with a five-second cycle, 24–48 px amber inset and 12 px offset shadow. Stacks at 900 px; on phones the inset shrinks to 18 px. [Discover](screenshots/discover.png) and [Diagnose](screenshots/diagnose.png) use the recorded seeded failure and medium-confidence hypothesis with job citations. [Repair](screenshots/repair.png) and [Verify](screenshots/verify.png) use a matching-SHA simulation, explicitly not a live repair or hosted pass. [Report](screenshots/report-stage.png) switches to the separately labelled real preflight. Automated advance, paused offscreen/hover, click, arrow keys, End, manual precedence and all 30 stage/width cases checked. The recording shows manual selection rather than accelerating the five-second timer.
- **[Inspection](motion/inspection.mp4), 7 s.** The eight non-landing destinations retain the compact sidebar, command palette, search, event disclosures, evidence drawer, theme switching, report downloads, print and local import. Added copyable workflow, incident and analysis IDs, keyboard list navigation, detailed Sonar measures and shift-specific poll reset. Absent measures stay unavailable. The public app never opens SQLite. Clips are successive JPEG browser frames encoded as H.264 at 10 Hz, not a system screen recording or timing benchmark.

## Acceptance matrix

| Scope | Implementation / local | Genuine service evidence | Operational decision |
| --- | --- | --- | --- |
| Frontend | PASS: static build, interactions, accessibility matrix and screenshots | NOT TESTED on Vercel | PASS for local Chrome; PARTIAL for distribution |
| Omega 1.4.0 | PASS: native tool steps, supervision, checkpoint/resume, claims and quarantine | PASS: saved preflight workflow references; no external evaluation | PARTIAL: fixture worker only; genuine isolated Tirion BLOCKED |
| GitHub | PASS: attempts, jobs, log redaction, freshness, ETags, cooldowns, deduplication | PASS: main success and separately seeded failure | PASS for read-only collection; candidate publication and remote repair verification BLOCKED |
| SonarQube | PASS: strict scope, dates, issue pages, metrics, supersession, verifier joins | PASS for retrieval; hosted gate ERROR | BLOCKED: no analysis of local edits, frontend inclusion and hosted coverage unverified |
| Scheduler | PASS: deadlines, budgets, monotonic continuity, restart and missed-slot tests | PASS: earlier 30-minute attended monitor with one failed collection | PARTIAL: eight hours NOT TESTED, launch BLOCKED |
| Morning Report | PASS: terminal-only generation, five reproducible files, outages, recovery and carry-forward | PASS: prior real report cross-checked | PASS for tested terminal paths; eight-hour handover NOT TESTED |

### Live evidence, not a green release

`git ls-remote`, Tirion CI status and a new unauthenticated read using the compiled collectors agree on **`d97abf5d20e5b901201256f64fabd243b4a608cb`**, not these changes. [Dawnproof CI 50024788662](https://github.com/sudeepreddygowni/dawnproof/actions/runs/50024788662), attempt 1, job 154207087617 passed. Six GitHub requests including two genuine 304s (quota still decremented) and five Sonar reads are recorded in [hosted.json](hosted.json). The preflight's historical HTTP 403 alone cannot establish why it occurred. Separately the new collector confirmed seeded failure 50025877050, attempt 1, job 154210817266, failing step 4 at `9fde94430f3e36207758b3e9e5d869bc6afd6564` at 15:00:48 UTC. This is test input only.

SonarQube Cloud main analysis `c53e0a79-3e7f-471f-b00d-7668da46abff` on the baseline: **ERROR**, new reliability 3 vs required 1. Two open MAJOR findings: S5850 in `src/github.ts:24` (branch regex precedence), S8786 in `src/evidence.ts:16` (backtracking). Security and maintainability ratings 1, new duplication 0%, hotspots reviewed 100%; coverage unavailable. The supervised local fixes and tests are present, not verified as fixed by Sonar. No status, scanner, workflow or policy changes. The current hosted workflow tests the root package only. Check actual TSX/CSS inclusion and the gate on the exact new SHA, not an old success or a PR merge SHA.

### Terminal proof

[Markdown](morning-report.md) · [full public v2](morning-report.json) · [dashboard](dashboard.json) · [timeline](timeline.json) · [operations](operations.jsonl). Public derivatives of `preflight-2026-12-18`, not a new run or private-file copies. Reviewed projection matched the original terminal report; the private dashboard, timeline, heartbeat JSONL and Markdown also matched the full report and deterministic renderer. Regenerated the public views without process identities; validated 211 events and 31 samples. Planned 30 minutes, observed 1,799,917 ms in one segment, six native workflows, 54 checkpoints, six completed polls, five complete collections, 66/90 attempts, ten duplicates suppressed, two decisions, zero genuine repairs. Last head unavailable; no silent substitution. Prior fixture and negative isolation summaries are [separate](history.json).

## Reproduction and tests

From the checkout root on this Mac (keep the existing private Node distribution):

```bash
export PATH="$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin:$PATH"
node --version && npm --version
npm run build && npm test --offline
cd apps/web
npm run typecheck && npm run lint && npm test
NEXT_TELEMETRY_DISABLED=1 npm run build
node brand/verify.ts
DAWNPROOF_RECORD=1 npm run qa
```

For the **local website** from the repository root: set `PATH` as above, `cd apps/web`, use `npm ci --ignore-scripts` for a fresh install, then `npm run dev`. Open the loopback address Next prints. Stop with Ctrl+C. The site has no required environment file. Browser QA uses Chrome and the production `out` files, one worker, requests intercepted offline with the proposed headers; the optional recording flag needs ffmpeg with libx264. Do not run QA concurrently with First Night.

| Check | Actual result |
| --- | --- |
| Root strict TypeScript and `npm test --offline` | PASS: build 0.884 s, 137/137 including 21 named SIGKILL tests, 0 failed/skipped/cancelled, 20.428 s runner, 21.278 s including test rebuild. Earlier baseline: 108 tests and 18 SIGKILL cases. |
| Web strict TypeScript / ESLint | PASS, no diagnostics; not separately timed |
| Web evidence unit tests | PASS: 7/7 in 0.140 s, including future/missing analysis and wrong-SHA imports |
| Production / brand | PASS: Next 16.5.3 static export in 6.042 s, 19 assets verified; favicon, manifest, OG artwork and three WOFF2 files present |
| Playwright | PASS across 9 distinct cases. Eight-case pass ~1.2 min including 18.5 s page matrix, 2.3 s workspace, 11.5 s GL, 0.493 s allocation fallback, 0.313 s no-JS, 10.2 s editorial, 17.4 s walkthrough, 7.8 s inspection. Added missing-context case passed in 0.739 s. Stricter recording framing initially failed (cropped last tab), corrected camera and passed in 17.8 s with all tabs and panel in view. Not a single nine-case run. |
| Browser/accessibility | PASS: 9 pages × 1440×900, 1280×800, 1024×768, 768×1024, 390×844 and 320×568. Zero axe violations in this reduced-motion matrix and light overview; no document overflow or unexpected requests. Manual assistive technology testing NOT TESTED. Initial sandboxed Chrome aborted before tests; isolated offline Chrome rerun succeeded. |
| Dependency and leakage checks | PASS for both npm audits (0 reported vulnerabilities); locked web install dry-run offline passed. No private-path, credential or ledger matches in inspected emitted files. Static CSP permits inline Next scripts/styles. This is not a penetration test or a claim of secret-free history. |

Node LCOV was generated locally for executed adapter modules only: `lib/evidence.ts` 313/313 and `lib/handover.ts` 55/72 reported lines. Not executable-branch, whole app or hosted coverage. From `apps/web` use `node --test --experimental-test-coverage --test-coverage-include='lib/*.ts' --test-reporter=lcov --test-reporter-destination=../../runs/stage-06-5/web-unit.lcov tests/*.test.ts`. The ignored LCOV paths are relative to the web root. Do not feed it unmodified to a root scanner. See [coverage readiness](sonar.md).

## Controlled publication proposal

Base: `main` tracking `origin/main` at the SHA above. Proposed one commit, no history rewrite: **Complete Dawnproof product experience and durable engineering integrations**. Review the local `runs/stage-06-5/publication-scope.txt` path list, not a blanket directory add. Git author and committer both resolve to `sudeepreddygowni` with the same configured personal Gmail address (visible in commit metadata if published); no identity changes made. Reconfirm that identity, the exact index, staged whitespace, file list and current remote head before acting. Do not push unless separately approved; never force, merge automatically, or assume the old CI covers a new push.

- Tracked edits: ignore rules, root README, engineering state, package scripts, `src/{evidence,github-http,github,main,state-path,watch-store}.ts`, `test/github.test.ts`. No dependency change to the existing root lockfile or workflow.
- Add the repair engine, night scheduling and provider sources, corresponding tests, inert seed inputs and containment test tools, contribution and architecture docs, and standalone web sources, tests, lockfile, project config, licensed assets and reviewed projections. Include historical sanitized evidence from Stages 4–6 and this report, gallery, video and receipts. Seed discovery and diagnosis are required offline fixture inputs; no defect is introduced on main.
- Exclude all environment files including the optional example, private state, toolchain, credentials, caches, dependency trees, databases, build products, original reference, private session handles, raw worker material, obsolete review list and duplicate patch. Five original diagnostic/fixture files carrying session handles remain local and ignored; links use the small historical projection. No stage, commit or push performed in preparing this report.

## Vercel preview — NOT TESTED remotely

After approval and a confirmed remote revision: import `sudeepreddygowni/dawnproof`, root `apps/web`, outside-root inclusion off, preset **Next.js**, [Node 26.x](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), install `npm ci --ignore-scripts`, build `npm run build`, default Next static-export detection (`out/`), `vercel.json` headers, no application secrets, worker, database, functions or cron. A production branch import can deploy automatically: require an authorized preview-only target and prevent public production promotion. Confirm hard refresh on `/#/report`, downloads, fonts, icons, WebGL/fallback and deployed headers. Absolute OG image metadata requires `VERCEL_PROJECT_PRODUCTION_URL`; deliberately absent in the local export. Verify that system variable and actual image URL on the approved host. Do not claim a deployed preview until it is independently reachable.

**Update:** publication, Git identity and hosted results are recorded in the [publication receipt](publication.md). Keep the separate [operational prerequisites](operations.md) independent. No genuine autonomous attempt until isolation, descendant cleanup, task authorization and independent verification are established.
