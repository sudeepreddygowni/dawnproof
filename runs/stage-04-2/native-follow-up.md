# Stage 4.2 — native follow-up and independent work

**Decision: reject native Omega alone on the shared Mac. Keep live repair disabled.** The 30-minute follow-up started at 08:58 UTC on 2026-12-18. The decisive control completed at 08:59:31 UTC. No reason to spend the rest of the window repeating it. No reinstallation: the ignored project executable still ran as Node v26.13.1 and npm 11.20.0. See the [checksum, linkage, installation record and original baseline](README.md). The unrelated invocation from the home directory was not needed to restore this repository.

## Acceptance after Terminal.app

These native observations were supplied by the operator as a summary, not as retained raw JSON. They differ from the [development session's exit 71](../stage-06-5/history.json). No additional native run was assumed.

| Control | Result | Scope |
| --- | --- | --- |
| Candidate workspace writes, private temp, isolated environment | Operator reported success | Synthetic workspace only; not a guarantee of account isolation. |
| Host and port restrictions, direct network denial | Operator reported success | Loopback, not the real provider. |
| Outside reads | **Failed** | `outsideReadDenied=false`; consistent with the SDK's explicit `unenforced` declaration. An allowlisted executable can still read outside the work tree. |
| Policy integrity and unrelated-process sentinel | Not independently confirmed | No individual result supplied. A sibling policy-file canary alone cannot prove integrity of the enforcing process. |
| Timeout and cancellation | **Failed for the execution tree** | Detached marker observed in both cases. The confinement harness exited 1. Even if the initial child stopped, the deadline was not enforced over all descendants. |
| Shell denial | Operator reported effective | Also independently checked against a disposable CLI profile. |
| Confined Tirion | **Failed the end-to-end check** | CLI 75, harness 1. This is a transport failure, not the nested Seatbelt startup error. Neither model access nor a repair was tested. |
| Host death / duplicate prevention | 12 SIGKILL tests pass | Durable synthetic recovery, not a live orphan-reaping guarantee. |
| Freshness, authenticated provider/model, live candidate and remote verification | Not attempted | Gate remains closed. |

### Why the Tirion probe exited 75

1. The [probe](../../test/first-light-tools.ts) points a disposable compatible profile at `127.0.0.1` on a random port. It expects one synthetic request and a deliberate HTTP 503 (Tirion exit 1; harness exit 0). No inference service is behind that address.
2. Installed Tirion `0.4.0.980+ed94bc524628`, bundled `models/local-and-offline.md` (chunk `1871041031bb3e08`): loopback destinations always bypass the proxy variables, even with `NO_PROXY` unset. The [target-specific control](route-target.json) gave Tirion all six upper/lowercase proxy variables pointing at a non-forwarding local listener. The sink got its one direct request. The proxy saw one connection, but **zero HTTP or CONNECT requests to the sink**. No other destination was logged or forwarded. The [initial connection count](route-control.json) alone would have been inconclusive.
3. Omega core 1.4.0 `dist/sandbox-network-confinement.js`, `seatbeltNetworkRules` and `egressProxyEnvironment`: macOS egress permits only the proxy's listening port. The allowlisted destination port is authorized **at the proxy**, not for direct connections. The synthetic Node canary explicitly speaks to that proxy. Tirion connects directly to the loopback sink instead, a route the native control demonstrated was denied.
4. Tirion bundled `troubleshooting/providers.md` (chunk `904e98ed40ce11d2`) maps exhausted connection attempts to 75, normally `connection_lost`, distinct from a terminal HTTP refusal. The exact native classification and OS errno were not retained; cancellation can also yield 75. The routing conflict explains this result without diagnosing credentials or extrapolating to non-loopback HTTPS. Do not relax the network boundary to make this probe green.

### Cleanup versus containment

The [canary](../../test/omega-canary.mjs) launches Node with `detached: true`, creating another process group. Omega `dist/sandbox.js` uses `terminateChild` with a negative PID to signal its own group on POSIX. The detached process waited 3.5 seconds, wrote its survival marker and had no more work. The [harness](../../test/omega-confinement.ts) waited 4.8 seconds after the supervisor returned, then removed its owned temporary tree. A marker proves the child outlived the deadline, not that it remained alive forever.

Two read-only process checks found **zero** matching canaries, including a second check independent of the Node path. There were zero `omega-boundary-*` roots in the session temp directory. No signals were sent. One `dawnproof-tools-*` directory dated 08:45:46 UTC predates the Terminal.app probes; it is not a detached process. It was left intact. These are observations after the fact, not PID-by-PID exit receipts.

## Shortest safe path

If available, use an already isolated, disposable physical runner with no personal data, shared mounts, developer sockets or unrelated credentials. Keep Omega as orchestrator. Require a boundary outside the worker that enforces read access, provider-only egress and a whole-job lifetime even on supervisor loss. Re-run negative controls, including a separate session and an unrelated sentinel, before supported isolated sign-in. Use an approved non-loopback test endpoint for transport validation, not a new direct exception. A standard Mac account without independent controls would not solve the observed gaps. No account, service, firewall, Homebrew, VM or Docker changes. No request for inference approval until the isolation evidence, current incident and actual provider/model are established.

## What can run now

From the repository root after the strict build:

```bash
.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin/node dist/src/main.js morning
```

This is an **offline preview**, not an overnight service. It opens the normal Watchtower store, reports counts over at most 10 polls and 20 incidents, and uses the same Omega planning path as discovery without claiming or resuming a poll. Smoke test: three recent polls, two completed, zero incidents in the default store, interval elapsed, no unattended operation. This is not a query of the separate seeded namespace. No credentials, raw logs, branch labels or model replies are included. There is no remote collector wired to this command: CI and SonarQube are unverified.

The [evidence join](../../src/morning-report.ts) and [four offline tests](../../test/morning-report.test.ts) prepare branch-scoped integration. They require the expected repository and head, exact workflow/run/attempt, complete jobs, the successful `check` job and test step, and independently a matching SonarQube project, branch, revision and analysis-ID-bound gate. Missing/stale or neutral evidence cannot establish a pass. Fixture passes do not attest remote state. The join is not an authenticity check: the next collector must obtain current target identities independently from trusted sources, reject supersession and recheck the head after collection. Do not treat a branch's current gate as evidence for an arbitrary SHA. Keep PR and branch evidence separate.

Next: implement those read-only collectors with bounded credentials and reviewed access; keep scanner configuration and remote writes separately authorized. Add overnight execution only after explicit operating windows, budgets and approval. [Offline suite](integration-tests.txt): 62 passed, zero skipped/failed/cancelled, including all 12 hard-termination tests. No live inference, publication or external scan.
