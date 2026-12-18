# Stage 3.5 and 4 evidence

**Stage 3.5 accepted. Stage 4 partial.** The live evidence ends at reproduction.
The only candidate here was produced by a deterministic child, not by Tirion.
This was a deliberately seeded demonstration defect, not a production incident.

## Evidence chain

| Artifact | What it establishes |
| --- | --- |
| [Approvals](approvals.json) | Human response times and narrow scopes, reconstructed from the session. No live repair approval. |
| [Baseline](baseline.json) | [Hosted CI 50024788662](https://github.com/sudeepreddygowni/dawnproof/actions/runs/50024788662) on `main`, `d97abf5`, job `check` passed. This did not test the subsequent local changes. |
| [Seeded CI](seeded-ci.json) | [Hosted CI 50025877050](https://github.com/sudeepreddygowni/dawnproof/actions/runs/50025877050) on `demo/seeded-currency`, orphan commit `9fde94430f3e36207758b3e9e5d869bc6afd6564`. Job `154210817266`, step 4 failed. Initial private-email push rejected by GitHub; separately approved noreply commit published. |
| [Discovery](seeded-discovery.json) | Scheduled Watchtower poll scanned two runs, collected one seeded incident; immediate second poll `not_due`. Two typed log observations survived; no raw log. |
| [Diagnosis](seeded-diagnosis.json) | One approved Groq `openai/gpt-oss-20b` call. Medium confidence, test category, cited job lines 170 and 179. No root cause or file attribution inferred from the log. `provider.started` to `diagnosed`: 749 ms, including persistence. Token totals and billing not recorded. |
| [RepairTask](repair-task.json), [reproduction](seeded-reproduction.json) | Last observed eligibility, isolation not attested. Verified seed blobs. Two local preflight reproductions, latest strict compile 0, test 1 (`30 !== 300`). Pending, no live launch claim. |
| [Fixture summary](../stage-06-5/history.json), [actual stand-in diff](fixture-candidate.diff) | `simulated: true`. Native workflow events and checkpoint IDs, supervised child, policy-accepted patch, unchanged test and compile results, terminal local verdict. The diff uses `original/` and `candidate/` prefixes. No remote pass. |
| [Tests](tests.txt) | `npm test --offline --cache .npm`: strict build plus 57 deterministic passes, including eight Stage 4 SIGKILL boundaries. Search for `"boundary"` for individual outcomes and starts. |
| [Architecture, isolation and recovery](security.md) | Launch constraints, unsupported cases, review findings, Vortex and remaining gates. |

Tirion `ci status --json` identified both hosted runs; `gh run view` supplied terminal metadata. Watchtower fetched run, attempt, branch and job evidence separately. Timestamps in Watchtower exports are Unix milliseconds, newest first. Repair events are ordered by `seq`, with UTC `at`, `kind` and a kind-specific `detail`; the first event holds the v1 task. The `patch` event only exists after the independent policy passes. Missing receipt, usage or checkpoint data is not zero or success.

## Local operation

Run from the trusted project root with Node 26, npm 11.20.0 and locked dependencies (see [setup](../../README.md)). Build first. These commands do not publish anything.

```sh
npm run build
npm test --offline
npm run --silent repair -- fixture
node --test dist/test/repair.test.js
```

`fixture` replays the sanitized incident and diagnosis, validates pinned copies from `test/data/seed/` and creates a fresh private test namespace. It uses no GitHub credentials, inference, or live state. Its JSON includes `patch.detail.diff` (the `detail.diff` of the event with `kind: patch`), `before`, `after` and `receipt`. The full fixture transcript contains supervisor handles and stays local. The linked summary omits them.

The following live incident commands require the original private Watchtower database and, for preparation and reproduction, the pinned commit object. A fresh clone with only checked-in evidence should use `fixture`. `eligible`, `prepare` and `reproduce` make bounded GitHub GETs; they never request inference. Do not reconstruct live authorization from the exported files.

```sh
npm run --silent repair -- eligible
npm run --silent repair -- prepare
npm run --silent repair -- reproduce
attempt=ad52611ff4941d2a10b6f12a180b02e7cd0ab4a5d06befae1184788763566025
npm run --silent repair -- inspect "$attempt"
npm run --silent repair -- reconcile "$attempt"
```

- `inspect` displays the ledger including any candidate evidence. `reconcile` can finalize failure or quarantine and never launches a worker. A successful receipt alone remains pending until verified. Both require the owner lock to be free.
- `npm run --silent repair -- cancel "$attempt"` persists an attempt-specific stop request even while locked. Use only to stop that owned attempt. It does not signal a PID, clear quarantine or undo edits.
- Reserved launch: `npm run --silent repair -- live "$attempt"`. **Blocked on this host**, even with the correct ID. It is not an approval mechanism. Do not run it as an isolation probe. An audited runner and a fresh, specific human authorization are required before enabling it. No live Tirion session, model result, live candidate, post-repair live tests, remote quality result or PR exists.

The original seeded ingestion used `node dist/src/seeded.js discover` and a separate, explicitly approved `diagnose` with the exact SHA. The latter can spend inference allowance; it is not a replay command. Ordinary CI never runs either operation.
