# SonarQube Cloud CI-based analysis — proposal only

No scanner job, token, project change or quality-gate change was made. The existing
local workflow is deliberately secretless. The previously observed `NONE` result
is not a pass. Vortex remains out of scope.

1. Confirm project `sudeepreddygowni_dawnproof`, organization `sudeepreddygowni`,
   plan eligibility for PR analysis, and the current analysis method in Cloud.
   With separate approval, coordinate switching **off automatic analysis** before
   activating CI-based scanning. Do not run conflicting analysis modes.
2. Use the official `SonarSource/sonarqube-scan-action` pinned to a reviewed
   release commit, after the required CI checks. Use full SCM history (`fetch-depth: 0`),
   `persist-credentials: false`, minimal `contents: read` permissions and project-scoped
   analysis credentials. Create a protected GitHub Actions secret `SONAR_TOKEN` and
   pass it only to the trusted scan step, never to test or application processes.
   Keep fork code out of privileged jobs; do not run it via `pull_request_target`.
3. Configure `sonar.organization`, `sonar.projectKey`, `sonar.sources=src`,
   `sonar.tests=test`, the TypeScript config and, once generated from real tests,
   `sonar.javascript.lcov.reportPaths` for the actual LCOV file. Do not fabricate
   coverage or lower requirements. Automatic analysis does not import coverage.
4. Configure `sonar.qualitygate.wait=true` and a bounded `sonar.qualitygate.timeout`
   (e.g. 300 seconds). Fail on a failed scan, timeout or negative gate. Require the
   expected project, provider, branch/PR and exact revision before attributing a
   pass. A neutral, absent, stale or skipped check never verifies a candidate.
   Review required checks with the maintainer before any remote changes.

Official references: [GitHub Actions](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/github-actions-for-sonarcloud),
[automatic analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/automatic-analysis),
[gate waiting](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/other-cis),
[PR analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/pull-request-analysis).
