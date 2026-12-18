# Hosted CI observations — 2026-12-18 UTC

These are fresh, read-only observations of **two existing runs**, not two new executions. [Sanitized collector output](github-evidence.json) records each run's own SHA, branch, collection time, attempt, job and steps. Both repository IDs and both head-repository IDs matched `sudeepreddygowni/dawnproof` (`1500331709`).

| Collected (UTC) | Run / attempt | GitHub-reported branch and SHA | Result |
| --- | --- | --- | --- |
| 09:31:11.313 | [50024788662 / 1](https://github.com/sudeepreddygowni/dawnproof/actions/runs/50024788662/job/154207087617) | `main` · `d97abf5d20e5b901201256f64fabd243b4a608cb` | **Passed**. Required `.github/workflows/ci.yml` (`457728724`), job `check`. All nine steps succeeded, including step 6, “Strict TypeScript build and offline tests”. |
| 09:31:13.171 | [50025877050 / 1](https://github.com/sudeepreddygowni/dawnproof/actions/runs/50025877050/job/154210817266) | `demo/seeded-currency` · `9fde94430f3e36207758b3e9e5d869bc6afd6564` | **Failed, seeded demonstration only**. Separate `.github/workflows/seeded.yml` (`457734781`), job `reproduce`. Step 4 failed; the setup-node cleanup was skipped. This is not the required CI workflow. |

## What was checked

- `tirion ci status --branch <full SHA> --json` identified each run and job at 09:28:59–09:29:02 UTC. `gh api` GETs checked the GitHub-specific workflow IDs and attempt/step metadata not exposed in the normalized status.
- `collectCI` then used GitHub REST directly, capped at 14 public GETs for the pair (12 used). Each observation read the branch-filtered run list and branch head twice, the run detail, and the full attempt-specific job list. It found no newer run for the respective workflow and branch, no attempt drift, and matching branch heads at both reads. No logs were collected. No remote writes, reruns or paid requests were made.
- In [the baseline workflow](https://github.com/sudeepreddygowni/dawnproof/blob/d97abf5d20e5b901201256f64fabd243b4a608cb/.github/workflows/ci.yml) the combined step invokes `npm test --offline`; [the test script at that revision](https://github.com/sudeepreddygowni/dawnproof/blob/d97abf5d20e5b901201256f64fabd243b4a608cb/package.json) runs the strict build before the Node tests. This is one hosted step, not two separately reported checks.

## Limits

The observations are not atomic and can go stale. They describe the historical hosted SHAs only, **not** the dirty checkout, Stage 5 changes or a repair candidate. They establish neither SonarQube status nor an overall verification verdict. The collector checks the assigned workflow ID, path, event, name, job and expected step sequence. It does not attest workflow file contents or checkout bytes on arbitrary future SHAs; in particular a PR head and a synthetic merge checkout can differ. Changes to the reviewed workflow profile or a branch listing beyond three 25-run pages require fresh review rather than an inferred pass.
