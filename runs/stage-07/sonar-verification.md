# Stage 7 · Candidate verification

**No remote candidate was verified.** The publication and verification tests use synthetic GitHub and SonarQube responses. No scanner was launched, no project setting, plan, workflow or gate changed, and there is no candidate analysis ID to report.

## Read-only observations · 18–19 December 2026

SonarQube MCP resolved `dawnproof` to `sudeepreddygowni_dawnproof` in `sudeepreddygowni`. Branch discovery listed one long-lived branch, `main`, with gate `OK` and analysis date `2026-12-18T15:48:06+0000`. The explicit short-branch query and pull request listing both returned zero results. This inventory does not establish the subscription tier, analysis mode, commit SHA or entitlement to analyze a candidate. A main-branch result cannot substitute for one.

[SonarSource's branch analysis guide](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/branch-analysis/branch-analysis) says Free is main-only for branch analysis, lists Team and Enterprise for other branches, and says automatic analysis does not provide this branch analysis. The [subscription table](https://docs.sonarsource.com/sonarqube-cloud/administering-sonarcloud/managing-subscription/subscription-plans) additionally describes a distinct OSS plan with unlimited branch and PR analysis. A public repository alone is not evidence of an OSS subscription. Short-lived branches and PRs can have new-code-only semantics. No project plan was inferred from the inventory, nor was any upgrade, trial or provisioning requested.

The [Free PR restriction](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/pull-request-analysis) does not establish support for this non-main seed target. If unavailable, keep remote quality unverified; a separately approved independent local scan or review remains supplemental, never a hosted pass. Do not merge the seed or change the main definition to obtain a check.

## Verification contract

- The publisher checks the exact remote commit, tree, branch and approved base. The verifier binds only that commit to the independently checked local candidate. The ordinary `main` contract is separate.
- `candidateReaders` runs the existing read-only collectors without pinning an old Actions run. Required workflow identity, latest run and attempt, job and ordered steps, branch head and an **attested checkout SHA** must refer to the candidate. A main push, the seeded failure, and a default PR merge checkout do not qualify. See [publication constraints](github-publication.md).
- Sonar requests are branch-scoped to this project; PR results are not silently promoted to branch results. The collector binds the latest analysis ID, revision and time, reads the gate by ID plus bounded measures and unresolved findings, then rechecks the latest analysis. Both candidate scan observations and any successful compute-engine task must also explicitly echo the candidate branch. Missing echoes remain unverified. An explicitly trusted compute-engine task ID, if supplied to the collector, must resolve to the same analysis. A pre-commit analysis or changed analysis is stale; missing, neutral or empty-code results are not passes. Gate `ERROR` blocks the candidate.
- A candidate pass needs fresh receipts (at most five minutes old and not future-dated) and a second consistent pair of observations. A newer passing rerun or scan on the **same** commit invalidates the previous pair. The publisher rechecks the live refs and any draft before returning evidence. These are observations, not distributed locks. On restart, collect again rather than serve a historical success.

**Next decision:** independently confirm the organization's plan and analysis mode, the reviewed SHA-exact CI trigger and the candidate branch's scanner support. Any workflow change, scanner credentials or mode change requires separate approval; absence of support is a blocker, not grounds to relax the gate. No paid action is implied.
