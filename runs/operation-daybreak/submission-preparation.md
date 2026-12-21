# Dawnproof — Autonomous Engineering, Verified by Morning

**Team Nullshift · Draft, not a submission.** [Repository](https://github.com/sudeepreddygowni/dawnproof) · [Main gate](https://sonarcloud.io/summary/overall?id=sudeepreddygowni_dawnproof&branch=main) · [Recorded public demo](https://dawnproof.vercel.app) · [Acceptance](acceptance.md)

## Form answers

**Chore.** Returning to CI and quality dashboards means deciding which signals describe the same revision, which issues are still open and what someone needs to do next. Dawnproof turns the observations into a morning decision queue. It carries unresolved work forward without opening a new attempt for every poll.

**Agent handoffs.** Watchtower binds GitHub Actions and SonarQube observations to a head. Diagnostician compares the evidence and routes security review, investigation or refresh; a coincident gate failure is not proof of root cause. In a separate, admitted workflow the Tirion worker would receive a scoped task, never authority to approve it. Verifier reconstructs and checks a candidate independently, keeping local and hosted conclusions distinct. Reporter projects receipts into a scorecard, failures, limitations and priorities. Not every poll executes all five roles.

**Sponsor use.** We used Tirion to develop, review and test the project, including an isolated Slack implementation. We have not demonstrated Tirion producing an autonomous repair. Omega runs real tool and agent steps, records checkpoints and resumes interrupted work. The host handles sleep and deadlines. The two monitor agents are deterministic policy providers, not hosted inference. SonarQube supplies revision-bound gate conditions and issue signals to triage. A green main gate never certifies an unpublished candidate. [Native execution](omega-integration.md) · [Quality evidence](sonarqube-baseline.md).

**Execution scope.** The independent runtime uses a persistent Node host and Omega’s due-time planner. Two deterministic policy agents inspect public `main`; there is no model or repair allowance in this mode. The sealed engine and the observed repository can have different revisions. Name both. Qualification for this scope is not confirmed.

**Morning Report.** The existing [attended example](../stage-05/morning-report.md) is not the submission report. Do not submit a private Slack link as the only evidence. After a qualifying run, verify timestamps, gaps, identities, receipts and report metrics against durable state. Compare `briefing-<id>/manifest.json` with the terminal ledger and file hashes. Review `run-log.jsonl` and `public-briefing.md` for publication under `runs/`. Open the script-free `morning-report.html` locally; publish a copy only after checking all displayed fields, links, embedded data and provenance. Never upload the entire private directory. Include Slack evidence only if actually delivered and confirmed. No official log, report or video URL yet.

**Tirion feedback.** Worktree isolation let us integrate notification changes without racing shared builds. Long-session limits and interrupted tasks made explicit checkpoints essential. A clear per-checkout writer lock, earlier quota warning and a credential-warning view linking to the tool and credential class without revealing the value would make recovery safer.

**Omega feedback.** The native checkpoint frontier let us kill and resume immediately after intake without redoing it. The hardest part was reconciling that frontier with external actions: a missing HTTP response cannot tell us whether a message arrived. An example combining a persisted effect intent, an ambiguous reply, restart and human reconciliation would help. Keep the distinction between a due-time planner and a persistent host explicit.

## Recording plan · 2:55 maximum target

Use a private, approved rehearsal environment and a clean terminal. Record actual output, not recreated text. Crop paths, account data, private prompts, credentials, notifications and raw logs. Do not interrupt an official interval for this drill.

| Time | Shot and narration |
|---|---|
| 0:00–0:20 | Show a real workflow and gate at the same revision. Explain why a dashboard alone doesn't tell the next engineer what to do. |
| 0:20–0:40 | Show genuine Tirion edits and a build from this project, with sensitive panes hidden. Distinguish development from runtime repair. |
| 0:40–1:15 | Show the actual Omega graph and committed Watchtower selection and triage route. Label synthetic fixtures on screen. Explain why repair stayed blocked. |
| 1:15–1:45 | After `npm run build`, run `node --test --test-name-pattern='committed Watchtower' dist/test/continuous.test.js`. Show SIGKILL, matching `checkpoint` and `resumedFrom`, same run ID, one resume, six polls and twelve reservations. This is a real termination with a simulated clock and providers. |
| 1:45–2:25 | **Pending:** show the actual overnight handover, elapsed and continuous time, one evidence trail, what went wrong and the next decision. Show Slack only after confirmed delivery. |
| 2:25–2:45 | **Pending:** show the public timestamped log, exact released revision, hosted CI and matching gate. Distinguish the recorded website from a production login. |
| 2:45–2:55 | Close on Dawnproof and the public repository. Check final duration and unauthenticated video access. |

## Optional announcements · draft only

**LinkedIn:** I built Dawnproof to answer a morning question: which checks describe the same commit, and what still needs a human? Tirion helped me implement the system. Omega coordinates evidence collection and triage, and SonarQube helps decide what warrants review. The demo separates a real process restart on simulated inputs from read-only monitoring. Autonomous repair remains gated by isolation. https://github.com/sudeepreddygowni/dawnproof

**X:** Dawnproof turns GitHub Actions and SonarQube evidence into morning decisions. Built with Tirion; Omega checkpoints the work. A passed check on the wrong commit isn’t proof. https://github.com/sudeepreddygowni/dawnproof

## Release checks

[Rules](https://www.wemakedevs.org/hackathons/nightshift/rules) and [FAQ](https://www.wemakedevs.org/hackathons/nightshift) checked 21 December. Public repo created 17 December 07:46:45 UTC, earliest reachable commit `0c8957b` at 13:16:47 IST, MIT license. Confirm team registration, personal authorized resources, code/agent and Sonar project creation during the event, and whether deterministic Omega policy agents qualify. No guarantee. Require six consecutive unattended hours of meaningful work; no prompts, clock acceleration, stitching or uptime substitution. Show a working pull-the-plug test, leave the event gate unchanged, finish the feedback form and verify every public link signed out. Owner target 23 December 18:00 IST; deadline 23 December 23:59 IST.
