# Stage 8 · Operation Control Center

**Local monitoring path PASS · production BLOCKED · genuine repairs 0.** Working tree based on `56ca879f2ec210a1d32b5c29faccdf674fdba827`. No Stage 8 revision has been published. [Baseline & inventory](audit.md) · [Operator guide, security boundaries, API and protocol](operations.md) · [Proposed schema](schema.sql) · [Publication list](publication-scope.txt).

## Evidence

Commands run locally with Node 26.13.1, no output pipelines. Wall times from the shell; direct completion and test summaries below. The tool's aggregate label for the timed `&&` chains was inconclusive; each reached its last command with exit 0, and neither chain masks an earlier failure.

| Check | Result | Wall | Exit |
|---|---|---:|---:|
| root `npm run build` | strict ESM TypeScript | 0.671 s | 0 |
| root `npm test --offline` | 201/201, zero skipped, including 33 test titles beginning SIGKILL; 29.830 s test time | 30.507 s | 0 |
| web `npm run typecheck` | strict | 1.727 s | 0 |
| web `npm run lint` | ESLint | 2.507 s | 0 |
| web `npm test` | 16/16, zero skipped; 0.381 s test time | 0.497 s | 0 |
| web `npm run build` | production webpack; static root/setup, dynamic console, login and API | 7.421 s | 0 |
| web `DAWNPROOF_CONNECTED_QA=1 DAWNPROOF_RECORD=0 DAWNPROOF_STAGE8_CAPTURE=1 npm run qa` | 12/12 in Chrome; connected scenario 23.7 s | 93.850 s | 0 |
| root / web `npm audit --audit-level=low` | 0 / 0 reported vulnerabilities, not a security guarantee | 1.874 / 0.572 s | 0 / 0 |
| schema equivalence, two initializations, six tables and foreign key check | SQLite memory only, not PostgreSQL | not timed | 0 |

Baseline browser process confinement prevented Chrome cleanup; QA ran with normal process permissions. Initial connected checks caught a link distinguishability problem at all three widths and an ambiguous alert locator; fixed the actual link selector and scoped the test to the application alert. Final run covered 9 public views × 6 sizes and 7 private views × 3 widths with axe and document-width assertions. Additional public checks cover keyboard, dialogs, WebGL failure/fallback, reduced motion, downloads and print. The public suite intercepts prerendered production assets; private QA uses an ephemeral Next development server, no production cookies or GitHub grants. Not a hosted test or complete assistive technology audit.

[Desktop dashboard](screenshots/dashboard-1440.png) · [Mobile report](screenshots/reports-390.png) · [Narrow incident list](screenshots/incidents-320.png) · [21 captures](screenshots/). Captured after dismissing the pairing dialog and before failure injection. Only synthetic names/IDs, no production data. PNG decoding, dimensions, nonblank entropy and absence of EXIF/XMP checked. No raw session traces included.

## Scenario acceptance (local unless stated)

| Scenario | Result | Evidence and limit |
|---|---|---|
| A Public visitor | PASS locally; deployed NOT TESTED | Public root, recorded demo and sanitized download in `workspace.spec.ts`; offline routes reject unplanned requests. |
| B Developer onboarding | PASS synthetic; hosted BLOCKED | Alice signed in via a real opaque session and connected authorized acme/widgets. OAuth/installation response handling tested with mock fetch only. |
| C Runner | PASS synthetic; live BLOCKED | Independent CLI child with piped code, real HTTP pair and heartbeat on loopback. Expiry, replay and revocation in `control.test.ts`. |
| D Monitoring | PASS synthetic; full live window NOT TESTED | Real ACK and native Omega: 1 scheduled, 1 completed, 15 metered synthetic requests, 9 checkpoints, 0 failed collections or missed intervals. No continuous-duration claim. |
| E Incident | PASS | 1 failed workflow detected, reference inspected, acknowledged without changing disposition; no diagnosis. |
| F Report | PASS | Reloaded persisted report; JSON and Markdown downloaded. No pairing code in downloads. 1 review decision, 0 generated or verified candidates. |
| G Interruption | PASS | Second protocol client ACK then owner revocation displayed interruption without report. Offline expiry, abrupt DB rollback and native SIGKILL checkpoint recovery tested separately. |
| H Repair disabled | PASS | Browser action schema, heartbeat capability denial, local pinned policy and engine mode/budget tests. No live launch. |
| I Tenant isolation | PASS local | Bob saw no Alice configurations, runners, incidents or shifts. Both actual report formats returned 404. Cross-owner revoke, start and cancel denied. |

## Functionality matrix

