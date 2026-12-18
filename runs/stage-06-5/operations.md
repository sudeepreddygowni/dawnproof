# First Night · operational handover — 18 December 2026

**BLOCKED for launch.** This is the read-only rehearsal, not six hours of AI repair. No approval inferred from preflight. Obtain explicit user **and** machine-owner permission for the exact window, public GETs, local persistence and process-scoped `caffeinate -is`. No permanent power changes. No worker has been launched for this window.

## Readiness snapshot

- Compiled `monitoringWindow` and `validateWindow` returned `first-night-2026-12-18`, `Asia/Kolkata`, 18 Dec 23:00 through 19 Dec 07:00 IST (17:30–01:30 UTC), 900,000 ms intervals, 28,800,000 ms maximum, 32 possible starts, last 06:45. Concurrency one, 480 attempts including retries and 304s, 20 new incidents, zero models, diagnoses, repairs or remote writes. No preset changes. Ordinary complete collection: 8 GitHub plus 5 Sonar calls, so about 416 attempts with 64 spare; 32 GitHub reads/hour before retries, pagination or shared-IP traffic. Not a guarantee of capacity.
- Node 26.13.1, npm 11.20.0, compiled CLI and `/usr/bin/caffeinate` present. 30 GiB free at inspection. **Battery discharging (20%, later 9% at 15:43 UTC), not AC.** No matching running Node night worker seen. The private night directory was mode 0700, database files 0600. No First Night export directory observed. That alone cannot establish absence of persisted intent.
- `lsof` reported macOS `fileproviderd` with a write handle on `night.sqlite`. This is not evidence of a second scheduler, but exclusive ownership and freedom from sync interference have not been established. Do not assume the ledger is safe or shared with nobody. Have the owner verify storage is local, private and not being synced or replaced. Do not kill the daemon, change sync settings, copy the active ledger or bypass the SQLite lock. No concurrent ledger query was used.
- Both public APIs answered the separate [bounded read](hosted.json) at 14:54 UTC. That is not launch-time availability. Recheck immediately before the window, including any active cooldown, other writers and private report destination. Use a stable network, lid open, AC connected and one foreground Terminal. Close browsers running animation, stop QA and freeze the checkout. Display sleep is fine. Do not update, suspend or log out. If these prerequisites cannot be established, do not start.

## Commands (not authorization)

From the repository root in Terminal, before starting, with no active worker:

```bash
export PATH="$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin:$PATH"
node --version && npm --version && npm run build --offline --cache .npm
df -h .
pmset -g batt
TZ=Asia/Kolkata date
ls -ld .omega/dawnproof/night .omega/dawnproof/night/{night,tools}.sqlite
lsof .omega/dawnproof/night/{night,tools}.sqlite
```

Review results, not just exit codes. The owner must reconcile any previous incomplete intent. Do not use a second app process to inspect a held ledger. Immediately before 23:00 IST, only after all checks and approvals, run this exact foreground command. It intentionally passes no inherited provider credentials:

```bash
/usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin /usr/bin/caffeinate -is "$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin/node" dist/src/night.js continuous first-night-2026-12-18
```

**Recovery uses the identical command above**, same checkout, same ID and policy, only after confirming the old owner has exited and permission remains valid. Never create another ID to recover budgets. An interrupted read may repeat but remains charged. A late restart does not extend the window or backfill samples. Press Ctrl+C once for graceful cancellation and wait for the summary. SIGTERM to the exact Node process is also handled. `shutdown` is terminal, not a pause. A terminal replay regenerates the five exports without another poll. If authorization has expired, do not resume an incomplete ID. For a known terminal ID with a free ledger, inspect without scheduling:

```bash
"$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin/node" dist/src/night.js report first-night-2026-12-18 markdown
```

Terminal destination: `.omega/dawnproof/night/report-first-night-2026-12-18/`. Keep `morning-report.md`, `morning-report.json`, `dashboard.json`, `timeline.json`, `operations.jsonl` private until reviewed. Inspect stop reason, wall/active/longest durations, missed operations, cooldowns, incidents, decisions, API reservations and all five files. The command and policy were checked against the actual CLI, compiled parser and recovery tests, **not** executed as an eight-hour run.

## Local status decision

Keep the ledger single-owner and the public frontend snapshot-only. A potential local status file is an allowlisted projection *after* a committed heartbeat: run ID, state, sample time, last completed/next slot, remaining budgets, enumerated blockers and collection age. Only the scheduler owner could write it, as a 0600 sibling temporary file in a private 0700 directory followed by same-filesystem rename. Never include process UUIDs, tool arguments, paths or raw failures. A reader would need to reject stale, malformed or mismatched data and never control work. No implementation until crash, disk-full, reader race and privacy tests prove the status writer cannot affect heartbeat durability; no live listener, SQLite reader or Vercel poller added.
