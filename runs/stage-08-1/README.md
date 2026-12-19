# Stage 8.1 · Production activation review — 2026-12-19 UTC

## A. Executive decision

**Production acceptance withheld.** The reviewed implementation passes local checks. A real Omega workflow ran on synthetic responses only. The production domain serves the public demo; authenticated access is not configured. The authorized GitHub homepage update was applied and read back as `https://dawnproof.vercel.app`. No change to the VM, autonomous repair permissions, provider credentials, dependencies, CI or quality gate. No six-hour run, inference, repairs, or Stage 9 evaluation.

## B. Exact candidate inventory (25 paths)

Base `993915f0e8aa190853ad94205b41d5c657dde87e`. One proposed commit, **Harden authenticated workspace and Omega runner delivery**. Paths in braces expand to individual files.

| Paths | Change |
| --- | --- |
| `src/runner.ts`, `test/runner.test.ts` | Exact field checks, independent execution bounds, connection retries, single-shift execution and acknowledgement safety |
| `apps/web/app/api/auth/start/route.ts`, `apps/web/app/login/page.tsx` | No-store sign-in failure and explicit login form submission |
| `apps/web/app/console/{Connections,Shifts}.tsx`, `apps/web/app/setup/page.tsx` | Gated controls, authorized targets, pairing/rotation, trusted runner instructions |
| `apps/web/lib/{actions,control,database,identity,policy,store,transport}.ts` | Identity refresh, session invalidation, audit and replay receipts, credential lifecycle, transactional workspace state, hosted pool and feature gates |
| `apps/web/migrations/{README.md,002-activation.sql,permissions.sql}` | Version 2 schema, indexes and restricted runtime grants |
| `apps/web/tests/{connected.spec,control.test,identity.test,migrations.test}.ts` | Browser, auth, concurrency, migration, expiry and delivery coverage |
| `runs/stage-08-1/{README.md,providers.md,production.env.example,verification.md}` | This review, sanitized example, provider instructions and approval-bound runbook |

The pending Stage 8 publication notes and unrelated untracked files are excluded. No generated builds, databases, real environment files, screenshots, raw reports, logs or binaries are intended. Bounded local source scans found no credential/path pattern hits in the reviewed implementation and initial setup files. No server credential variable names or PostgreSQL URLs matched in 31 production client JS assets. This is not a guarantee against all secret formats.

## C. Quality evidence

The published baseline had **10 open findings**. SonarQube Cloud `main`, analysis `ad09f675-8d6d-4f10-a5c4-fa99f99a1d2d` (09:43:36 UTC): **ERROR**, new reliability D (4), required A (1). Other returned conditions passed. Local corrections, not issue status changes:

- 2 critical S2871: replace the two implicitly sorted wire-key lists with equal cardinality and exact membership. Permutations are equivalent; inherited or substituted keys cannot satisfy the contract. No display ordering changed.
- 6 major S9011: three connection/settings forms, one shift form and two login forms explicitly submit. Independent disconnect, rotate, revoke and stop controls do not submit forms. Browser assertions cover the six forms.
- 1 major S5850: replace ambiguous alternation with whole-ref and component checks. Tests reject traversal, empty/hidden components, lock suffixes, encoded separators, query fragments, controls and excessive length before contacting GitHub.
- 1 minor S7737: optional read-only connectivity input with scalar false fallbacks, no default object or shared mutable state. Pairing-only capability test covers omission.

No suppression. Only an analysis naming the new commit can confirm closure and a passing gate. The two reported Vercel warning lines remain unavailable: CLI authentication failed, owner deferred log access. Local production build emitted neither warning. No speculative dependency changes.

## D–E. Production boundary

[Owner setup](providers.md) · [Server-only example](production.env.example) · [Storage, isolation, pairing and live test procedure](verification.md).

