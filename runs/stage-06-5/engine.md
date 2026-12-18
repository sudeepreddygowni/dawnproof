# Stage 6.5 · Engine acceptance (offline)

Node 26.13.1, npm 11.20.0. `npm ls @future-agi/omega-core @future-agi/omega-sdk --offline` resolved both published packages to **1.4.0**. Run from the repository root with the project Node on `PATH`:

```sh
npm run build
node --test dist/test/{scheduler,reporter,continuous,carry-forward}.test.js
node --test --test-name-pattern='SIGKILL .*reconcile without a duplicate worker' dist/test/repair.test.js
```

Build passed; **37/37 engine tests and 8/8 existing repair crash cases passed**. The tests use random disposable namespaces, synthetic provider responses and simulated window clocks, except for actual process kills, local fixture execution and a real cancellation timer. No private run was opened, no live repair or inference was launched, and no provider was queried.

## Omega

| Criterion | Offline result and evidence |
| --- | --- |
| Native graph and schedule | **Pass.** Installed `omega-sdk/dist/index.d.ts:2` re-exports `tool`; core `dist/framework.d.ts:1887–1949` declares tools, workflow and step builders. `dist/durable-task.d.ts:337–379,751` declares interval planning. [Scheduler](../../src/scheduler.ts) uses the plan's due state and epoch; the [poll graph](../../src/night-workflow.ts) executes input → head → hosted → quality → discover → repair policy → guardian → summary through `AgentWorkflowRunner`, not a host imitation. |
| Checkpoints and recovery | **Pass.** Core `dist/workflow.d.ts:339–359,426–432,469–492,685–700`, `dist/workflow-graph-fingerprint.d.ts:3` and `dist/sqlite.d.ts:267–277` cover sync callbacks, run/resume, fingerprint and journal. Each accepted checkpoint is committed synchronously. Recovery checks input, graph and integer completed/next frontier. [Scheduler tests](../../test/scheduler.test.ts) reject an invalid frontier, preserve the epoch and committed receipts across SIGKILL, and record 216 checkpoints over 24 synthetic dry polls. |
| Supervision and ambiguous effects | **Pass for fixture only.** Core `dist/subagents.d.ts:338–375` supplies `SubagentSupervisor` and shell profiles. [Worker](../../src/repair/worker.ts), [engine](../../src/repair/engine.ts), [ledger](../../src/repair/ledger.ts) and [crash cases](../../test/repair.test.ts): interrupted creation or claim without receipt is quarantined. Kills at running/modified leave one start; receipt/collection/verification resume without a second worker. The night graph uses a new journal generation per recovery; receipts and the repair claim, not a journal replay promise, guard effects. |

## Scheduler

| Criterion | Offline result and evidence |
| --- | --- |
| Single owner and bounded work | **Pass.** [Night store](../../src/night-state.ts) uses an exclusive SQLite owner and full synchronous writes. [Scheduler tests](../../test/scheduler.test.ts) cover contention, policy changes, incident/API limits, the blocked live-mode branch and one-shot restart. A GET is charged before dispatch: SIGKILL during a read costs three reservations rather than two on recovery; no refund or automatic writer relaunch. |
| Deadline, cancellation and missed slots | **Pass.** [Continuous tests](../../test/continuous.test.ts) cover the unchanged 32-slot preset, late wake, backward clock, monotonic expiry within a poll, cancellation before start and after a hosted receipt. Deadline checks guard graph stages and transport dispatch, separately from API exhaustion. After SIGKILL the unfinished epoch uses the current slot rather than triggering a second poll immediately: five completions, one missed slot, ten reservations. No heartbeat backfill. |
| Provider cooldown | **Pass.** [Meter](../../src/scheduler.ts) persists a throttle response and cooldown together; [workflow](../../src/night-workflow.ts) retains body-only throttles on either head read. [Tests](../../test/scheduler.test.ts) cover quota exhaustion on 200/304 across all drives, no false 304 failure, separate Sonar header handling, and SIGKILL after 429 with another run ID before reset. The shared monitor ledger retains the active hold; continuous polling conservatively pauses all collections. |

## Morning Report

| Criterion | Offline result and evidence |
| --- | --- |
| Terminal snapshots and regeneration | **Pass.** [Exporter](../../src/continuous.ts) rejects incomplete runs. [Continuous tests](../../test/continuous.test.ts) compare all five private files against an independent ledger read, delete one and regenerate byte-for-byte without work: `morning-report.json`, `morning-report.md`, `dashboard.json`, `timeline.json`, `operations.jsonl`. Cases include green CI/gate, failed CI/gate, outage, rate limit, SIGKILL plus recovery, cancellation and runtime expiry. A forced rename failure leaves the terminal ledger reusable. Dashboard omits timeline and heartbeats; use the full `dawnproof.morning.v2` report for both. |
| Honest status and decisions | **Pass.** [Reporter tests](../../test/reporter.test.ts) deny a completed verdict to an empty or interrupted terminal monitor. [Carry-forward tests](../../test/carry-forward.test.ts) distinguish newly discovered, repeated, absent and evidence-resolved items. A resumed older ID reconciles intervening decisions and resolutions before another save; SIGKILL after reconciliation preserves the queue. A scan older than discovery cannot prove absence. Neither absence nor a green branch verifies a candidate. |

**Limits:** These are cooperative in-process deadlines, local SQLite ownership and individually atomic file renames, not whole-process-tree containment, distributed leases, exactly-once external effects or an atomic five-file transaction. An interrupted read may repeat within budget. No live feed, unattended uptime, remote verification, publication, or genuine Tirion repair is demonstrated. Terminal replay uses the identical window and free ledger; it is not a concurrent reader.