| User surface | Status | Boundary |
|---|---|---|
| 8.0 Audit and baseline | PASS | [Inventory](audit.md) before implementation. |
| 8.1 Web/engine separation, transactional storage | PARTIAL | Local adapter exercised; PostgreSQL implementation and SQL prepared, no managed migration or concurrency test. |
| 8.2 Sign-in/out, ownership, callback, expiry | PARTIAL | Local sessions and mocked GitHub authorization code flow tested, real installation absent. |
| 8.3 Select, edit, validate, disconnect repositories | PARTIAL | Selected public admin/owner repositories and one push workflow per target; no private repository credentials. |
| 8.4 Sonar project, branch, exact SHA, gate and metrics | PARTIAL | Public SonarCloud only, synthetic and offline collector tests. No scan, candidate verification or live target validation. |
| 8.5 Pair, revoke, capabilities, freshness | PARTIAL | Local HTTP path proven. HTTPS pilot and live provider connectivity blocked. Repair eligibility never advertised. |
| 8.6 Command transport | PASS local | Start/schedule/cancel, bounded leases, ACK, terminal and interrupted outcomes; incidents acknowledged directly in owner transaction. No arbitrary job queue. |
| 8.7 Dashboard | PARTIAL | Live control state and stage events; last completed evidence rather than streaming partial observations. |
| 8.8 Start, schedule, stop and recovery | PARTIAL | Native scheduler and bounded stop, interruption quarantine. No remote automatic resume, real unattended window or weekend test. |
| 8.9 Incident review | PASS local | Search and repository/source/severity/status filters, first/last evidence, carried decisions, independent acknowledgement. No model diagnosis. |
| 8.10 Candidate review and approvals | BLOCKED | Empty authentic workspace and explained gates. No genuine candidate ingest, private diff or approval endpoint. Existing simulated public review and backend publication contracts retained. |
| 8.11 Morning Reports | PASS local | Persistent history, date/target/shift filtering, matched prior metrics, timeline, evidence and downloads. Bounded pilot, no raw logs. |
| 8.12 Settings and usability | PARTIAL | Profile and access read-only from GitHub, editable workspace/defaults, connections, revocation, local theme, retries and confirmations. No account/profile writes. |
| 8.13 Public demo and operator onboarding | PASS local | `/`, `/setup`, `/console`, `/login`; no tested production installation claim. |
| Hosted GitHub Actions, Sonar gate, Vercel, approved-account tests | NOT TESTED | Historical CI 50445615105 and green gate apply only to the base. No external write. |
| Future AGI | BLOCKED | Evaluation deferred to Stage 9. Native workflow events retained. No external traces, inference, VM or live repairs. |

## Security and release review

Opaque random session, pairing, lease and bearer secrets; server-side SHA-256 digests, short expiry and one-use OAuth state. Fixed-origin POST checks for browser actions; authenticated runner endpoint accepts a different strict protocol. Session access is a 30-minute snapshot, not instant provider revocation; scheduled public monitoring can outlive the login. Disconnect or revoke explicitly. Treat this as a rollout limitation. A registered runner is a trusted source of observations, **not** an independently attested verifier. Malicious runner reports cannot authorize writes. No public Markdown rendering or unvalidated API URLs. Application isolation was exercised with local accounts, not adversarial hosted load.

Source and lockfile pattern review found only the existing synthetic redaction-test path; no matching credentials or personal paths in the intended changes. No server secret variable names in 31 generated JS assets. These are bounded checks, not a guarantee against every secret format. No changes to workflows, test gates, paid services, Git identity, repair permissions or existing private state. The Git worktree was not clean at baseline: exclude `apps/web/.env.example`, `runs/stage-06-5/final.md` and all of `runs/stage-07-1/`. Exclude local caches, binaries, archives, VM materials, databases, session files, builds and original logs. Use only the explicit publication list, never `git add .`.

**Commit proposal:** `Connect authenticated workspaces to bounded Omega monitoring`. Local Git user name matches the base account; configured email is not the published no-reply address. Use the verified public HEAD no-reply identity for this commit only, after approval, with no global or permanent change. No push, preview deployment or production promotion is authorized. Before any push check Vercel auto-deployment side effects. After approval verify the exact new SHA in GitHub Actions, fresh SHA-bound Sonar analysis, Vercel status and routes, headers, anonymous demo and approved-account authorization/isolation. Stop if any receipt is missing. Do not start live monitoring as a deployment smoke test.

**Release verdict:** local vertical slice ready for review. Production depends on owner-managed Neon and GitHub registration, migration and secret approvals, public origin, staging verification, deployment and a separate approved monitoring window. Before wider use address permission refresh, provider limits, storage retention, hosted abuse controls, response-size headroom and report reconciliation. Stage 9 can plan a sanitized evaluation corpus from synthetic receipts, not start evaluation or claim operational acceptance.
