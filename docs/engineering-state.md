# Engineering state — Team Nullshift

This is a current implementation summary, **not** the original specification. The original AGENTS.md, MASTER-PROMPT.md and docs/00–12 were absent at the Stage 3.5 audit. The repository now has a newly authored AGENTS.md.

## Reviewed baseline

Node 26.13.1, npm 11.20.0, strict TypeScript 7.0.2 and Omega core/SDK 1.4.0. The fixture runs an Omega graph, supervises a stand-in and checkpoints to private SQLite storage. Watchtower uses native scheduling decisions and synchronous graph checkpoints. Its read-only GitHub adapter checks exact SHA and attempt, bounds evidence and strips log prose before diagnosis. The Groq provider receives typed observations; ambiguous charges block reissue. Invocation still requires an external host.

The baseline build and all 32 original tests passed locally, including four SIGKILL cases. Stage 3 recorded live GitHub reads with no runs, and live Groq inference on synthetic evidence. Neither establishes a real failed-run diagnosis, hosted CI, Tirion repair, SonarQube success or overnight operation. See [setup](../README.md) and [Stage 3 evidence](../runs/stage-03/README.md).

## Stage 3.5 and 4 update

The [Stage 4 evidence](../runs/stage-04/README.md) supersedes the baseline's live-data limitations. Approved baseline `d97abf5` passed hosted CI; the isolated seeded branch `9fde944` failed as designed. Watchtower retained the failure and Groq returned a supported test classification. Independent reproduction confirmed the assertion. The new repair graph demonstrates policy, supervision, crash recovery and verification with a deterministic child only. The real Tirion route remains blocked pending an audited isolated runtime and a new scoped approval.

## Stage 4.1 preflight

[First Light](../runs/stage-04-1/README.md) remains blocked. Native macOS sandbox startup succeeded outside the development session. The signed Linux CLI installed, but Docker denied namespace creation needed for Tirion's required shell sandbox. No isolated sign-in or live repair was attempted. The offline suite passed 58 tests; deterministic candidates are not live evidence.

## Stage 5.5 — Operation First Night, prepared for review

[Readiness, approval and operating instructions](../runs/stage-05-5/README.md).
Supervised corrections for S5850 and S8786 are local, not autonomous repairs or
hosted gate evidence. `continuous` is a read-only window driver; inference and
repair stay disabled. v2 reports carry known unresolved incidents, distinguish
missing observations from supported resolutions and record actual sampling gaps.
The 32-slot clock test is synthetic. No 30-minute or overnight rehearsal is
claimed by this checkpoint. Publication and any runner provisioning are separate.

## Stage 5 — partial acceptance

[Stage 5](../runs/stage-05/README.md) adds read-only GitHub and SonarQube collectors,
revision-bound checks, quality triage, a durable Omega poll graph and versioned reports.
The attended [monitoring receipt](../runs/stage-05/morning-report.md) concerns hosted
`main` at `d97abf5`, not the working tree. CI passed; the analysis found 1,906 non-comment
lines, two MAJOR findings and a failed gate. Coverage was absent. The initial Stage 3
`NONE` is historical. The separate [fixture projection](../runs/stage-06-5/history.json) is
not a Tirion-generated repair. Native read isolation and detached-process cleanup failed
on the shared Mac; no alternative runner is attested. The six-hour configuration was
tested with a synthetic clock only. No live repair, scan, publication or unattended run.

## Earlier acceptance boundary

A reviewed publication, hosted baseline, explicitly seeded isolated incident and approved diagnosis are separate gates. Live repair additionally requires an exact approved task, unchanged failing assertion, demonstrated containment, one bounded supervised worker, independent patch checks and successful local retest. Remote quality verification, publication of repairs and merging are not part of this stage. SonarQube Cloud `NONE` is not success. Vortex remains organization-blocked; no workaround is authorized.