Neon Free, migrations/grants, the selected-repository GitHub App and Vercel settings are pending. The existing callback is `/api/auth/callback`. GitHub App user authorization with one-time state and PKCE is for interactive discovery, not runner authentication. No private key, installation token or PAT is needed for supported public monitoring. Sessions expire after 30 minutes; a new login invalidates previous sessions. No instant notification of upstream permission changes. Production checks before publication: `/login` 200 sign-in unavailable, no synthetic login; `/console` 307 to `/login`; anonymous `/api/control` 401. Public repository, workflow and project metadata were reachable. These are not authenticated connection or monitoring results.

Hosted requests use a reused `postgres` pool (maximum three connections per instance, prepared statements disabled, certificate verification, bounded queue/connect/query/idle/lifetime) with a pooled Neon URI. Each transaction checks schema v2. Lock the workspace row before reading mutable state, and recheck credentials under that lock. Single auto-provisioned workspace per GitHub identity, up to five current runners; overlapping shifts on the same repository or runner rejected. The application enforces tenancy. Local SQLite remains responsible for Omega checkpoints and journals. No claim of hosted load capacity, crash-proof HTTP delivery or exactly-once external action.

## F. Local verification · Node 26.13.1

| Check | Result |
| --- | --- |
| `npm run build`, `npm test --offline` | PASS · 204/204 backend, 36.843 s, no skips |
| Web `npm run typecheck`, `npm run lint` | PASS |
| Web `npm test --offline` | PASS · 23/23, 0.460 s, no skips |
| Web `npm run build` | PASS · Next 16.5.3 webpack, 12/12 pages generated, dynamic auth/control routes |
| Web `DAWNPROOF_CONNECTED_QA=1 DAWNPROOF_RECORD=0 npm run qa` | PASS · 12/12 Chrome, 1.6 min; local loopback only for private flows, offline production assets for public pages |

Public matrix: nine pages at six widths from 320 to 1440, accessibility, themes, keyboard navigation, animated terminal, scroll reveal and walkthrough. Private matrix: seven sections at three widths. The 24.1 s synthetic journey completed one poll, 15 reservations, nine Omega checkpoints, one synthetic incident/decision, zero repair attempts. Both report downloads, cross-account denial, interrupted execution, retry UI and missing session were exercised. Unit coverage includes competing claims/ACKs, stale leases, expiry, rotation, exact report retransmission after a lost response, rollback after abrupt exit, and migration replay. SQLite serialization and mock OAuth tests are not Neon or GitHub production results.

## G–H. Hosted status and acceptance at candidate review

[Stage 8 CI](https://github.com/sudeepreddygowni/dawnproof/actions/runs/50472216050) passed 201/201 on the **base only**; Vercel deployment `HyozRGdo73f7URoweAH5XrRJadRp` was owner-confirmed current for that revision. Do not attribute either result to the candidate.

| Criterion | Decision |
| --- | --- |
| Ten corrections / new gate | PARTIAL locally / BLOCKED pending exact-SHA analysis |
| Backend, frontend and design preservation | PASS locally; new production desktop/mobile smoke pending |
| Hosted CI and Vercel for candidate | BLOCKED pending approved publication |
| Hosted DB connection, persistence, rollback and locking | BLOCKED |
| Production login and installation authorization | BLOCKED |
| Tenant isolation | PARTIAL · local denial verified, hosted two-account check pending |
| Production HTTPS pairing and bounded real monitoring | BLOCKED |
| Real authenticated Morning Report | BLOCKED · synthetic only |
| Repair restrictions | PASS · no worker, model or repair enabled |

## I–J. Next actions

Obtain explicit publication approval, match the new Git SHA to CI, Sonar analysis and Vercel, then repeat public smoke checks. Complete [provider setup](providers.md) with separate migration approval, then verify the controls in [order](verification.md). Keep pairing and monitoring off until authorized separately. Request the precise UTC window only after the real runner identity is known. Remain in Stage 8.1 until production evidence closes the gaps.
