# Dawnproof — Autonomous Engineering, Verified by Morning

**Team Nullshift · [MIT](LICENSE) · [Public demo](https://dawnproof.vercel.app) · [SonarQube Cloud](https://sonarcloud.io/summary/overall?id=sudeepreddygowni_dawnproof&branch=main)**

A failing job, a red quality gate and yesterday’s unresolved issue can look like three new problems. Dawnproof checks which commit each observation describes, carries forward decisions without repeating work, and tells the next engineer what to inspect first. It distinguishes a failed check from missing evidence, and a local patch from a verified fix.

**What you can reproduce:** a native Omega workflow, a real process kill and resume on synthetic input, deterministic report generation, and a local connected dashboard. **Not yet demonstrated:** an unattended six-hour shift, a genuine autonomous Tirion repair, a Slack post, or a complete production sign-in. There is no qualifying run log or final video yet. See [monitor runbook](runs/operation-final-dawn/runtime.md) and [recording plan and submission answers](runs/operation-daybreak/submission-preparation.md).

## Try the recovery test first

Use a fresh local, non-synced checkout with Node 26 and npm 11.20.0, outside any live runner. These tests use disposable state, not application credentials.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node --test --test-name-pattern='committed Watchtower' dist/test/continuous.test.js
node --test dist/test/slack.test.js dist/test/final-dawn.test.js dist/test/briefing-html.test.js
node test/agent-quality.mjs
npm test --offline
```

Compare `checkpoint` and `resumedFrom` in the first test. The child actually dies after committing Watchtower’s decision. The same shift resumes at triage. The providers and clock are simulated; the SQLite writes, Omega resume and export checks are real. [Before and after IDs from a separate drill](runs/operation-first-light/recovery-demonstration.md).

## Five responsibilities, not five model calls

| Role | Work and limits |
| --- | --- |
| Watchtower | Binds GitHub Actions and SonarQube receipts to a revision, deduplicates observations and compares complete scans. |
| Diagnostician | Routes evidence to security review, investigation or a request for fresh data. A failed gate is not automatically the cause of a CI failure. Separate, explicitly authorized Groq diagnosis can evaluate bounded evidence. |
| Tirion Repair Worker | Accepts a narrow revision-bound task only after admission. Omega supervises the CLI; the worker cannot approve, verify or publish its own patch. Live admission is blocked. |
| Verifier | Checks scope and unchanged original tests on reconstructed candidates. A main-branch pass cannot certify a different revision. |
| Reporter | Rebuilds the Morning Report from durable records, including missing evidence, interruptions, unresolved actions and what went wrong. |

### Execution and delivery

The [Omega graph](runs/operation-daybreak/omega-integration.md) uses native workflows, tool journals, agent steps and synchronous checkpoints. A persistent Node process sleeps between due slots. New local continuous polls use two deterministic policy agents, **not LLM inference**. Connected shifts use a separate monitoring graph. Repair is not part of either monitor. A recorded ambiguous writer is quarantined, not relaunched.

The [earlier Daybreak audit](runs/operation-daybreak/overnight-readiness.md) records why the original checkout was blocked. Use only the separate, sealed monitor for an approved shift. Do not run persistent commands against a synced or unreconciled ledger. The CLI writes private Markdown, JSON, dashboard, timeline and heartbeat files. [Optional Slack delivery](runs/operation-final-dawn/slack.md) requires run-specific consent and a pinned destination; it posts only after validation, and never retries an ambiguous send. No secrets belong in the browser, source or chat.

**Final Dawn.** The [independent runtime](runs/operation-final-dawn/runtime.md) pins Git source, Node and the built tree before starting a separate monitor. Morning Report 3.0 adds a standalone, script-free HTML briefing, a Slack preview, a redacted log, a public Markdown draft and a hash manifest without breaking the existing monitor JSON schema. Reproduce the export offline with `node --test dist/test/final-dawn.test.js` after building. The [owner-only Slack check](runs/operation-final-dawn/slack.md) does not start a shift. A message, publication and the overnight window each require separate approval.

**AI disclosure:** ChatGPT assisted with planning, architecture, research, technical guidance, implementation prompts and engineering review. We used Tirion with its OpenAI model for development, including isolated subagent work. Omega orchestrates the agents; the separate Groq integration used `openai/gpt-oss-20b` for diagnosis experiments. Offline tests do not call it. No simulated worker is represented as a live Tirion repair.

## Explore the dashboard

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
publication, unattended schedule or Vortex configuration is enabled. The [public main analysis](runs/operation-daybreak/sonarqube-baseline.md) is separate from candidate verification.
See [Stage 4.2 native results](runs/stage-04-2/native-follow-up.md) for the
project-local Node runtime, unsuccessful isolation checks and offline preview.

## Operation First Night (Stage 5.5)

The [runbook and approval boundary](runs/stage-05-5/README.md) cover the continuous
**read-only** monitor, fixed IST window, power, shutdown and private report exports.
Neither preset runs automatically. The v2 report retains outstanding decisions even
when duplicate work was suppressed. Historical Stage 5 artifacts remain v1.

## Stage 5 commands

Historical persistent commands, **not for a blocked or synced checkout**. On a cleared local installation with Node 26 and npm on PATH, from the repository root:

```bash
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
