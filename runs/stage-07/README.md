# Dawnproof · Stage 7 · Operation Autonomy — PARTIAL

Team Nullshift · WeMakeDevs Night Shift Hackathon 2026 · engineering handoff, 19 December 2026 UTC

## A. Executive summary

Dawnproof now has a bounded host entry for a supervised repair, independently checked candidate and separately authorized publication. Local tests exercise native Omega and synthetic effects. **No genuine autonomous Tirion repair was attempted or accepted.** No genuine candidate diff, session, usage, publication, hosted candidate verification or live Morning Report exists. Missing artifacts are intentional.

**Pre-publication follow-up:** First Light reproduced the original 187-test result and then passed 191 tests after four additional regressions. Grants now remain internal to the scheduler handoff, consumption requires a committed matching reservation, secondary seed throttles persist, and publication checks cancellation and expiry again after recording intent. These are local checks, not a production launch.

## B. Baseline and revision

[Pre-edit checks](baseline.txt) verified 142 tests, the web build, exact CI and quality evidence. On resumption local HEAD and a second remote head check still agreed on `5067df7d1ebb673ea3a305a2fecd9409adb03bd3`; the seed still pointed to `9fde94430f3e36207758b3e9e5d869bc6afd6564`. No tracked baseline discrepancy. Two pre-existing untracked files are outside this work. The historical 30-minute preflight, Groq diagnosis, prior Tirion authentication smoke test and owner-reported Vercel deployment are not new Stage 7 results.

## C. Implemented functionality

[Architecture and shift policy](architecture.md), [storage and pre-cutover procedure](storage-readiness.md), [worker contract](worker-contract.md), [publication](github-publication.md) and [verification](sonar-verification.md) describe the implementation. In particular, configurable storage is implemented but **not activated**. A new private v3 report, advisory status and digest manifest supplement the existing read-only v2 contract.

## D. Environment and containment

[Decision and exact setup requirements](execution-boundary.md) · [Node-only controls](containment-tests.json). No dedicated/remote machine. GitHub-hosted runners are plausible for credential-free checks but not a standalone trusted repair boundary. A disposable local Linux VM is the next no-hosted-compute-cost experiment, not an accepted environment. No provisioning. The `fileproviderd` write handle recurred; no existing database was migrated, reset or deleted.

## E. Native Omega integration

Omega core/SDK 1.4.0 drive the actual graph, scheduler decisions, tool journal, supervisor, checkpoints and recovery. Real native orchestration of a deterministic child is tested, not native supervision of live inference. No extra model-based agents were introduced.

## F. Genuine Tirion execution evidence

Zero launches. [Unsigned preview](repair-task.json) is derived from the real historical failure and diagnosis. It binds the proposed seed, workflow and immutable scope, not an authorization. Environment, private storage, supported sign-in, model entitlement, independent attestation and a single explicit human approval remain required. No live request or price is inferred.

## G. Candidate and independent verification

The deterministic fixture reproduced the original failure and passed strict compilation, three original assertions and six additional boundaries after its edit. The verifier binds protected bytes and diff, and rejects substitutions on recovery. No genuine candidate was produced. No patch has been promoted or merged.

## H. GitHub publication and hosted CI

Offline branch creation, optional draft, signed review boundary and GET reconciliation tested with synthetic transports. Main run `50330586959` passed for the baseline only. Seed failure `50025877050` is genuine historical evidence. The seed is a separate root; neither current workflow covers a candidate. Smallest proposed solution: a separate trusted, manually approved verifier on main accepting only a reconciled candidate SHA and branch, fetching that exact commit without persisted credentials, asserting HEAD and pinned tree, then running the unchanged seed checks. Require corresponding workflow/job/checkout receipt validation before permitting a hosted pass. No workflow edit or dispatch.

## I. SonarQube

Baseline main analysis `a7fb2d93-c2bc-4c61-8726-50e2ae08d332` gate OK, 12,215 ncloc, no open issues. No short branch or PR found. Tier unconfirmed. No main substitution or paid upgrade. The [collector](sonar-verification.md) requires positive candidate scope and checks supersession; a missing gate or unsupported scope remains unverified.

## J. Scheduler and authorization

A signed, one-attempt, seed-only policy is the only repair path in the persistent window driver. Store intent and reserve the full budget before work; no routine prompts inside that envelope. Monitor remains independent. No public launcher and no official night run. A synthetic six-hour schedule is not elapsed operating time.

## K. Crash recovery

[32 SIGKILL tests](recovery-tests.txt), including new diagnosis, repair-tampering, publication and status boundaries. Preserve ambiguous effects for review, never assume exactly-once. Genuine workload loss and provider-side reconciliation remain untested.

## L. Morning Report

