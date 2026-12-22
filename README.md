# Dawnproof

**An overnight engineering monitor that shows what ran, what failed, and what still needs a person.**

Team Nullshift · [Morning Report](runs/operation-daybreak/morning-report.md) · [Public dashboard](https://dawnproof.vercel.app) · [Evidence inventory](runs/operation-daybreak/phase-01/README.md) · [MIT](LICENSE)

A passing quality gate on yesterday’s commit says little about a failing build on today’s. Dawnproof matches GitHub Actions and SonarQube Cloud observations to the same revision, records decisions in native Omega workflows, and carries unresolved work into a morning handoff. When evidence is missing, the report says **unconfirmed** rather than guessing a pass or a failure.

## What happened overnight

From **23:00 to 07:00 IST, December 21–22, 2026**, Dawnproof monitored `sudeepreddygowni/dawnproof:main` in read-only mode. The window was eight hours; measured continuous activity was **7 h 59 min 59.843 s**. The [owner statement](runs/operation-daybreak/phase-01/owner-attestation.json) covers approximately 23:30 onward, after initial checks.

| Evidence | Result |
| --- | --- |
| Scheduled polls | 32/32 completed at 15-minute intervals; 31 collected both checks |
| Native Omega | 32 workflows, 352 checkpoints, 0 resumes |
| GitHub and SonarQube | 31 observations of the same passed CI run and same historical OK analysis on `8e36dde` |
| Collection gap | At 04:00 the branch-head request failed. Both checks were unconfirmed. Collection succeeded at 04:15. |
| Engineering work | No new or unresolved incidents, model calls, repairs, candidates or publications |

**Decision: review required.** The next scheduled poll recovered evidence collection. The process did not restart. These observations are neither 31 separate builds nor verification of this pull request. See the [audit](runs/operation-daybreak/phase-01/audit.json) and [original HTML report](runs/operation-daybreak/phase-01/morning-report.html) (open locally).

## Quickstart: pull the plug

Use a fresh local checkout of this revision on macOS or Linux with Node **26.13.1**, npm **11.20.0**, SQLite locking and POSIX signals. Run from the repository root. Installation needs registry access; the demonstration needs no credentials, VM, application services or model calls.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node --test --test-reporter=spec --test-name-pattern='committed Watchtower' dist/test/continuous.test.js
```

The [controlled test](test/continuous.test.ts) starts a disposable child, commits Watchtower’s decision, and kills the child with `SIGKILL`. **Do not kill your terminal.** A second invocation of the workflow reads the saved checkpoint and continues at triage. Compare the two JSON lines:

- `stopped: SIGKILL` and `checkpoint` identify the interrupted step.
- `resumedFrom` must match that checkpoint, with the same run ID, `resumes: 1`, `polls: 6` and `reservations: 12`. IDs vary between demonstrations.

The process death, SQLite writes, Omega resume and export assertions are real. The clock and provider responses are simulated. This is a recovery drill, not an overnight incident or an autonomous repair.

### Verify the submission

```sh
(cd runs/operation-daybreak/phase-01 && shasum -a 256 -c SHA256SUMS)
node_modules/.bin/tsc -p tsconfig.json --noEmit
npm test --offline
node test/agent-quality.mjs
```

On Linux, `sha256sum -c SHA256SUMS` also works. Checksums establish file consistency, not authorship. The offline evaluation scores deterministic policies, not a model’s accuracy. The [three-minute walkthrough](runs/operation-daybreak/morning-report.md#three-minute-demo) uses only these public artifacts and the controlled test.

## Five responsibilities in one workflow

| Role | What it does | Boundary |
| --- | --- | --- |
| Watchtower | Collects revision-bound CI and quality receipts, deduplicates observations and tracks unresolved work. | No repository writes. |
| Diagnostician | Routes incomplete or conflicting evidence for review. | Overnight routing was deterministic. Separate model experiments are not overnight activity. |
| Tirion Repair Worker | Accepts a bounded task for an isolated workspace under Omega supervision. | Live admission is incomplete. Controlled workers do not establish a genuine Tirion fix. |
| Verifier | Checks patch scope, unchanged tests and candidate results independently. | Local checks cannot certify hosted CI or a different revision. |
| Reporter | Reconstructs the handoff from recorded decisions, missing evidence, interruptions and outstanding actions. | A generated Slack preview is not delivery. |

[Native Omega orchestration](runs/operation-daybreak/omega-integration.md) uses `@future-agi/omega-core` and `@future-agi/omega-sdk` 1.4.0. The [patrol](src/patrol.ts) hands bounded observations between two deterministic agent steps. The host persists checkpoints synchronously and resumes a compatible saved workflow. An external action with unclear completion is held for review rather than automatically repeated. This is not an exactly-once guarantee.

[SonarQube integration](src/sonar.ts) associates analysis identity, revision and quality gate with the observed code. Missing coverage stays unavailable. A historical [main-branch gate](https://sonarcloud.io/summary/overall?id=sudeepreddygowni_dawnproof&branch=main) cannot verify a candidate or a pull request.

## Morning Report and dashboard

The [report exporter](src/patrol-evidence.ts) validates the report against the recorded run before producing HTML, Markdown, JSON, a timeline, a Slack payload and a hash manifest. The public evidence bundle excludes private databases, session data and raw service logs. The [dashboard](apps/web/README.md) is a separate presentation surface; its bundled preflight is not the overnight record. The CLI demo does not require the web app.

For an optional local dashboard, run `cd apps/web`, `npm ci --ignore-scripts`, then `npm run dev`. Open the loopback address printed by Next.js. See the [operator guide](runs/stage-08/operations.md) for connected-mode requirements.

## Limits and AI disclosure

- **Live repair is frozen.** The [Ubuntu diagnostic](runs/operation-final-dawn/ubuntu-diagnostic.md) failed before worker spawn: the runner could not construct Tirion’s required sandbox. Monitoring remains read-only and requires a matching runtime seal and state pin. No genuine Tirion-generated candidate, hosted repair verification or automatic merge is claimed. The [seeded CI failure](runs/stage-04/seeded-ci.json) and [controlled recovery evidence](runs/operation-first-light/recovery-demonstration.md) are separate experiments.
- **Slack was disabled** for this shift. The [owner-only integration](runs/operation-final-dawn/slack.md) requires a pinned private destination and run-specific consent. Do not replay a shift to send a message.
- **Development tools:** Tirion with OpenAI models assisted coding and review, including isolated subagent work. Antigravity assisted with Omega recovery and worker reliability tests. ChatGPT assisted planning, architecture, research and technical review. Separate Groq `openai/gpt-oss-20b` diagnosis experiments used seeded evidence. None of these are counted as overnight model activity.

[Architecture and security](docs/daybreak.md) · [Monitor runbook](runs/operation-final-dawn/runtime.md) · [Contributing](CONTRIBUTING.md)
