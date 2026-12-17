# Stage 03 — execution evidence

**Gate: local checks passed; live failed-run diagnosis remains unverified.**
Evidence here is separate from the preserved Stage 1–2 transcripts. No repair or publication is authorized.

## Evidence and commands

Run from the repository root. Installation used the existing workspace cache. The
baseline and the final clean runs used these commands (each exited 0):

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund --cache .npm
npm run build --cache .npm
# Baseline before implementation: 11 passed
npm test --cache .npm
# Final after review: 32 passed, 0 skipped, 0 failed
npm test --offline --cache .npm > runs/stage-03/tests.txt
git diff --check
```

For a fresh clone without a populated cache, use the networked npm ci command
in the project README. The final [test transcript](tests.txt) includes generated
IDs and timestamps. Use a new output location for later evidence; do not overwrite
this record. The following are historical executions, **not** steps of ordinary CI.

| Command | Exit | What actually ran |
| --- | ---: | --- |
| `gh api repos/sudeepreddygowni/dawnproof --jq '{id,full_name,default_branch,visibility}'` | 0 | Authorized read: public repo 1500331709, main |
| `gh api 'repos/sudeepreddygowni/dawnproof/actions/runs?per_page=25&page=1' --jq '{total_count, failures:[.workflow_runs[] \| select(.conclusion=="failure") \| {id,run_attempt,head_sha}]}'` | 0 | No runs or failures |
| `tirion ci status --json` | 0 | No local CI configuration before Stage 3; not a green pipeline |
| `node dist/src/groq.js > runs/stage-03/probe.json` | 0 | [Live Omega/Groq schema probe](probe.json), one request, 256-token output ceiling |
| `node dist/src/main.js discover > runs/stage-03/discovery.json` | 0 | [First public GitHub read](discovery.json): zero runs |
| `node dist/src/main.js discover > runs/stage-03/duplicate.json` | 0 | [Fresh process inside five minutes](duplicate.json): not due, no request |
| `node dist/src/main.js inspect > runs/stage-03/inspection.json` | 0 | [Local poll and native Omega events](inspection.json), including six checkpoint commits |
| `node dist/test/live-sample.js > runs/stage-03/live-synthetic.json` | 0 | [Live Groq, synthetic GitHub case](live-synthetic.json), one request, 1,024-token output ceiling |
| `node dist/src/main.js discover > runs/stage-03/final-discovery.json` | 0 | [After review](final-discovery.json): interval elapsed, zero runs |

The authenticated Groq model catalog returned HTTP 200 and listed `openai/gpt-oss-20b`.
The two inference requests were bounded at 20 seconds each. No token values, headers,
raw transcripts, private state files or signed log URLs are included. The synthetic
case is defined in `test/github-fixtures.ts`: job 77, step 3, line 1, compiler signal
TS2322. The model selected TypeScript and cited that observation. The host derives
hypothesis wording, uncertainty, reproduction guidance and paths. It did not check
out a commit. The saved result was revalidated offline after hardening without a
third inference. It is not a finding against Dawnproof's real source.

## Architecture and recovery

- Existing Node 26.13.1, npm 11.20.0, TypeScript 7.0.2 and official Omega core/SDK
  1.4.0. No new packages. All 27 lock entries use the official registry and SHA-512
  integrity metadata. The baseline lockfile is present locally, not yet committed.
- `src/watchtower.ts` uses native Omega graphs: list tool → deterministic Watchtower
  agent → bounded collection tool; separate tool-free Diagnostician agent → output.
  `src/watch-store.ts` calls `planOmegaDurableTaskSchedule` on injected time. Epoch
  IDs identify due times, not necessarily actual start times. An external invocation
  is required. Exclusive SQLite locking, synchronous checkpoint/event transactions,
  model claims and evidence digests protect a single-host process. Successful
  diagnosis checkpoints resume via `AgentWorkflowRunner.resume`, not a new call.
- In the final tests a real child host died by SIGKILL while a **scripted** provider
  was in flight: one start, blocked on restart. A separate child died after its
  diagnosis checkpoint: restored `workflow_checkpoint_9f578bc3-4f19-4dc2-88fd-2b67f51e062c`,
  only one model start, then finalized after checking current mock GitHub state.
  The original fixture crash tests also passed. No paid crash test was performed.
- Local CI: `.github/workflows/ci.yml` uses SHA-pinned checkout v7.0.1 and setup-node
  v7.2.0 verified against the official GitHub repos. Ruby YAML parsing and local
  assertions on permissions, pinning and commands passed. `actionlint` was not on
  PATH. GitHub-hosted Linux execution has not occurred. [Sonar proposal](sonar.md).

## Adversarial review and boundaries

A focused independent static review found six issues, now covered by regression
checks: recheck freshness after recovery, persist skipped stale candidates so the
next poll advances, never treat absence from truncated pagination as supersession,
isolate deleted branches, share GitHub cooldowns across commands and require
coverage of every failed job before accepting confidence. Additional checks cover
malformed model replies, invented references, poisoned logs, cross-origin redirects,
timeouts, concurrency, and one transient GET retry.

Remaining limitations: this is a bounded recent-window scanner. Older runs can
age out, log prefixes can miss late errors, patterns can misclassify text, and a
branch may change after the final read. Missing or incomplete evidence cannot
establish a root cause. Storage is local and not encrypted. Blocked cases require
manual investigation; there is no automatic paid retry. Actual Actions job/step
payloads, log download permissions and redirect hosts remain untested on a live
failure. No remote settings, branch, PR, Sonar mode, Vortex or live repair changed.
`AGENTS.md`, `MASTER-PROMPT.md` and `docs/00–12` were absent in the checkout.

Stage 3 files: `package.json`, `README.md`, `.github/workflows/ci.yml`,
`src/{state-path,evidence,github-http,github,groq,diagnosis,watch-store,watchtower,main}.ts`,
`test/{github-fixtures,github.test,watch-safety.test,watchtower.test,diagnosis-child,live-sample}.ts`
and `runs/stage-03/`. Existing fixture tests and `runs/stages-1-2/` were preserved.

Next: validate a naturally failing eligible run before calling the end-to-end gate
complete. After separate Stage 4 approval, prove isolated Tirion worker credentials,
workspace confinement, cancellation and orphan reconciliation before any real edits.

References: [Omega Groq](https://docs.futureagi.com/docs/omega/integrations/models/groq/),
[Groq models](https://console.groq.com/docs/models), [Omega scheduling](https://docs.futureagi.com/docs/omega/cookbook/41-nightly-scheduled-agent/),
[GitHub runs](https://docs.github.com/en/rest/actions/workflow-runs), [jobs and logs](https://docs.github.com/en/rest/actions/workflow-jobs).
