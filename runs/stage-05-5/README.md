# Operation First Night — readiness checkpoint, December 18, 2026

**Prepared; neither live rehearsal has been run at this checkpoint.** The eight-hour rehearsal is not the final competition run. It is not permission to run inference, publish, merge, create a PR, initiate a scan or change settings. Keep the shared Mac's owner in control. Do not launch a second instance while the ledger is owned.

## Verified now

- Existing ignored Node v26.13.1 and npm 11.20.0 started. Strict TypeScript passed. Fresh [baseline](baseline.txt) 94/94, 15.706 s; [supervised corrections](sonar-tests.txt) 97/97, 17.586 s; [integrated suite](tests.txt) 108/108, 18.279 s. All original 18 SIGKILL cases passed. No reinstall, Homebrew, scanner, dependency, workflow or quality gate change.
- `git ls-remote` and local `HEAD`: `d97abf5d20e5b901201256f64fabd243b4a608cb`. The bounded main collector returned this SHA at 10:58:30.945 UTC, analysis `c53e0a79-3e7f-471f-b00d-7668da46abff`, 1,906 non-comment lines, two issues and `ERROR`. The hosted branch is **not** the uncommitted working tree. Next analysis of the published revision must confirm the rules and gate independently.
- Supervised correction and tests (local review copy: `sonar-fixes.patch`). S5850: only Dawnproof's own namespace is prefix-anchored; traversal, doubled slash, credential and long-identifier checks still apply everywhere. S8786: one forward scan for identifier assignments, preserving the two-character minimum and digit-suffix behavior. ANSI stripping, line bounds, typed-only output and repository checks remain. Regression cases include 3,000 maximum-length near misses. No finding was suppressed. This is supervised Tirion engineering, not an autonomous runtime attempt.
- [Operator smoke evidence](terminal-smoke.json) comes from the three original stored runs, plus separately attributed build/report observations; it is not a shell transcript. No replay of the fixture was needed. The [reprojected report](reprojected-monitor.md) and [dashboard source](reprojected-monitor.json) use the same `dec18-monitor-test` observation, not another poll: **0 new, 2 existing unresolved, 2 repeat sightings, 2 duplicate operations suppressed, 2 pending decisions**. Fixture work is synthetic.

## Launch only after the corresponding approval

Use Terminal.app from the repository root. The existing binary is invoked by absolute path. `env -i` avoids passing shell tokens or unrelated configuration. Public GETs only: `sudeepreddygowni/dawnproof` main and `sudeepreddygowni_dawnproof` main. A single native scheduler owner uses time-bounded GitHub/Sonar GETs, synchronous SQLite, Omega checkpoints and journal. A red quality gate is a successful observation, not a transport failure. Hosted evidence never verifies local edits.

Build before the session, not while a monitor owns the ledger:

```bash
cd "$HOME/Documents/dawnproof" || exit 1
export PATH="$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin:$PATH"
npm run build --offline --cache .npm
```

**A. Real-time preflight — requires separate approval.** Start immediately on first launch, end exactly 30 minutes after that persisted start. Six slots five minutes apart. 90 total API attempts, 20 new incidents, concurrency one, zero diagnoses, model requests and repair attempts. Do not inject a clock or interrupt deliberately. Check all six observations, heartbeat continuity, checkpoint IDs, counters, queue and exports before authorizing B.

```bash
/usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin /usr/bin/caffeinate -is "$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin/node" dist/src/night.js continuous preflight-2026-12-18
```

**B. First Night — requires explicit machine-owner and overnight approval after A.** Launch shortly before 23:00 IST. December 18, 23:00 to December 19, 07:00 IST (17:30–01:30 UTC). Exactly 32 possible starts at 15-minute intervals; last slot 06:45 IST. 480 API attempts, 20 new incidents, concurrency one, zero diagnoses, model requests and repairs. No automatic extension. An early launch waits locally; active-window evidence excludes the pre-start wait. A launch after the end does not collect evidence retroactively.

```bash
/usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin /usr/bin/caffeinate -is "$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin/node" dist/src/night.js continuous first-night-2026-12-18
```

Custom library/CLI syntax: `continuous <id> <start-with-offset> <end-with-offset> <interval-minutes>`; times must match Asia/Kolkata, at most eight hours, whole intervals of at least five minutes and at most 480 attempts. The two preset IDs cannot be overridden. A custom configuration is not authorization. A reused ID must match its saved policy; never delete state to obtain fresh budgets.

