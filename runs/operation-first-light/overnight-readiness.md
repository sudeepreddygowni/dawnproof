# First Light · overnight owner decision | 21 December 2026 UTC

**NO GO for both modes. No official execution authorized, scheduled or started.** No network preflight or real-ledger access for this runbook. The [separate recovery drill](recovery-demonstration.md) took seconds and used synthetic state. It is not overnight evidence.

| Owner decision | Available path | What it would establish |
|---|---|---|
| **A · Read-only monitoring** | Local foreground `continuous` after the gates below. A connected runner is a separate deployment and approval, not a fallback. | Real, timestamped public GitHub and Sonar observations on Omega. **Not proof of a qualifying AI agent team.** |
| **B · Agent operation with bounded repair** | **No launchable owner command.** Requires independently verified infrastructure, a different explicit authorization and proof of agent participation. | At most one supervised, narrowly scoped **seeded** attempt in the current implementation. Not general autonomous repair or six hours of agents. |

## What Night Shift requires

Organizer pages reviewed 21 December: [numbered rules](https://www.wemakedevs.org/hackathons/nightshift/rules), [schedule](https://www.wemakedevs.org/hackathons/nightshift/schedule), [challenge, judging and FAQ](https://www.wemakedevs.org/hackathons/nightshift), [organizer walkthrough §§3, 5–6](https://www.wemakedevs.org/blogs/how-to-build-agents-that-pick-up-after-a-crash). Recheck before committing to a window or submission.

- **Event:** 17 December 2026 00:01 through 23 December 2026 23:59 IST (16 December 18:31 through 23 December 18:29 UTC). 23 December 17:59 IST is the mathematical last six-hour start, with **no** submission margin. Finish earlier. Each participant registers, one team per person, solo or up to four. Use authorized personal resources; no employer data or secrets. Planning may precede the event; verify event-time creation of the repository, code, agents and SonarQube project. No recycled project, fabricated logs or staged success.
- **Tools and time:** Tirion must be the primary coding tool; disclose others in the README. Agents must run on Omega. The FAQ says “Start your agents and don't touch them for at least 6 hours in a row during the hackathon. Your log should show the timestamps.” Even answering a question is intervention. Keep the restart drill separate. Do not splice intervals, count pre-start waiting, or substitute scheduled duration, a mock clock or uptime alone for actual work.
- **Eligibility gap:** the walkthrough explicitly advises at least two agents; the numbered rules do not specify a count. The [Night graph](../../src/night-workflow.ts) runs real Omega tool steps with `agents: []`, not two AI agents. A reporter, role label, heartbeat or dashboard does not change that. No explicit rule requires paid inference, live repair, publication or merge. Seek organizer clarification or demonstrate at least two actual Omega agents with distinct work, handoffs and outputs under a separately reviewed policy. Read-only agent work could be appropriate; the present deterministic monitor is not that demonstration.
- **Submission:** public GitHub repo with open-source license, agent descriptions and reproducible instructions; SonarQube Cloud project link with the unchanged event gate passing on the matching `main`; sanitized timestamped six-hour log; ≤3-minute working video showing Tirion building, agents operating, gate, continuous run and actual checkpoint stop/restart; feedback on both tools and submission through WeMakeDevs. These are outstanding evidence requirements, not authorization to publish. This written drill is not that video.

## Gates before either mode

1. **Stop at storage now.** [Current audit](critical-path.md): two samples found File Provider write handles on Night and Repair despite seven passing diagnostics. The pending v1 prelaunch attempt and workspace remain. Neither a quiet process listing nor a passing DB check proves quiescence. Follow the [cold-state procedure](../stage-07-1/storage.md) only with maintenance approval: establish stopped writers and sync, preserve all namespaces, workspace, histories, decisions and sidecars for reconciliation, take verified independent cold backups, seal legacy material and require a reviewed compatible transition. Verify integrity, identities, hashes, counters and reports before installing the checkout guard and identity pin for a canonical unsynced external root. Require owner-only directories 0700 and files 0600, no links or unexplained handles. No daemon killing, copying live SQLite, deleting journals, empty replacement state, fresh attempt bypass or lock override.
2. **Freeze a trusted host and build.** Resolve [runtime provenance](../operation-activation/execution.md); default Homebrew Node failed locally, bundled Node 26.13.1 ran the parser and drill, not a trust attestation. Require reviewed Node 26, matching dependencies and frozen revision, `npm run build` and `npm test --offline` passed beforehand on approved scratch. Record HEAD, changes and build hashes. Recheck `df -h`, `pmset -g batt` on Mac, AC power, open lid, free-space reserve, clock/zone, network and no sleep, updates, logout, competing checkout or rebuild. The foreground host does the work, not a browser or Vercel.
3. **Obtain specific human and machine-owner approval** for mode, host, exact revision, target, state, one owner, fresh ID, absolute dates, cadence, read budget, attendance, stop/recovery policy and any process-scoped sleep assertion. Check access, service health, rate limits and outstanding cooldowns within an approved preflight budget. No suspect credentials. For a new ID verify no prior intent. If any control is unknown, hold. No automatic restart, cloud failover, permanent power change, paid request, deployment or remote write implied.

## A · Local foreground monitor, only after clearance

Checked [dispatch](../../src/night.ts) and current compiled dispatch, [parser](../../src/continuous.ts), [sources](../../src/night-sources.ts) and [scheduler](../../src/scheduler.ts). Only the **pure compiled parser** was exercised: it accepted `first-light-example-a 2026-12-21T23:00:00+05:30 2026-12-22T05:00:00+05:30 15` (17:30–23:30 UTC on 21 December), rejected a four-minute cadence, an eight-hour-plus-one-second duration and a conflicting UTC offset. **Illustration, not a reservation.** Replace the whole tuple with an approved future window. Do not use old presets. Use a non-secret ID matching `^[a-z][a-z0-9-]{0,47}$` (not `sk-`, `secret-` or `token-` prefixes), explicit ISO seconds with `+05:30`, `Asia/Kolkata`, end exclusive.

- The six-hour profile is 21,600,000 ms, concurrency 1, 15-minute intervals, **24 possible starts** (last 04:45 IST in the example), **360 GET reservations total**, **20 new incidents**, **0 diagnoses, model requests, repairs and remote writes**. Public `sudeepreddygowni/dawnproof` `main`, GitHub Actions and SonarQube Cloud `sudeepreddygowni_dawnproof`; head is observed and rechecked, not frozen. No model key, Neon, sign-in, pairing or PAT needed. `monitor` alone is one poll (180-second limit, 24 API reservations), not a shift. No `start`, `stop`, `status` or `resume` Night subcommand.
- Attempts including pagination and retries are charged **before** dispatch; reservations are not responses or guaranteed per-poll allocations. API or incident exhaustion may end early. Cooldowns, recovery, sleep and lateness can lose slots; no burst catch-up. Custom parser permits at most eight hours, integer intervals ≥5 minutes no longer than the window, API cap `min(480, 15 × ceil(duration / interval))`. An exact six-hour window can measure short. A buffer needs **new** bounds and budget approval, never an automatic extension.

From the reviewed checkout root, set `NODE` to the absolute trusted executable, `DAWNPROOF_STATE_ROOT` to the verified pin target, and `ID`, `START`, `END` privately. Confirm `git rev-parse HEAD`, `git status --short`, `"$NODE" --version`, guard `.omega/dawnproof/external-state/pin`, ledger identities and exclusive ownership. Just before the approved start, **once**, in the owning Mac Terminal:

```bash
umask 077
ROOT="${DAWNPROOF_STATE_ROOT:?verified external state required}"
/usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin DAWNPROOF_STATE_ROOT="${ROOT:?}" \
  /usr/bin/caffeinate -is "${NODE:?}" dist/src/night.js continuous "${ID:?}" "${START:?}" "${END:?}" 15
```

Leave it open. For an approved passive check only, in another Terminal with the same root, `NODE`, `ROOT` and `ID`, read the [advisory projection](../../src/status.ts), not SQLite:

```bash
/usr/bin/env -i PATH=/usr/bin:/bin "${NODE:?}" --input-type=module -e '
  import { readStatus } from "./dist/src/status.js";
  console.log(readStatus(process.argv[1], process.argv[2]) ?? "unknown");
' "${ROOT:?}/night" "${ID:?}"
```

[Heartbeats](../../src/heartbeat.ts) target 60 seconds. Check heartbeat age **and** collection age, next slot, blockers and remaining limits. `live_repair_disabled` is expected. Missing, malformed, wrong-ID, future or >120-second-old status is **unknown**, not permission to relaunch. For a qualifying attempt do not interact with agents. Safety overrides qualification: record interruptions and exclude touched intervals.

**Stop and recover.** Ctrl-C once in the owning Terminal or SIGTERM to the verified Node owner; wait for exit and summary. `shutdown` is terminal, not pause. Never deliberately crash the official run. Only after confirmed nonterminal interruption, confirmed former owner exit, ledger reconciliation, valid approval and remaining time, reissue the identical command with unchanged ID, dates, interval, root and build. An unfinished GET may repeat without refund; a resumed poll can occupy a slot. No new ID, deadline extension or fabricated heartbeats. On expiry or uncertainty preserve evidence and hold. A confirmed terminal replay can rewrite exports without polling; preserve partial files and seek rewrite approval first.

**After exit and ledger release**, inspect privately. `report` opens the store but does not schedule; do not run it to probe liveness.

```bash
/usr/bin/env -i PATH=/usr/bin:/bin DAWNPROOF_STATE_ROOT="${ROOT:?}" "${NODE:?}" dist/src/night.js report "${ID:?}" markdown
/usr/bin/env -i PATH=/usr/bin:/bin DAWNPROOF_STATE_ROOT="${ROOT:?}" "${NODE:?}" dist/src/night.js report "${ID:?}" json
( cd "${ROOT:?}/night/report-${ID:?}" && /usr/bin/shasum -a 256 morning-report.md morning-report.json dashboard.json timeline.json operations.jsonl )
```

Keep the five hashes separately. Files are replaced individually; no sixth manifest is persisted. Neither terminal status nor [manifest shape](../../src/control-contract.ts) proves completeness. Reconcile all five against the same ledger rendering: ID, schema, terminal reason, Markdown, full JSON, dashboard without timeline/heartbeats, split timeline and JSONL beats. Preserve actual UTC bounds, `observedActiveMs`, **`longestSegmentMs`**, sample gaps, restarts, completed/missed slots, failures, reservations vs responses, cooldowns, checkpoints, observed SHAs, workflow runs/attempts, matching analysis IDs and gate results. Record zero findings honestly; missing checks are unknown. Carry unresolved incidents forward with evidence and next action. Do not claim six continuous hours below 21,600,000 ms in one untouched segment. Keep ledgers, raw reports, sessions, paths and credentials private; share only separately approved, reviewed evidence.

### Connected delivery is a different control path

Do not substitute web scheduling for the command above. The [runner](../../src/runner.ts) accepts monitoring only and [connected state](../../src/state-path.ts) must be independently proven private: the inspected resolver treats `connected-*` separately from the legacy external pin. Require restricted pooled TLS, reviewed deployment, owner OAuth and target validation, isolated state, then separately approved **idle** pairing via hidden stdin. Verify the exact workspace, target and runner UUID, heartbeat and revocation. Keep monitoring disabled. `--restart-idle RUNNER_ID` needs a fresh rotated code and **no** monitoring grant; it cannot resume a lease.

Only after new [pilot approval](../stage-08-1/verification.md), rotate the registration and use the reviewed `/setup` hosted runner flow with pairing and monitoring enabled on both sides, fresh process, matching UTC epoch-ms `DAWNPROOF_WINDOW` on the runner and console schedule. Proposed pilot: **five minutes, one slot, 15 provider requests, 10 incidents**; control calls separate. The runner ceiling of six hours, 360 requests and 50 incidents (10 by default) is **not** pilot permission. Cancel before ACK; after ACK request stop, check heartbeat/exit and lease state, never replay ACK or pairing. Reconcile an interrupted acknowledged shift rather than redispatch. Verify private report downloads, tenant denial and matching evidence, then revoke and disable temporary flags. No pilot or production switch change here.

## B · Repair-capable operation: hold, no CLI workaround

The [admission API](../../src/boundary.ts) is `runAutonomous(config, proof, runner, signal)`, not a Night CLI flag. `repair live` supplies no grant. Neither a dashboard intent, stored task nor model response authorizes execution. [Containment failed](../operation-nightfall/containment.md). Before reconsideration:

1. Require an approved dedicated or isolated Linux host, measured image/policy/workload, private pinned state, independent teardown even on controller loss, and all 22 positive control receipts. Require distinct trusted operator and attestor signatures; boundary evidence ≤1 hour old and valid through the deadline. Verify entitlement, credential isolation and explicit provider, cost, API and time ceilings. No unattended fallback.
2. [Current policy](../../src/repair/task.ts) binds only the historical `demo/seeded-currency` failure, not a new `main` incident. [Recheck](../../src/night-repair.ts) exact failed run `50025877050`, attempt 1, job, workflow, revision and head with ≤60-second freshness, including through execution. No new seed. One signed shift, runtime ≤6 hours, zero diagnoses, **one attempt**, ≤6 model requests, ≤180 seconds to deadline, only `src/currency.ts`, ≤2 changed lines. Require committed reservation before the single-use grant. These limits are not approvals or a six-hour worker grant.
3. Reproduce first; supervise once, tear down, then independently verify actual changed bytes, unchanged protected files and tests, strict compile, original assertion and boundary cases. On cancellation or loss, reconcile recorded evidence only; quarantine uncertain writers, never relaunch to obtain a receipt. Stop at local human review. No automatic push, PR, merge or remote verification. This seeded path does not close the event's agent-team or continuous-time evidence gap.
