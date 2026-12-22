# Omega execution and recovery · Daybreak

Published `@future-agi/omega-core` and `omega-sdk` 1.4.0. Verified declarations: Core `workflow.d.ts` (runner, cumulative limits, awaited hooks, run/resume), `durable-task.d.ts` (schedule plan), `subagents.d.ts` (start/wait/cancel). See the [checkpoint cookbook](https://docs.futureagi.com/docs/omega/cookbook/39-crash-safe-workflow/) and [CLI supervision cookbook](https://docs.futureagi.com/docs/omega/cookbook/52-supervise-cli-subagents/). No new framework or SDK upgrade.

```text
persistent Node host → native due plan → one SQLite-owned poll
input → head → hosted → quality → discover (head recheck, dedup)
      → repair policy (no worker in monitor) → guardian
      → Watchtower agent → Diagnostician agent → output
      → durable completion → Reporter → validated private exports
```

- [Scheduler](../../src/scheduler.ts): Omega plans the next epoch; Node owns sleeping, monotonic deadline, heartbeat, cooldown and abort. A missed slot is not replayed. Request reservations precede transport. Recovery can repeat unfinished reads, not refund them.
- [Night graph](../../src/night-workflow.ts): `defineWorkflow`, SDK tools in `ToolRegistry`, two `agentStep`s in a real `OmegaRuntime`/`ProviderRegistry`, output step and `AgentWorkflowRunner`. New local continuous monitor polls persist graph choice before work. Legacy interrupted polls, connected pilots, fixtures and live repair retain `night-v1`. The new `night-patrol-v2` graph caps cumulative supersteps at its node count. The SQLite tool journal is per generation, not an exactly-once service.
- [Contract](../../src/patrol.ts): Watchtower selects timely CI and quality receipts for the same head; compares consecutive bound scans, hashes finding identities, counts persistent/security/reliability issues. Shift, epoch, repository, revision, run, analysis, source, failed metrics and zero repair/inference authority travel as JSON through Omega node output. Diagnostician requires exact agreement with persisted evidence before it routes review, refresh or abstention. Security review takes priority. Co-occurrence is not causation. Missing measurements remain null. The reporter recomputes the decision. These are deterministic local policy providers, **not LLM calls**, not an open-ended model handoff, and not proof of organizer eligibility. A policy decision is not a paid diagnosis. Separate [Watchtower workflows](../../src/watchtower.ts) handle scoped discovery and explicitly authorized model diagnosis.
- Synchronous `onCheckpoint` persists the frontier, workflow identity and step receipt IDs. Recovery verifies fingerprint, input, ordered completed nodes and next node before native `resume`. Timeline `patrol.*` records committed policy steps, not every attempted invocation. Completed polls release full snapshots. `omega.resume` records intent; check completed recovered epochs separately.
- [Repair](../../src/repair/engine.ts) is a separate gated graph. Native [SubagentSupervisor](../../src/repair/worker.ts) owns the bounded CLI lifecycle if admitted. Ambiguous launches stay quarantined. [Verifier](../../src/verification.ts) never accepts branch results as candidate evidence. [Reporter](../../src/reporter.ts) is deterministic post-processing, not another model. There has been no genuine repair in this operation.

## Recording the recovery test

From the built checkout, Node 26: `node --test --test-name-pattern='committed Watchtower' dist/test/continuous.test.js`. This kills only the new synthetic child at `watchtower.committed`, checks SIGKILL and the saved frontier, restarts with the same ID, then checks **one resume, six intake and six triage receipts, twelve synthetic API reservations and five reproducible exports**. No live APIs or accelerated clock claimed as elapsed time. Also see [the earlier before/after ID record](../operation-first-light/recovery-demonstration.md). Record separately from any qualifying window.
