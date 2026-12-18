# First Light isolation investigation

**Decision: keep launch blocked.** Threat model: the coding agent and any code it runs must not reach this shared Mac's personal data, other projects, unrestricted network, Docker API, parent process environment or unrelated sessions. The host, approved image and orchestrator are trusted. No claim of protection from a malicious host administrator or kernel exploit.

## Distinct boundaries

- The development session's `tirion doctor --only sandbox --no-update-check` saw Seatbelt installed, but its startup probe exited 71. It explicitly marked the result as session-limited. The operator's fresh Terminal.app doctor on the same CLI release started a sandbox in 25 ms, reported working refusal reports and had no session row. This supports a nesting/context limitation, not a missing host capability. The precise cause of 71 is unproven. No profile was disabled.
- The headless `required` flag applies to shell commands, not the entire coding process. `fail-on-ask` is not a network firewall. Omega's `LocalSandbox` admits commands and controls environment and I/O; a process using the parent account could still have host privileges. A detached checkout or shell-only restriction is insufficient.
- A separate Mac identity would require account setup and a tested egress and lifetime policy. A dedicated ARM64 Linux VM with no host shares would provide a separate kernel but needs approved provisioning, storage and separate sign-in. The shared Mac had 16 GiB RAM and 22 GiB free disk at inventory. Docker Desktop was already installed; the operator started it. It was the lowest-cost route to **test**, not a reason to assume compatibility.
- Docker's engine was Linux ARM64, built-in seccomp, cgroup namespaces. Only the host client used the Docker socket. No personal directory, source checkout, Docker socket or authentication store was mounted. No privileged container, extra capability, relaxed seccomp or external sandbox mode was used.

## Measured Docker checks

The [fixed stdin probe](../../test/docker-probe.mjs) ran on a digest-pinned Node image, UID 65534, PID 1, zero effective capabilities, no new privileges, read-only root, isolated tmpfs and empty environment except three explicit variables. It read and wrote a workspace canary. Access to a mode-000 synthetic file was denied. A root write failed. Only loopback was visible; a TCP attempt to a documentation address failed with a denial rather than timing out. This is **network off**, not proof of a future provider-only policy. Synthetic permissions alone do not establish all host, IPC or process isolation.

The combined user/mount/network namespace test was denied under the unchanged profile. That is why the diagnostic returned 1. A working Node container does not imply that Tirion's inner Linux sandbox can start. Its own `doctor --linux-sandbox` is the compatibility check; do not relax `required` or Docker restrictions to obtain a pass.

A separate, single-process container confirmed UID 65534, PID 1, parent PID 0 and just one numeric directory under `/proc` (its own). This is evidence of process visibility isolation for the probe, not permission to signal arbitrary processes. No unrelated process contents were read.

The [PID 1 probe](../../test/docker-tree.mjs) spawned a detached sleep. Its two-second deadline and an exact-container-ID TERM in a separate run produced exits 124 and 143, respectively, with an active child just before exit. Docker reported stopped containers, PID 0, zero restarts and no mounts; a concurrent independent sentinel remained running after cancellation. These observations cover synthetic PID namespaces, not an Omega-to-Tirion cancellation bridge or host-interruption cleanup. They do not directly enumerate descendants after exit. For reproduction, use the same image and runtime restrictions as the stdin probe, omit `--rm`, use unique owned names, and replace `node --input-type=module - < test/docker-probe.mjs` with `node --input-type=module - timeout < test/docker-tree.mjs` or `node --input-type=module - cancel < test/docker-tree.mjs`. For cancellation, verify ownership and use `docker container kill --signal TERM` with the full owned ID. Never signal by process name. Inspect state before removing only those stopped IDs.

All three stopped probes (timeout, cancellation and sentinel) were rechecked by full ID, label, status and restart count, then removed by exact ID without force. Docker confirmed all three removals.

## Linux runtime

The diagnostic build completed. The installer reported verifying the release signature and the installed Linux executable printed `0.4.0.980+ed94bc524628`, matching macOS. The release download reported 252.8 MiB; the installation step reached 485.7 s in the build log. Docker reported a Linux ARM64 image of 1,210,064,340 bytes, user `node`, no declared volumes. This is not incremental disk use or repair resource usage. The local image and build cache were not pruned. No personal files or credentials were supplied as build context. See [reproduction](README.md#linux-cli-compatibility-check-not-a-worker).

**Rejected for live repair.** At 2026-12-17T13:26:09Z (host UTC immediately before launch), the approved, networkless `tirion doctor --linux-sandbox --no-update-check` on the recorded image exited 1. The CLI identified target `aarch64-unknown-linux-musl`, found `/usr/bin/bwrap` but could not build a sandbox, and reported the following for `linux-direct-syscalls`:

```text
required mode denies before spawn: linux unshare(CLONE_NEWUSER|CLONE_NEWNS|CLONE_NEWNET) not permitted on this host
```

The doctor reported `unprivileged_userns_clone=1`, user namespace metadata present, Landlock ABI 8 and seccomp available. These capabilities do not mean the container can perform the combined operation. The CLI points to the default container seccomp policy; the separate namespace probe corroborates denial, not the precise filter rule. This is a diagnostic, not a rejected model request. No weaker profile was tried. Neither an unrestricted seccomp policy nor delegation to external-only isolation meets the current contract. This result is specific to this Docker configuration, not all Linux hosts.

## Still required before a proposal for live execution

A different approved environment must demonstrate `required` startup, PID separation and orphan cleanup for the real launcher, provider-only routing with negative controls, and separate supported ChatGPT sign-in. The tested container had no network and no account state. It could not reach the provider, and giving it account access after this failure would violate the preflight gate. This is not evidence of a rejected account or model entitlement. No host credentials may be copied. No model request or provider probe is authorized. The isolated profile must disable request retries, stream reconnects and capacity/connection retry windows. `--output-schema-retries 0` alone addresses only malformed structured answers. Enforce a cold start with no prior answers, authenticated provider/model checks, a single launch claim and a trustworthy receipt. Revalidate the seed; require a new explicit approval. No `live-worker.json`, `candidate.diff` or live verification exists for this stage.

References: installed Tirion 0.4.0.980 revision `ed94bc524628`, bundled external docs `sandbox/macos-details.md`, `sandbox/linux.md`, `sandbox/linux-details.md`, `getting-started/platforms.md`, `getting-started/install.md`, `models/subscriptions.md`, `models/retries-and-pooling.md`, `extending/vortex-details.md`. Linux ARM64 and ChatGPT device sign-in are documented, not proof of this runner's readiness.

## Vortex support draft — not sent

Team Nullshift, Night Shift Hackathon 2026. Please confirm or enable the competition Vortex entitlement for SonarQube Cloud organization `sudeepreddygowni`, project `sudeepreddygowni_dawnproof`, Tirion `0.4.0.980+ed94bc524628`. The documented message for the reported condition is “Vortex is not enabled for organization ‘sudeepreddygowni’. Ask an administrator to enable it, or choose another organization.” Please confirm the authorized account and project binding without a plan change or trial. This message is from the installed availability guide, not a new authenticated cloud observation. No settings or quality gates were changed. Vortex is independent of later revision-specific SonarQube verification.
