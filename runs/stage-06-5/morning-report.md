# Morning Report

Recorded observation · preflight-2026-12-18 · dawnproof.morning.v2 · monitor

sudeepreddygowni/dawnproof / main · Snapshot 2026-12-18 11:55:51 UTC · Not live

2026-12-18 11:25:51 UTC → 2026-12-18 11:55:51 UTC · review required

## Executive summary

6 of 6 polls finished. 1 collection failed. 0 new incidents and 2 unresolved from earlier shifts. 0 repair attempts, 0 candidates verified.

Active: 29m 59.917s / planned 30m 0s · 31 samples

Omega: 54 checkpoints, 0 resumes, 0 recovered polls. API: 66/90.

## Human review

- P1 SonarQube typescript:S5850: Triage manually. This category or path is outside the autonomous repair policy.

- P2 SonarQube typescript:S8786: Triage manually. This category or path is outside the autonomous repair policy.

## Risks and next actions

- HTTP 403 at 2026-12-18 11:50:52 UTC. Check provider limits before collecting again.

- No final head receipt. Collect fresh evidence before making a decision.

- Last collected quality gate failed (2026-12-18 11:45:55 UTC). Review the analysis and recheck after a separately approved publication.

- No attested read isolation or detached-descendant cleanup. Live repair and publication disabled.

## Verification receipts

- 2026-12-18T11:25:51.782Z · d97abf5d20e5b901201256f64fabd243b4a608cb · CI 50024788662 passed · Sonar c53e0a79-3e7f-471f-b00d-7668da46abff ERROR · local Unavailable · verifier not started

- 2026-12-18T11:30:51.752Z · d97abf5d20e5b901201256f64fabd243b4a608cb · CI 50024788662 passed · Sonar c53e0a79-3e7f-471f-b00d-7668da46abff ERROR · local Unavailable · verifier not started

- 2026-12-18T11:35:51.764Z · d97abf5d20e5b901201256f64fabd243b4a608cb · CI 50024788662 passed · Sonar c53e0a79-3e7f-471f-b00d-7668da46abff ERROR · local Unavailable · verifier not started

- 2026-12-18T11:40:51.797Z · d97abf5d20e5b901201256f64fabd243b4a608cb · CI 50024788662 passed · Sonar c53e0a79-3e7f-471f-b00d-7668da46abff ERROR · local Unavailable · verifier not started

- 2026-12-18T11:45:51.732Z · d97abf5d20e5b901201256f64fabd243b4a608cb · CI 50024788662 passed · Sonar c53e0a79-3e7f-471f-b00d-7668da46abff ERROR · local Unavailable · verifier not started

- 2026-12-18T11:50:51.786Z · No head · CI — Unavailable · Sonar — Unavailable · local Unavailable · verifier not started

## References

workflow_run_64d94996-11eb-4dac-a4d5-56d3af29e6f1

workflow_run_ff0f4d44-0759-4cb8-a306-6979274a8b9f

workflow_run_91e866c3-2871-423d-8e49-9c0a600b5dbc

workflow_run_dd19e2c0-e3d8-406f-b66a-c4d61966b466

workflow_run_70d12e6b-caaa-4799-9a23-b7bf7f30d424

workflow_run_9166742d-27f6-49f2-a33c-1c905fddb55f

c815e10587c89bca6a98d0904f202e77d832ab3f19e08dd0fc24b370a88ec579: analysis:c53e0a79-3e7f-471f-b00d-7668da46abff:issue:1367670a9fe991d77a4f4f0301eeb25de3c431487a41ad48f03ac12a37ece31a

d702876c204d57299dc255f6b4b1a09f9eead93d76798e8cba29b086ac91ab2d: analysis:c53e0a79-3e7f-471f-b00d-7668da46abff:issue:5fac38bc2f0728dfc6d9391c39f6a1b822273f3c6739c768247e5858baa5337e
