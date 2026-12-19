# dawnproof

**Autonomous engineering. Verified by morning.**

Inspect recorded CI failures, quality findings, Omega checkpoints and the human handover in the [Daybreak web app](apps/web/README.md). The demo is read-only. Its latest bundled observation is a **30-minute preflight**, not an unattended night. Live repair is blocked. [Daybreak II: screenshots, motion and engineering QA](runs/stage-06-5/README.md) · [Security and architecture](docs/daybreak.md) · [Contribution guide](CONTRIBUTING.md).

## Web quick start

Clone [the repository](https://github.com/sudeepreddygowni/dawnproof) at a revision that includes `apps/web`. With Node 26 and npm 11 on PATH, from the checkout root:

```sh
cd apps/web
npm ci --ignore-scripts
npm run dev
```

Open the loopback address printed by Next. The public demo requires no API keys, engine, database or active worker. `npm run build` in `apps/web` now builds a Next server with a prerendered public root and protected routes, not an `out/` export. For engine commands return to the repository root. Root and frontend dependencies have independent lockfiles.

**[Stage 8 Control Center](runs/stage-08/README.md)** · [Setup, architecture and operator guide](runs/stage-08/operations.md). Local synthetic accounts can pair an independent runner and exercise the native Omega monitor, incidents and reports without live access. Hosted persistence, GitHub App sign-in and live connectivity require separate setup and approval. The paused pilot remains out of scope.

## Engineering history

Dawnproof aims to detect, repair and independently verify CI failures overnight.
**[Stage 5: read-only integration demonstrated; live repair blocked](runs/stage-05/README.md).**
The [Morning Report](runs/stage-05/morning-report.md) is from one attended poll, not an overnight run.
The [simulated candidate](runs/stage-06-5/history.json) is a separate offline run.

**Earlier milestones.** Omega discovered a real
[seeded CI failure](runs/stage-04/seeded-ci.json), and Groq classified it. The
[repair engine and evidence](runs/stage-04/README.md) reproduce it locally.
`npm run --silent repair -- fixture` after building exercises the full graph with a
**stand-in**, not Tirion inference. Live repair is blocked on isolation. No repair
publication, Sonar scan, unattended schedule or Vortex configuration is enabled.
See [Stage 4.2 native results](runs/stage-04-2/native-follow-up.md) for the
project-local Node runtime, unsuccessful isolation checks and offline preview.

## Operation First Night (Stage 5.5)

The [runbook and approval boundary](runs/stage-05-5/README.md) cover the continuous
**read-only** monitor, fixed IST window, power, shutdown and private report exports.
Neither preset runs automatically. The v2 report retains outstanding decisions even
when duplicate work was suppressed. Historical Stage 5 artifacts remain v1.

## Stage 5 commands

Use a working Node 26 installation. On this Mac, from the repository root:

```bash
export PATH="$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin:$PATH"
npm run build --offline --cache .npm
node dist/src/night.js dry-run local-check
node dist/src/night.js report local-check markdown
```

`node dist/src/night.js` defaults to one offline dry run. `fixture <id>` runs the pinned
simulation and independent verifier. `monitor <id>` performs one bounded, read-only
poll of this repository's `main` and SonarQube Cloud. `report <id> [json|markdown]`
rebuilds from the private local ledger without polling. Use a distinct lowercase run ID
for each new observation. A completed ID replays, not refreshes. No live repair
command is exposed. See [operation and evidence](runs/stage-05/README.md).

## Reproduce from the repository root

Use Node 26 (tested on 26.13.1), npm 11.20.0 and a local filesystem with SQLite
locking and POSIX signals. Use the lockfile; do not install upstream workspace aliases.

```sh
npm ci --ignore-scripts --no-audit --no-fund --cache .npm --registry=https://registry.npmjs.org/
npm run build --cache .npm
npm test --cache .npm
npm run fixture --cache .npm
npm run fixture --cache .npm
```

`npm test` compiles the sources and runs the Node tests in disposable private
namespaces. It prints sanitized JSON with the actual checkpoint IDs and node
start counts. The two fixture invocations use persistent state: a new incident
returns `completed`, then `duplicate` with the same terminal checkpoint. If a
host stopped mid-run, invoke it again to resume. The only successful verdict is
`fixture_local_pass_remote_unverified`. This is a one-shot host, not a scheduler.

## Stage 3 commands

After building, run from the repository root. No command installs a background job.

| Command | Effect |
| --- | --- |
| `npm run discover` | One scheduled read-only poll of `sudeepreddygowni/dawnproof` (ID 1500331709), or `not_due` inside five minutes. |
| `npm run inspect` | Local JSON: recent polls, retry deadlines, incidents with evidence and diagnoses, checkpoint and recovery events. No network. |
| `node dist/src/main.js morning` | Offline Morning Report preview after build. Summarizes recent Watchtower rows and previews the native schedule without claiming a poll. No remote evidence is collected or inferred. |
| `npm run probe` | **Paid:** one Groq model/schema check, up to 256 output tokens. |
| `npm run diagnose` | **Potentially paid:** recheck one incident against GitHub, then at most one Groq request, up to 1,024 output tokens. No eligible work returns `idle`. |
| `npm run fixture` | Original deterministic local demo; no live services. |

Public GitHub reads can run anonymously. For logs that require authentication, supply
`GH_TOKEN` or `GITHUB_TOKEN` with read-only Actions and contents access to the
allowlisted repo. The generic adapter does not open the `gh` credential store.
The separate seeded adapter uses authenticated `gh api` only for the pinned job log.
It requires a trusted installation at `/opt/homebrew/bin/gh` on macOS or `/usr/bin/gh`
on Linux, with `/usr/local/bin/gh` as the fallback. It never searches the checkout's `PATH`.
Groq uses
`GROQ_API_KEY` and `groq:openai/gpt-oss-20b`. Keep keys out of arguments and files.
Do not run the live commands as ordinary tests. The checked-in CI workflow runs
only the strict build and deterministic tests, with read-only checkout permissions.

### Limits and evidence

- Omega decides interval eligibility. The clock must invoke the host again after
  a crash or at the next interval. Use a local filesystem, one writer and a trusted
  checkout. Nothing runs while the host is powered off.
- Watchtower groups by workflow ID and hashed branch name. It examines at most
  three pages of 25 runs and three new candidates per pass, three job pages per
  candidate, three failed logs per candidate, 128 KiB per log and eight typed
  observations per log. This is a recent-run window, not a full history import.
- GitHub: 40 HTTP attempts per command, 8 s per operation including redirects and
  one bounded retry for transient gateway errors. Shared rate-limit deadlines
  persist across restarts. A branch that no longer matches the run SHA is stale.
- No log text is sent to Groq. Only incident identity, signal kinds, compiler codes
  and job/line references enter the prompt. The model has no tools and one
  request (16 KiB request body, 20 s deadline, no inference retries). Hypotheses,
  reproduction guidance and paths are constructed locally from constrained choices
  and observed evidence. They are not proof. `needs_human` covers uncertain,
  unsupported, incomplete or conflicting evidence. `blocked` requires investigation;
  there is no unattended reissue of an ambiguous paid call.
- `watchtower.sqlite` under `.omega/dawnproof/watchtower/` is private, not encrypted.
  Keep it and its sidecars out of Git. Do not share raw inspection output without
  review. Checkpoint checksums detect accidents, not an attacker with database access.

See [Stage 3 evidence and limitations](runs/stage-03/README.md) and
[the proposed SonarQube Cloud setup](runs/stage-03/sonar.md).

## Stage 1–2 fixture execution and recovery

`src/workflow.ts` defines the Omega graph: input → reproduce → scripted diagnosis
→ simulated repair → verify → final. The same assertion checks that three dollars
convert to 300 cents, first with a broken constant and then with the candidate.
`src/fixture.ts` uses Omega's `SubagentSupervisor` to launch only the bundled
`fixture-worker.js`, with a fixed Node permission profile, no stdin, a time limit
and bounded output. The worker emits a data patch, not source code. This is not
containment for running untrusted code or a live coding agent.

`src/host.ts` invokes `AgentWorkflowRunner.run` or `.resume` with synchronous
`onCheckpoint` and value-limited `onEvent` hooks. `src/store.ts` holds an exclusive
SQLite lock for one host and commits the latest snapshot and audit record together.
The incident key includes repository, run, attempt and SHA. A graph version,
Omega fingerprint, input hash, checksum and expected node sequence guard recovery.
A planned effect precedes launch. A recorded receipt can be reused; a planned
effect without a receipt is quarantined for human review, not automatically retried.
This does not guarantee exactly-once external actions.

State is private under `.omega/dawnproof/`: `incidents.sqlite` holds snapshots,
claims, receipts and audit events; `tools.sqlite` is Omega's native tool journal.
These are separate transactions, not a distributed commit. Heartbeats mark
supersteps; an observation gap is not an exact outage duration. Never publish
these databases, session files, or the npm cache. A missing or incompatible
checkpoint, damaged evidence or a locked database stops the host. Preserve the
state for inspection rather than resetting it to obtain a pass.

See [stage evidence](runs/stages-1-2/README.md) and Omega cookbooks
[39](https://docs.futureagi.com/docs/omega/cookbook/39-crash-safe-workflow/) and
[52](https://docs.futureagi.com/docs/omega/cookbook/52-supervise-cli-subagents/).
