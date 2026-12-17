# Engineering state — Team Nullshift

This is a current implementation summary, **not** the original specification. The original AGENTS.md, MASTER-PROMPT.md and docs/00–12 were absent at the Stage 3.5 audit. The repository now has a newly authored AGENTS.md.

## Reviewed baseline

Node 26.13.1, npm 11.20.0, strict TypeScript 7.0.2 and Omega core/SDK 1.4.0. The fixture runs an Omega graph, supervises a stand-in and checkpoints to private SQLite storage. Watchtower uses native scheduling decisions and synchronous graph checkpoints. Its read-only GitHub adapter checks exact SHA and attempt, bounds evidence and strips log prose before diagnosis. The Groq provider receives typed observations; ambiguous charges block reissue. Invocation still requires an external host.

The baseline build and all 32 original tests passed locally, including four SIGKILL cases. Stage 3 recorded live GitHub reads with no runs, and live Groq inference on synthetic evidence. Neither establishes a real failed-run diagnosis, hosted CI, Tirion repair, SonarQube success or overnight operation. See [setup](../README.md) and [Stage 3 evidence](../runs/stage-03/README.md).

## Acceptance boundary

A reviewed publication, hosted baseline, explicitly seeded isolated incident and approved diagnosis are separate gates. Live repair additionally requires an exact approved task, unchanged failing assertion, demonstrated containment, one bounded supervised worker, independent patch checks and successful local retest. Remote quality verification, publication of repairs and merging are not part of this stage. SonarQube Cloud `NONE` is not success. Vortex remains organization-blocked; no workaround is authorized.
