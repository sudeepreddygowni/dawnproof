# Dawnproof · Morning Report

**REVIEW REQUIRED** · `dec18-monitor-test` · `read_only_monitoring`

Repository: `sudeepreddygowni/dawnproof` · Mode: `monitor` · Unattended: **no**

Started 2026-12-18T10:56:43.845Z · Finished 2026-12-18T10:56:48.013Z · Elapsed: 4168 ms

Stop: once · Schedule: UTC, 900s interval.

> No attested read isolation or detached-descendant cleanup. Live repair and publication disabled. No model usage or cost inferred. A branch check does not verify an unpublished patch.

## Prioritized morning actions

1. **P1 · SonarQube typescript:S5850** · src/github.ts:24 · carried forward · review. Triage manually. This category or path is outside the autonomous repair policy.
2. **P2 · SonarQube typescript:S8786** · src/evidence.ts:16 · carried forward · review. Triage manually. This category or path is outside the autonomous repair policy.

## Activity

| Evidence | Count |
| --- | ---: |
| Polls completed / scheduled | 1 / 1 |
| Collection failures / interrupted / missed slots | 0 / 0 / 0 |
| API reservations / failed transports or responses | 13 / 0 |
| New incidents / previously unresolved | 0 / 2 |
| Repeated observations / duplicate work suppressed | 2 / 2 |
| Resolved with evidence / no longer observed | 0 / 0 |
| New diagnoses / repair attempts | 0 / 0 |
| Candidates generated / fully verified | 0 / 0 |
| Rejected / pending decisions | 0 / 2 |

## Independent verification

Latest observed branch head: `d97abf5d20e5b901201256f64fabd243b4a608cb`. No hosted result applies beyond its observed revision.

| Poll (UTC) | Hosted CI | SonarQube | Candidate |
| --- | --- | --- | --- |
| 2026-12-18T10:56:43.846Z | passed · 50024788662 / 1 · required_checks_passed | failed · ERROR · gate_error | not_started |

Workflow `457728724` · `d97abf5d20e5b901201256f64fabd243b4a608cb` · observed 2026-12-18T10:56:46.350Z.

**sudeepreddygowni_dawnproof** · main · analysis `c53e0a79-3e7f-471f-b00d-7668da46abff`

Revision `d97abf5d20e5b901201256f64fabd243b4a608cb` · analyzed 2026-12-17T09:50:34.000Z · collected 2026-12-18T10:56:47.958Z.

Non-comment lines: 1906 · Coverage: unavailable · Open issues: 2.

## Incident evidence

### SonarQube typescript:S8786

`c815e10587c89bca6a98d0904f202e77d832ab3f19e08dd0fc24b370a88ec579` · 2026-12-18T09:39:01.337Z · sonar

Revision: `d97abf5d20e5b901201256f64fabd243b4a608cb` · Evidence: `analysis:c53e0a79-3e7f-471f-b00d-7668da46abff:issue:1367670a9fe991d77a4f4f0301eeb25de3c431487a41ad48f03ac12a37ece31a`

Impact: CODE_SMELL · Severity: MAJOR · Location: `src/evidence.ts:16`

Diagnosis: unavailable · Policy: unsupported · Authorized scope: none.

Repeated 1 times. Final: **review**. Triage manually. This category or path is outside the autonomous repair policy.

### SonarQube typescript:S5850

`d702876c204d57299dc255f6b4b1a09f9eead93d76798e8cba29b086ac91ab2d` · 2026-12-18T09:39:01.337Z · sonar

Revision: `d97abf5d20e5b901201256f64fabd243b4a608cb` · Evidence: `analysis:c53e0a79-3e7f-471f-b00d-7668da46abff:issue:5fac38bc2f0728dfc6d9391c39f6a1b822273f3c6739c768247e5858baa5337e`

Impact: BUG · Severity: MAJOR · Location: `src/github.ts:24`

Diagnosis: unavailable · Policy: unsupported · Authorized scope: none.

Repeated 1 times. Final: **review**. Triage manually. This category or path is outside the autonomous repair policy.

## Execution and recovery

Omega: 1 poll workflows, 9 checkpoints, 0 resumes, 0 recovered polls.

Tirion: **not_launched** · live disabled · 0 genuine attempts · permitted tools: `read_slice`, `apply_patch` · session, provider, model and usage unavailable.

| Budget | Reserved / limit |
| --- | ---: |
| incidents | 0 / 20 |
| diagnoses | 0 / 0 |
| modelRequests | 0 / 0 |
| repairs | 0 / 0 |
| apiRequests | 13 / 24 |

Budget events: 0. Runtime ceiling: 180000 ms.

### Workflow and recovery references

- 2026-12-18T10:56:43.845Z · `run.started`
- 2026-12-18T10:56:43.846Z · `poll.scheduled` · `dec18-monitor-test-20261218T105643Z`
- 2026-12-18T10:56:43.855Z · `omega.workflow` · `workflow_run_15f7fa42-10a1-4570-93f7-2809feb85a9c`
- 2026-12-18T10:56:44.391Z · `head.checked` · `dec18-monitor-test-20261218T105643Z`
- 2026-12-18T10:56:46.350Z · `github.collected` · `dec18-monitor-test-20261218T105643Z`
- 2026-12-18T10:56:47.958Z · `sonar.collected` · `dec18-monitor-test-20261218T105643Z`
- 2026-12-18T10:56:47.993Z · `incident.duplicate` · `c815e10587c89bca6a98d0904f202e77d832ab3f19e08dd0fc24b370a88ec579`
- 2026-12-18T10:56:47.993Z · `incident.duplicate` · `d702876c204d57299dc255f6b4b1a09f9eead93d76798e8cba29b086ac91ab2d`
- 2026-12-18T10:56:47.993Z · `discovery.committed` · `dec18-monitor-test-20261218T105643Z`
- 2026-12-18T10:56:48.005Z · `verification.recorded` · `dec18-monitor-test-20261218T105643Z`
- 2026-12-18T10:56:48.012Z · `poll.completed` · `dec18-monitor-test-20261218T105643Z`
- 2026-12-18T10:56:48.013Z · `run.once`

Schema `dawnproof.morning.v2`. See JSON for all checkpoint IDs, budgets and per-poll receipts.