Five private exports remain deterministic on replay: `morning-report.md`, `morning-report.json`, `dashboard.json`, `timeline.json`, `operations.jsonl`. Tests cover interruptions, unresolved incidents, distinct genuine vs simulated attempt accounting, validation, available usage, review-only publication policy and interrupted generation. No fabricated live example exported.

## M. Control center

`src/control-contract.ts` defines future intents and views. The owner writes `status.json` after the heartbeat commit; readers validate the file without touching SQLite. Stage 8 authentication, transport and authorization enforcement are intentionally not public. The approved visual frontend and Vercel configuration are untouched.

## N–P. Tests, security and publication inventory

[Complete check summary](tests.txt) · [security review](security-review.md) · [file inventory](publication-scope.txt). Uncommitted, not staged or pushed. The two pre-existing files are excluded. No hosted result certifies the new tree.

## Q. Reproduction commands

From the repository root with the existing project-local Node 26 on this Mac:

```sh
export PATH="$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin:$PATH"
npm run build && npm test --offline
node test/boundary-canary.mjs
node --test dist/test/boundary.test.js dist/test/control-contract.test.js dist/test/repair-policy.test.js dist/test/publication.test.js dist/test/candidate.test.js dist/test/status.test.js dist/test/storage.test.js
(cd apps/web && npm run typecheck && npm run lint && npm test --offline && npm run build && DAWNPROOF_RECORD=0 npm run qa)
git diff --check
```

Read-only network checks: `git ls-remote origin refs/heads/main refs/heads/demo/seeded-currency`, `tirion ci status --branch 5067df7d1ebb673ea3a305a2fecd9409adb03bd3 --json`, and `npm audit --audit-level=moderate --fetch-retries=0 --fetch-timeout=12000` separately in root and `apps/web`. No safe live command exists for the current host. Do not launch a monitor or migrate to demonstrate readiness.

## R–T. Blockers, decisions and next phase

The main blockers are storage ownership, absence of a measured runner, external teardown and provider transport, approved authentication, possible legacy task migration and missing hosted checks. Engineering defaults chosen without expanding authority: bind distinct signing roles; reject unconfirmed branch scope; reserve the full request ceiling rather than infer use; fail closed on interrupted intent; never upgrade an old attempt in place; keep live reports private and versioned. **Next: Stage 7 acceptance work before Stage 8.** Obtain owner decisions on storage and a credential-free VM experiment separately. Run all canaries before seeking inference approval. Only after a real local candidate, review publication, workflow and analysis support independently. No deployment or overnight approval implied.

## Acceptance matrix

Estimates below are engineering judgments of implementation plus proof against Stage 7 requirements, not measured percentages, elapsed work or an overall score. Previous = reconstructed pre-edit readiness. PASS is limited to the stated scope.

| Component | Previous → current | Evidence / remaining requirement | Status |
|---|---:|---|---|
| Baseline and frontend | 95% → 100% | Build, 187 backend, 7 web, 11 browser incl. 54 responsive checks | PASS |
| Private storage | 40% → 75% | Cold copy, pin and recovery tests; owner clearance and real cutover outstanding | BLOCKED |
| Worker isolation | 15% → 25% | Node-only checks; no measured Linux workload or provider/teardown proof | BLOCKED |
| Omega orchestration | 75% → 90% | Real graph/supervisor on stand-in; live receipt missing | PARTIAL |
| Task and authorization | 45% → 90% | Canonical v2 and signed policy tested; host issuer not deployed | PARTIAL |
| Genuine repair | 0% → 0% | No worker authorization or accepted environment | BLOCKED |
| Independent candidate checks | 60% → 85% | Protected paths, original and boundary tests on fixture; no genuine bytes | PARTIAL |
| Persistence and recovery | 75% → 90% | 32 synthetic hard stops; real host loss still unproven | PARTIAL |
| Candidate publication | 0% → 75% | Offline effects and reconciliation pass; no approved real write | PARTIAL |
| Hosted candidate CI and quality | 25% → 55% | Identity/rejection tests; actual checkout and candidate scan missing | NOT TESTED |
| Autonomous scheduler | 60% → 80% | Metered bounded path and blocked-state tests; no admitted run | PARTIAL |
| Morning Report | 75% → 90% | Five exports, v2/v3 tests; genuine report missing | PARTIAL |
| Stage 8 foundations | 20% → 100% | Typed contracts and atomic status tests only; no public control | PASS |
| Hosted main baseline | 100% → 100% | Exact baseline CI and Sonar receipts; not the working tree | PASS |
| Stage 7 changes hosted / official run | 0% → 0% | No publication or run authorized | NOT TESTED |
| **Stage 7** | — | Genuine isolated repair and independent operational proof outstanding | **PARTIAL** |
