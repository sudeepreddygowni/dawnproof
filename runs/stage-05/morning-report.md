# Dawnproof · Morning Report

**REVIEW REQUIRED** · `stage-five-observation` · `read_only_monitoring`

Repository: `sudeepreddygowni/dawnproof` · Mode: `monitor` · Unattended: **no**

Started 2026-12-18T09:38:57.575Z · Finished 2026-12-18T09:39:01.404Z · Elapsed: 3829 ms

Stop: once · Schedule: UTC, 900s interval.

> No attested read isolation or detached-descendant cleanup. Live repair and publication disabled. No model usage or cost inferred. A branch check does not verify an unpublished patch.

## What needs attention

1. **SonarQube typescript:S8786** · src/evidence.ts:16 · review. Triage manually. This category or path is outside the autonomous repair policy.
2. **SonarQube typescript:S5850** · src/github.ts:24 · review. Triage manually. This category or path is outside the autonomous repair policy.

## Activity

| Evidence | Count |
| --- | ---: |
| Polls completed / scheduled | 1 / 1 |
| Incidents / duplicates suppressed | 2 / 0 |
| New diagnoses / repair attempts | 0 / 0 |
| Candidates generated / fully verified | 0 / 0 |
| Rejected / pending decisions | 0 / 2 |

## Independent verification

Latest observed branch head: `d97abf5d20e5b901201256f64fabd243b4a608cb`. No hosted result applies beyond its observed revision.

| Poll (UTC) | Hosted CI | SonarQube | Candidate |
| --- | --- | --- | --- |
| 2026-12-18T09:38:57.575Z | passed · 50024788662 / 1 · required_checks_passed | failed · ERROR · gate_error | not_started |

Workflow `457728724` · `d97abf5d20e5b901201256f64fabd243b4a608cb` · observed 2026-12-18T09:38:59.598Z.

**sudeepreddygowni_dawnproof** · main · analysis `c53e0a79-3e7f-471f-b00d-7668da46abff`

Revision `d97abf5d20e5b901201256f64fabd243b4a608cb` · analyzed 2026-12-17T09:50:34.000Z · collected 2026-12-18T09:39:01.337Z.

Non-comment lines: 1906 · Coverage: unavailable · Open issues: 2.

## Incident evidence

### SonarQube typescript:S8786

`c815e10587c89bca6a98d0904f202e77d832ab3f19e08dd0fc24b370a88ec579` · 2026-12-18T09:39:01.337Z · sonar

Revision: `d97abf5d20e5b901201256f64fabd243b4a608cb` · Evidence: `analysis:c53e0a79-3e7f-471f-b00d-7668da46abff:issue:1367670a9fe991d77a4f4f0301eeb25de3c431487a41ad48f03ac12a37ece31a`

Impact: CODE_SMELL · Severity: MAJOR · Location: `src/evidence.ts:16`

Diagnosis: unavailable · Policy: unsupported · Authorized scope: none.

Final: **review**. Triage manually. This category or path is outside the autonomous repair policy.

### SonarQube typescript:S5850

`d702876c204d57299dc255f6b4b1a09f9eead93d76798e8cba29b086ac91ab2d` · 2026-12-18T09:39:01.337Z · sonar

Revision: `d97abf5d20e5b901201256f64fabd243b4a608cb` · Evidence: `analysis:c53e0a79-3e7f-471f-b00d-7668da46abff:issue:5fac38bc2f0728dfc6d9391c39f6a1b822273f3c6739c768247e5858baa5337e`

Impact: BUG · Severity: MAJOR · Location: `src/github.ts:24`

Diagnosis: unavailable · Policy: unsupported · Authorized scope: none.

Final: **review**. Triage manually. This category or path is outside the autonomous repair policy.

## Execution and recovery

Omega: 1 poll workflows, 9 checkpoints, 0 resumes, 0 recovered polls.

Tirion: **not_launched** · permitted tools: `read_slice`, `apply_patch` · session, provider, model and usage unavailable.

| Budget | Reserved / limit |
| --- | ---: |
| incidents | 2 / 20 |
| diagnoses | 0 / 0 |
| modelRequests | 0 / 0 |
| repairs | 0 / 0 |
| apiRequests | 13 / 24 |

Budget events: 0. Runtime ceiling: 180000 ms.

### Workflow and recovery references

- 2026-12-18T09:38:57.575Z · `run.started`
- 2026-12-18T09:38:57.575Z · `poll.scheduled` · `stage-five-observation-20261218T093857Z`
- 2026-12-18T09:38:57.585Z · `omega.workflow` · `workflow_run_6081194c-f1be-48f3-86ca-91d8a4fc8609`
- 2026-12-18T09:38:58.022Z · `head.checked` · `stage-five-observation-20261218T093857Z`
- 2026-12-18T09:38:59.598Z · `github.collected` · `stage-five-observation-20261218T093857Z`
- 2026-12-18T09:39:01.337Z · `sonar.collected` · `stage-five-observation-20261218T093857Z`
- 2026-12-18T09:39:01.380Z · `discovery.committed` · `stage-five-observation-20261218T093857Z`
- 2026-12-18T09:39:01.392Z · `verification.recorded` · `stage-five-observation-20261218T093857Z`
- 2026-12-18T09:39:01.402Z · `poll.completed` · `stage-five-observation-20261218T093857Z`
- 2026-12-18T09:39:01.404Z · `run.once`

Schema `dawnproof.morning.v1`. See JSON for all checkpoint IDs, budgets and per-poll receipts.
