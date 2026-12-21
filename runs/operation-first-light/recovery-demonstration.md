# First Light · interrupted verification, 21 December 2026 UTC

**Observed: a real SIGKILL and a successful restart of one synthetic job.** The second process resumed the committed repair checkpoint, retried only the unfinished verification and produced `fixture_local_pass_remote_unverified`. No six-hour interval, hosted check, genuine Tirion repair, live model or official run. This is a written drill record, not a video or evidence of host power-loss recovery.

## What actually ran

A standalone, offline controller used the existing compiled [fixture child](../../test/child.ts), **not** the test runner or the Night CLI. Local HEAD `2bff3c5c383e253bda24f6310e10e4869cfdbb79` plus uncommitted work; existing build, not attributed to HEAD alone. Bundled Node `v26.13.1`, Omega Core and SDK `1.4.0`. The [graph](../../src/workflow.ts) uses native Omega, synchronous checkpoints and one scripted diagnostician. Its [supervised stand-in](../../src/fixture.ts) returns a simulated constant change from 10 to 100 cents per dollar, not source edits. Verification checks the original assertion: three dollars must convert to 300 cents.

- The controller ran with `umask 077` and `env -i` (macOS supplied only its text-encoding variable). Both forks used `env: {}`, `execArgv: []`, IPC and a 25-second timeout. No inherited application credentials, network requests, provider calls or real ledgers. The stand-in also disables environment inheritance and checks that network and filesystem writes are denied.
- A new owner-only `test-` namespace held this job's SQLite state and Omega journal. The controller inspected the synthetic incident DB read-only **after** each exit. Both integrity checks passed; both snapshot SHA-256 values matched the stored checksums and the last committed checkpoint IDs matched the snapshots. The controller checked the scratch directory's canonical path and inode, removed only that newly created directory and verified its absence. No raw state, sessions or personal paths retained in this record. Private filesystem modes do not establish a sync exclusion.

## Timeline

All times below are **real UTC** on 2026-12-21. Audit sequence numbers come from the [incident store](../../src/store.ts); process events come from the controller. No simulated clock, sleep-based kill or precomputed result.

| UTC | Evidence |
|---|---|
| 06:37:26.272 | Forked host A with barrier `verify`. |
| 06:37:27.623–.625 | #26 simulated repair receipt recorded; #29 checkpoint **C** committed; #33 verification entered. |
| 06:37:27.626 | A sent `verify` over IPC before the assertion. Controller sent SIGKILL to that still-running child only. |
| 06:37:27.638 | A exited `(null, SIGKILL)`. Four nodes committed: `input → reproduce → diagnose → repair`. C was `after_superstep`, next `[verify]`; no finish. |
| 06:37:27.639 | Post-exit inspection complete. Forked a different host B with barrier `none`, same namespace and incident. |
| 06:37:28.422–.423 | #34 reclaimed the incident; #35 `workflow.resuming` named **C**. [Host](../../src/host.ts) uses `runner.resume`, not a fresh graph start. |
| 06:37:28.430–.433 | #40 verification re-entered; #43 and #49 committed progress; #51 terminal checkpoint **F** (`finished`, next `[]`); #52 `workflow.finished`. |
| 06:37:28.435–.446 | B returned `simulated: true`, `status: resumed`, checkpoint F. Exit `(0, null)` at .445; final inspection complete at .446. |

First fork to second exit: **2.173 s** by UTC timestamps (2.170 s monotonic). Restart fork to exit: **0.806 s** monotonic. The **797 ms** between audit #33 and #34 includes startup and inspection; it is not measured outage duration or a recovery SLA.

| Cumulative audit counts | After kill | After resume |
|---|---:|---:|
| Incident rows | 1 | 1 |
| Starts each: input, reproduce, diagnose, repair | 1 | 1 |
| Repair planned / started / recorded | 1 / 1 / 1 | 1 / 1 / 1 |
| Verify starts / verification entries | 1 / 1 | 2 / 2 |
| Final starts | 0 | 1 |
| Checkpoint commits | 4 | 7 |
| Workflow resumes / finishes | 0 / 0 | 1 / 1 |
| Audit rows | 33 | 52 |

## Identity and digest record

Same synthetic namespace `test-ac36eb88-988d-471e-90c9-dc89f2947af6`, incident/journal key `1:42:1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`, graph `dawnproof-fixture` / `fixture-v1:omega-1.4.0`. The host claim and Omega execution ID changed; the **job** did not. The explicit checkpoint reference, unchanged input, graph fingerprint and recorded repair receipt link the executions.

```text
A  workflow_run_fa30a8b7-1f09-421e-b25e-94ae4e11f723
C  workflow_checkpoint_24dfabff-74e8-4686-9910-2e2784c1dfd6
B  workflow_run_91d4aad2-d1ec-48bf-a716-c793f62d0922
F  workflow_checkpoint_6a965882-f972-43ab-8636-e4070dcf7f2b

Omega graph fingerprint  e9d117406cb64b71e943f3f62ff054b30e8ae67d07be2fb06393bf7679d1a996
SHA-256
input JSON               5e134fdb38e89be9ddd289d5ceaf34695668119b1ed6a2903efcfcdee9e7ae59
simulated change         7dfd1f48c4710bbe0e3a93a085389f4d31833a3cf51009823c6f5351238bf783
repair.recorded detail   667456f385f919174bcc2bed0e883ebeeaa4ca69f2b80b0f8193131a07a73ce0
C snapshot               f0886ba9496494eb4eff9ae13fb25ed2ffd66fdfb1f97c37ca5f9b2db99473b7
F snapshot               6e33d4fd63cdf83520c4b55f68607605c37e190dfac2a2155f16833f35808c68

dist/test/child.js       834f4b960dd30f2b47df92e673de787cf496e0661fa3c4f06ffcf70064aacc08
dist/src/host.js         a8b64beab9daa3058647e5e60062bd4bf1059126c39aacdd65c4dcc2a1f49348
dist/src/store.js        ac126c17710851b4c4581b8e2e6701bd057a6c00c8f80a21f64e1be2a9d5c86f
dist/src/workflow.js     f00aec59bd0af7a7bc6131cb83169b51a07f80e40f9de7c672300d8bf7a798e2
dist/src/fixture.js      c30a454eb41d55720091f495b77df56fc6df63e33f4a6b6c7b0827be3e4f69ad
dist/src/fixture-worker.js cadcb44d281beca8e1de029a2ff6ee394d55b4caf678642f6418a93a933f3e49
dist/src/state-path.js   41be8808f107ccd6f0f32482a66d7d210340bc01e965234400ba788b9f7a19d7
```

The compiled hashes matched before and after. IDs and snapshot/receipt hashes are run-specific, not independent attestations. To reproduce the behavior for a separate recording on approved synthetic scratch, use the [existing focused regression](../../test/crash-recovery.test.ts) after a reviewed build: `node --test --test-name-pattern='SIGKILL in verification' dist/test/crash-recovery.test.js`. It also checks lock exclusion and a duplicate invocation; those extra checks were **not** part of this standalone drill. Show the new IDs and timestamps, the saved frontier, restart and per-step counts. Do not stage an interruption in an [official window](overnight-readiness.md). A crash during an unreceipted writer is a different case: quarantine, not automatic retry. This result does not establish exactly-once external effects.
