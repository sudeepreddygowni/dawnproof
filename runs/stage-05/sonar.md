# Stage 5.1 — SonarQube Cloud read-only snapshot

**Failed, not neutral.** At `2026-12-18T09:32:25.039Z` the [live collector result](sonar-evidence.json)
for organization `sudeepreddygowni`, project `sudeepreddygowni_dawnproof`, `main`, matched
the requested SHA `d97abf5d20e5b901201256f64fabd243b4a608cb`. The latest of two analyses was
`c53e0a79-3e7f-471f-b00d-7668da46abff` at `2026-12-17T09:50:34Z`, about 23 h 42 min earlier.
Both latest-analysis reads agreed on ID, date and SHA. This covers that commit, **not**
the dirty working tree, a PR or a subsequent branch head. Recheck the GitHub head separately.

The analysis-ID gate was `ERROR`: **new reliability rating 3, maximum 1**. New security
and maintainability ratings were both 1 (maximum 1), new duplication 0% (maximum 3%) and
new security hotspots reviewed 100% (minimum 100%). No coverage condition was returned.

| Overall measures | Result |
| --- | --- |
| Non-comment lines of code (`ncloc`) | 1,906 |
| Issues / bugs / code smells | 2 / 1 / 1 |
| Vulnerabilities / security hotspots | 0 / 0 |
| Duplicated lines density | 0% |
| Coverage, lines to cover, uncovered lines | Requested but absent; not zero and not evidence of coverage |

Two open **MAJOR** issues were visible, both in TypeScript. `S5850` (`BUG`, `src/github.ts:24`)
concerns regex grouping; `S8786` (`CODE_SMELL`, `src/evidence.ts:16`) concerns regex runtime.
The condition is on the aggregate rating; this snapshot does not attribute it to an individual issue.
No issue was changed. The previous Stage 3 `NONE` is not the current result.

## Read path and limits

The existing SonarQube MCP connection resolved the project, listed only `main` (LONG, main),
and confirmed the gate by analysis ID, branch measures and open/confirmed issues. The [collector](../../src/sonar.ts)
used five public GETs with no token. No new credentials, scan, settings change, paid request or inference.
Cloud's [Web API](https://docs.sonarsource.com/sonarqube-cloud/appendices/web-api) documents bearer
authentication and HTTP 429; the live [service definitions](https://sonarcloud.io/api/webservices/list)
were consulted for the following V1 contracts on 2026-12-18:

- [`project_analyses/search`](https://sonarcloud.io/web_api/api/project_analyses/search): fixed project, explicit branch, `p=1&ps=1` before and after. No branch-to-PR fallback.
- [`qualitygates/project_status`](https://sonarcloud.io/web_api/api/qualitygates/project_status): `analysisId` only. The response does not normally echo the ID; binding is by request. Only `OK` with a matching usable analysis and positive `ncloc` can pass. `WARN`, `NONE`, missing or malformed responses never pass. An OK gate alone would not prove coverage.
- [`measures/component`](https://sonarcloud.io/web_api/api/measures/component) and [`issues/search`](https://sonarcloud.io/web_api/api/issues/search): project, branch and requested metrics or `resolved=false` with organization. These are live branch data, not immutable per-analysis records. Rechecking the latest analysis detects supersession, not concurrent issue edits.
- [`ce/task`](https://sonarcloud.io/web_api/api/ce/task): requires an actual task `id` and Execute Analysis permission. No trusted scanner receipt was available; anonymous `ce/component` returned 401. **No live task status was inferred or queried by guessing an ID.** The optional task path is tested offline only: at most three polls, then require the task's `analysisId` to match the latest branch analysis. Task success is not gate success.

Per collection: 8 s per request including body, 1,000,000 bytes each, no redirects, at most four
50-issue pages and 8 branch GETs (11 with a task). No automatic retry on throttling; `retryAt`
is UTC epoch milliseconds. A caller must supply the trusted branch/head and enforce the overall
budget. Tests use injected responses, not live reads. No claims about in-flight scans or scan mode.

## Entitlement and gaps

The public organization response did not disclose a subscription; one analyzed branch does not
prove a plan. The [plan comparison](https://docs.sonarsource.com/sonarqube-cloud/administering-sonarcloud/managing-subscription/subscription-plans)
lists Free as main-only for branch analysis, PRs targeting main only, up to 50k private LOC and
five members; public projects are unlimited. Team/Enterprise support additional branches, and
OSS allows unlimited branch/PR analysis for public projects only. The [PR guide](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/pull-request-analysis)
uses the stricter wording “merged into the main branch” for Free. Do not assume pre-merge feedback.
[Branch analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/branch-analysis/branch-analysis)
also rules out non-main branch analysis with automatic analysis. Verify actual plan and mode with
the owner before relying on either feature. [Scanner proposal](scanner.md) is documentation only.
