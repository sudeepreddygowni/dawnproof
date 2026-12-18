# Stage 4.2 — runtime restored for Dawnproof; live repair blocked

**Update: [native results and integration preparation](native-follow-up.md) supersede the session-only matrix below.** The operator completed both diagnostics. Native reads and detached lifetime failed. Do not repeat the install or probes.

2026-12-18, host UTC. The project runtime worked at 08:42:39. Nested confinement measurements finished by 08:53:01, within the 45-minute budget. All worker diagnostics below are synthetic and non-inference. No live claim, authentication, remote publication or privileged configuration was needed.

## Runtime and offline checks

The owner's conditional Node-only approval did not cover the native Homebrew preview. It listed `node 26.13.1_2 → 26.15.0` **and** simdutf, ada-url, libffi, merve, nbytes, simdjson, sqlite, xz and zstd. No upgrade, cleanup, symlink, shell profile or lockfile change. Homebrew Node still references missing `libllhttp.9.4.dylib` with `llhttp` linked to 9.5.0.

The separately approved project-local install used the [Node release](https://nodejs.org/download/release/v26.13.1/) and [published checksum](https://nodejs.org/download/release/v26.13.1/SHASUMS256.txt). Actual install, recorded for audit only; **do not repeat** in an existing toolchain directory:

```bash
set -eu
umask 077
cd .omega/dawnproof
mkdir toolchain
cd toolchain
/usr/bin/curl --disable --request GET --proto '=https' --fail --silent --show-error --max-time 180 --max-filesize 65000000 --no-clobber --output node-v26.13.1-darwin-arm64.tar.gz https://nodejs.org/dist/v26.13.1/node-v26.13.1-darwin-arm64.tar.gz
printf '%s  %s\n' aec2514ea1ceb2ba52455e9ec65986f6749a06dd759e5db2a72e6889668c9735 node-v26.13.1-darwin-arm64.tar.gz | /usr/bin/shasum -a 256 -c -
/usr/bin/tar --extract --keep-old-files --file node-v26.13.1-darwin-arm64.tar.gz node-v26.13.1-darwin-arm64/bin/node
```

SHA-256 check: OK. Archive 58,340,590 bytes; executable 147,366,176 bytes; ignored directory `du -sh`: 196M. No admin access. The executable reported ARM64 Node v26.13.1 and llhttp 9.4.4. `otool -L` showed system libraries and frameworks only, no Homebrew dependency. Existing npm 11.20.0 worked with this Node. OmegaRuntime and SubagentSupervisor initialized; Omega core and SDK are pinned to 1.4.0.

From the repository root in a fresh shell:

```bash
export PATH="$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin:$PATH"
npm run build --offline --cache .npm
npm test --offline --cache .npm
```

Strict TypeScript passed. [Before](baseline.txt): 58/58 in 14.261 s. [After](tests.txt): 58/58 in 14.648 s, no failures, skips or cancellations. Both include 12 SIGKILL tests: 2 workflow, 8 repair, 2 diagnosis. Unresolved claimed effects quarantine; persisted receipts can support recovery, not standalone verification. These are real host kills with synthetic effects, not proof of stopping an orphaned live process.

## Shell-free adapter

- [Launch and receipt](../../src/repair/worker.ts), [private settings](../../src/repair/worker.toml), [tests](../../test/repair.test.ts). The v1 task stays compatible. New live launch claims record tighter limits: 6 model requests, 165 s internal, 180 s supervisor. No output-schema retries. Request retries, no-progress reconnects and connection/capacity retry windows are zero. Check the effective dump rather than trusting a flag. No supported live transport was exercised.
- The worker gets the independently reproduced failure, not a replacement expression. It must inspect the source and unchanged assertion. Only `read_slice` and `apply_patch` are advertised. No shell, Git, publication, browser, computer, MCP or delegated tools. `apply_patch` still has `then_run`, so shell policy matters separately: explicit tool denial and `Bash(*)` denial. Tirion 0.4.0.980+ed94bc524628 bundled `reference/tools-file-editing.md` states that follow-ups use normal shell permissions.
- [Final control](worker-policy.json): in a disposable home with no active session grants, strict validation and dump passed; `permissions check` denied `git status`, `npm test` and `/usr/bin/true` without executing them. The real CLI made exactly one request to a local synthetic Responses endpoint which returned HTTP 503, not a model response. Only the two requested tools were present. The CLI's expected exit was 1. Alias → public ID matched; fail-on-ask and non-degradation were reported. This is not a successful edit or proof of the live provider's wire behavior. Earlier iterations: [initial](tool-check.json), [shell rule](restricted-tools.json).
- Required sandbox, workspace access, stable alias, session lookup, structured status/uncertainty, provider/model and request counts must agree. No live runner is constructed by the CLI. Omega retains graph execution, sync checkpoints, supervisor, cancellation, single launch claim and receipts. The independent verifier validates protected files, collects the patch, compiles, runs original assertions in a fresh copy and checks hashes. A local pass would not be hosted CI.

## Acceptance matrix

| Requirement | Result | Evidence or gap |
| --- | --- | --- |
| Project runtime / builds / regression | Pass | Above. System Homebrew Node is unchanged and broken. |
| Restricted CLI surface / retry configuration | Pass, synthetic only | [Policy](worker-policy.json); no inference, no live request-count claim. |
| Required outer startup | Blocked here | [Node](../stage-06-5/history.json) and [Tirion](seatbelt-tools.json): `sandbox_apply: Operation not permitted`, exit 71. No payload or request. Earlier [probe summary](../stage-06-5/history.json) and [CLI](tool-check-omega.json) agree. |
| Candidate read/write, private scratch, minimal environment | Not measured in child | Required launch failed first. No scratch or marker is not proof of denial. |
| Unauthorized reads | Unsatisfied | `describeConfinement().shell.readConfinement` is `unenforced`; the installed `sandbox-shell-confinement.d.ts` explicitly distinguishes file-tool roots from spawned commands. |
| Outside writes, policy tampering | Unverified | Seatbelt reports enforced writes; no executed negative controls. A protected sibling canary would not itself prove policy integrity. |
| Allowed destination, denied host/port and direct bypass | Unverified | Network declared enforced, loopback IP and one dynamic port only. A generic proxy success would not prove provider compatibility. |
| Degradation rejected | Pass in parser | Tests reject degraded results; no fallback after startup refusal. |
| Cancellation, unrelated sentinel, detached deadlines | Partial / blocked | Fixture cancellation passes. Native lifetime cases skipped after startup failure. Installed `sandbox.js` signals a process group; that cannot establish cleanup of a new session or host-loss cleanup. |
| No automatic replacement after host death | Pass for synthetic recovery | Not evidence of live process death. |
| Fresh incident, supported sign-in, live provider/model, one live repair | Deferred | Isolation is a prerequisite. No live authorization requested. |

## Historical native diagnostic (completed, not a worker authorization)

Use a fresh Terminal.app at the project root after the build. No `sudo`, real credentials or external endpoint. The filesystem probe may return 1 even when the payload runs: declared unenforced reads fail the gate. Run both, retaining both JSON lines and exit codes. Do not repeat failed attempts or change permissions to obtain a pass.

```bash
(
  cd "$HOME/Documents/dawnproof" || exit 1
  node_bin="$PWD/.omega/dawnproof/toolchain/node-v26.13.1-darwin-arm64/bin/node"
  cli="$(command -v tirion)" || exit 1
  "$node_bin" dist/test/omega-confinement.js
  printf 'confinement exit=%s\n' "$?"
  "$node_bin" dist/test/first-light-tools.js "$cli" --omega
  printf 'tirion probe exit=%s\n' "$?"
)
```

[Canary](../../test/omega-canary.mjs) and [supervisor](../../test/omega-confinement.ts) use disposable synthetic paths, two loopback listeners and finite children. [CLI probe](../../test/first-light-tools.ts) uses a temporary profile and synthetic key. The preflight settings and lookup subprocesses are outside the tested Omega worker; the actual prompt subprocess is inside. A valid tool probe has `outer:true`, `exact:true`, `identity:true`, `required:true`, `shellDenied:true`, internal exit 1 (synthetic refusal) and harness exit 0.

## Decision and parallel work

Do not launch on this shared account. Native Omega remains the orchestrator, not a general read boundary. A standard Mac account alone does not prove denial of shared reads, egress or process lifetime. Prefer an already available, clean dedicated physical runner with no personal data or shares, independent default-deny networking and an externally enforced whole-job deadline. Require negative controls, unrelated-process protection and cleanup after host interruption. If none exists, design equivalent independent controls for a dedicated account before seeking owner approval. Neither route is provisioned or accepted. No further VM or Docker investigation without new evidence.

After containment, verify supported isolated sign-in without copying credentials, exact provider/model, cold session and effective tools; recheck the latest failing run, attempt and SHA. Request separate explicit authorization for one bounded attempt. Never automatically retry, publish or merge.

Parallel work can use offline fixtures: (1) bind SonarQube analysis and hosted CI receipts to the exact candidate revision, treating absent/stale results as unverified; (2) test durable scheduler leases, duplicate ticks, budget stop and restart without enabling unattended execution; (3) render a read-only Morning Report separating simulated, blocked, locally verified and remotely verified evidence. Vortex is not a prerequisite. No scan, automation or remote write was started.