## Power, lifetime and storage

The readiness snapshot found 38 GiB available, 156 KiB in the existing night state folder, AC connected, 26% battery charging, 1-minute system idle sleep and 10-minute display sleep. Recheck `df -h .` and `pmset -g batt` before launch. Hosted reads worked now; future Wi-Fi availability is not guaranteed. The offline 32-slot fixture used approximately 0.34 MB ledger, 0.52 MB journal and 0.97 MB exports. Allow at least 100 MB free as a practical buffer, not a hard upper bound: API volume, issues, journal and temporary transaction files vary.

Keep AC connected, lid open, ventilation clear, Wi-Fi available and Terminal running in the foreground. Lock the screen if desired; display sleep is fine. Do not close the tab, log out, reboot, install updates, suspend or change the checkout. The installed `caffeinate` manual documents `-i` for idle sleep and `-s` for system sleep on AC, scoped to the launched utility. Neither defeats lid closure, power loss or OS shutdown. No persistent power change or service is required.

**Safe stop:** press Ctrl-C once in that Terminal and wait for the terminal summary. SIGTERM to the exact Node process is also handled. A graceful stop ends that ID with `shutdown`; an unexpected kill leaves an incomplete run. Restart only by the identical command before its original deadline. Completed IDs regenerate exports without new polls. Do not force-kill to demonstrate recovery during either rehearsal. An interrupted read may repeat within budget, never a refunded request or a fabricated heartbeat.

## Evidence contract

Private state lives in `.omega/dawnproof/night/{night,tools}.sqlite`. At terminal completion the command writes individually atomic, private files in `.omega/dawnproof/night/report-<id>/`: `morning-report.json`, `morning-report.md`, `dashboard.json`, `timeline.json`, `operations.jsonl`. The last contains actual heartbeat samples; detailed HTTP failure, cooldown, scheduling, recovery and checkpoint events are in the timeline. An interrupted export can be regenerated from the saved ID. Do not share raw databases. Review the sanitized projection before any export to Git.

`dawnproof.morning.v2` retains the legacy fields and adds continuity, heartbeat, revision, incident history and activity counts. `unattended: null` for continuous monitors means human activity is not attested. Wall elapsed time is session time, not proof of uninterrupted execution. Samples use wall time, process-relative monotonic time and an opaque per-start UUID. The active estimate sums only contiguous intervals inside the configured window, using the lesser clock delta. Process changes, gaps above 70 seconds and clock discrepancies above two seconds break segments. This cannot distinguish every short suspension or prove the cause of a gap. No sample is backfilled. The scheduler skips expired starts rather than issuing a burst. Delays beyond the 90-second slot tolerance and provider cooldowns can reduce poll count.

The report carries prior unresolved decisions without consuming new-incident budgets. A stable Sonar issue is grouped across analyses by hashed provider key. Disappearance from a complete current scan prompts confirmation; an outage does not count as disappearance. No issue is called repaired from absence. An independently confirmed later passing attempt of the **same** workflow/run/SHA can close its failed CI decision with a receipt. No Sonar closure is asserted without independent supporting evidence. Historical v1 duplicate receipts are joined back to their original discovery; the old ledger and evidence are preserved.

## Publication and runner gates

Use the 105-path local `publication-scope.txt` for review, not blanket staging. The path inventory itself is a local review aid. Treat Stage 4 seed snapshots as runtime inputs. Keep Stage 4.1/4.2 negative controls separate from successful evidence. Stage 5 includes the collector/scheduler/report sources and offline tests; Stage 5.5 adds supervised corrections, continuous operation, carry-forward, documentation and sanitized receipts. Keep the exact review-only `.patch` outside the commit; the production edits and tests themselves go in Git. Recheck staged whitespace, names, evidence sensitivity and author/committer before a separate approved commit. A push needs a separate decision and a fresh remote-head check. After publication, require the new SHA in fresh CI and Sonar receipts. Do not extrapolate from the old hosted results.

The shared Mac is not an approved repair environment. A dedicated Linux or isolated remote runner needs an independently verified minimal readable filesystem, default-deny egress with supported provider transport, isolated authentication, external process-tree deadline and descendant cleanup after supervisor loss, native Omega/Tirion compatibility, and reproducible negative controls. No infrastructure investigation or provisioning is needed to run this read-only monitor.
