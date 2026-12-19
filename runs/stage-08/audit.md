# Stage 8.0 · pre-implementation inventory

Base `56ca879f2ec210a1d32b5c29faccdf674fdba827`, main tracking origin/main. Existing untracked `apps/web/.env.example`, `runs/stage-06-5/final.md` and `runs/stage-07-1/` excluded. Local prior acceptance (`runs/stage-07-1/README.md`, outside this inventory) applies: pilot paused, live worker and inference prohibited, production state untouched.

| Surface | Baseline classification | Smallest connection |
|---|---|---|
| Landing, themes, workflow interaction, navigation, local import, JSON and Markdown exports | Operational | Keep public root and reviewed assets. Add explicit link to separate private route. |
| Overview, shifts, agents, verification, simulated candidate, recorded reports and incident drawer | Recorded demonstration only | Keep bundled projections out of private data; reuse visual tokens. |
| Next App Router on Vercel, independent web lockfile, local fonts, CSP | Partially implemented | `output: 'export'`, no handlers, only production URL metadata. Use Next server output for same-origin API, retain offline public QA. |
| Identity, sessions, workspace ownership, hosted control persistence | Missing | No integration found in app configuration or code. Add OAuth, protected routes and transactional control database. No assumption about external accounts. |
| Omega `schedule`, `pollWorkflow`, `NightStore`, owner heartbeats, `report` | Implemented but not connected | Keep native graph, SQLite checkpoint owner and request meter on outbound runner. Never open engine databases from Next. |
| GitHub HTTP / required Actions checks and SonarCloud | Partially implemented | Fixed repo ID, workflow and project. Separate explicit monitoring target from immutable repair pins; recheck branch and SHA. |
| Control contract, terminal report manifest, status projections | Implemented but not connected | Narrow wire actions to monitoring; bind owner, runner, request identity and deadline. |
| Pairing, revocation, leases, stop requests, persistent authenticated history | Missing | Add single-use pairing, outbound lease/heartbeat, private reports and audit. |
| Worker, candidate authorization and publication | Operationally blocked | No attested runtime, supported authentication or private-state transition. No credential, write, diagnosis or repair command. No genuine candidates. |
| Future AGI evaluation | Operationally blocked | Reserved for Stage 9. |

Read `src/{night-state,night-workflow,scheduler,heartbeat,reporter,verification,control-contract,boundary,publication,github-http,hosted-ci,sonar,state-path}.ts`, repository and Daybreak docs, frontend layout, components and tests. Root CI installs only root dependencies and runs offline tests. Web QA intercepts exported files; it cannot alone exercise dynamic routes. The two builds must remain independently installable.

Baseline unpiped: strict build exit 0 (1.098 s), offline tests exit 0 (34.872 s wall, 191/191, 33.774 s test time); combined timed-command badge inconclusive but test summary and exit observed. Web typecheck 1.223 s, 7/7 unit tests 0.462 s, export build 6.363 s, each exit 0. Initial browser launch/cleanup failed under process confinement (`kill EPERM`); not a pass. Baseline recovery with normal browser process access and `DAWNPROOF_RECORD=0 npm run qa` passed 11/11 in 1.2 min (exit 0).
