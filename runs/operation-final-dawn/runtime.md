# Final Dawn · independent monitor

**Engine `338d712b4a00e95558ff0a5b24b0a189ceabc62e`** on `review/first-light`. Documentation-only revisions are not runtime revisions. No command grants permission. The original installation is initialized: **skip staging and init**. Verify the [three bootstrap hashes and seal](slack.md), run `check`, then choose exactly one launch path. A Slack configuration test neither starts nor approves a shift.

## Reproduce the build

On the original Mac, from a reviewed checkout at the exact engine revision, using the verified Node 26.13.1 binary. **Already staged here; do not repeat.** `node install-runtime.mjs stage "$(git rev-parse HEAD)"` reads Git blobs, not the working files. It requires the existing private parent and creates a new version, never reuses one. It verifies regular-file modes, names, object IDs, installer bytes, npm registry and integrity fields and the pinned executable. The staged 125 files include the engine, tests, three reviewed seed artifacts and build metadata, not `.git`, `.omega`, web configuration, SQLite or legacy workspace contents. This is not a repair sandbox.

In a new empty version directory only, install from the lock with a clean environment, trusted npm 11.20.0 CLI and verified cache. `npm ci` removes existing dependencies, so do not run it in an existing installation. These are the production build steps, not a launch:

```sh
umask 077
test ! -e node_modules && test ! -e .npmrc && /usr/bin/env -i PATH=/usr/bin:/bin HOME="$PWD" ../node-26.13.1 /opt/homebrew/lib/node_modules/npm/bin/npm-cli.js ci --offline --ignore-scripts --no-audit --no-fund --cache "${CACHE:?absolute npm cache}" --userconfig=/dev/null --globalconfig="$PWD/no-global-npmrc"
/usr/bin/env -i PATH=/usr/bin:/bin ../node-26.13.1 node_modules/typescript/bin/tsc -p tsconfig.json
```

Stop on any failure. Use the [bootstrap hashes and seal check](slack.md#2--verify-the-local-release-no-credential-yet) before **any** invocation. The seal covers sources, dependencies including supported internal command links, and compiled output. It is a local integrity comparison, not a signature or protection against an administrator. Never update the expected seal from a changed installation. Do not build, install, or run legacy CLI commands in the sealed directory.

## State approval only

First confirm the private parent and future `monitor-v1/` are outside **all** sync clients, backup policy is approved, no competing launchers or writers, ample local space and no unexplained ACLs or links. No change to iCloud. This is a separate public-repository read-only history; it cannot execute worker grants, resume older shifts, import a candidate, publish or mark an older issue resolved. Preserve the old pending v1 worker and workspace in quarantine. Do not migrate, modify, retry or substitute that history. Never use `DAWNPROOF_STATE_ROOT` with this entry point.

Use the directory, `SOURCE` and `SEAL` from step 2 of the Slack guide in a fresh shell without credentials. On a **new** installation only, following separate approval, replace `check` with `init` once before the first check. Never do that to recover a missing pin or to retry a failed check.

```sh
/usr/bin/env -i PATH=/usr/bin:/bin ../node-26.13.1 install-runtime.mjs verified "$SOURCE" "$SEAL" check
```

`init` is exclusive and one-time. A partial initialization is a stop, not a reason to clear files. Check identity, `exclusive:true`, `pending:false`, `launched:false`, 0700 directories, 0600 ledgers/pin, ACLs, handles, sidecars, integrity and free space. With the owner stopped, recheck across an interval; unknown writers or sync exposure block launch. Each start checks the location, private modes, executable, seal and ledger identities. SQLite exclusive ownership spans finalization; a persisted active policy prevents another ID from superseding an interrupted run.

## Window approval only

Recheck wall clock and zone, AC, lid open, sleep policy and power stability, pressure and reserve, public GitHub/SonarQube reachability, rate limits, no pending effects, exact source and state ownership and a persistent operator terminal. Do not use compromised credentials or a development agent’s temporary shell. Ask the organizer whether deterministic policy agents qualify. A target window is **not** permission or evidence. Get separate human approval for exact IST dates and run ID, public `sudeepreddygowni/dawnproof` main and its fixed Sonar project, 8 hours, 15-minute intervals, 32 slots, concurrency 1, up to 480 GET reservations and 20 new incidents, **zero inference, repairs and publication**. The command below also disables Slack. Start shortly before the future approved window. Do not reuse any elapsed window.

```sh
/usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin /usr/bin/caffeinate -is ../node-26.13.1 install-runtime.mjs verified "$SOURCE" "$SEAL" run "${RUN_ID:?final-dawn-YYYYMMDD}" "${START:?IST ISO timestamp with +05:30}" "${END:?eight hours later with +05:30}" 15
```

This command intentionally strips credentials. For a separately approved final notification, use [the owner helper, step 5](slack.md) **instead**, not in addition. Enter the pinned webhook privately at launch. On failure before launch, confirm no pending window or prior start before choosing the local alternative. Never switch modes or restart just to send again. The test helper does not persist configuration or authorize final delivery. No current public report link exists; do not send a fabricated link.

## Recovery and evidence

Keep the owner process alive. `Ctrl-C` once requests terminal shutdown, not pause. After a crash confirm former-owner exit, reconcile the exact pending policy, ownership and notification claims. With still-valid authorization and no ambiguity, use only the identical command, revision, ID, dates, root and scope. Never extend the window. A GET may repeat; a completed receipt is not repeated. Preserve a torn or ambiguous Slack claim; no resend. Terminal replay regenerates projections and can replace files; get permission before reissuing. No restarting a different ID to escape a claim.

`monitor-v1/night/status.json` is a disposable view. `report-<id>/` contains the original five private files; `briefing-<id>/` contains HTML, enhanced Markdown, Block Kit JSON, `public-briefing.md`, `run-log.jsonl` and `manifest.json`. The manifest’s logical `report/morning-report.json` refers to the original sibling. The monitor keeps `dawnproof.morning.v2` and handover v2 for interoperability; 3.0 describes the presentation. Match digests against the terminal ledger. The reporter rebuilds the snapshot, validates exported bytes and records notification outcome separately. The public drafts exclude host IDs, raw path/log content, Slack receipts and issue prose. Manually review them, timestamps, continuity, agent checkpoints, failures and intervention history before any approved promotion into `runs/`. Neither a heartbeat nor elapsed time is unattended attestation. No splicing: require at least 21,600,000 ms uninterrupted, meaningful work and organizer acceptance.
