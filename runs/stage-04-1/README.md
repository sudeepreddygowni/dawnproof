# Operation First Light — Stage 4.1

**Not accepted.** The Linux CLI installed successfully, but its [required-mode diagnostic](isolation-report.md#linux-runtime) exited 1 before a sandboxed command could start. The tested Docker profile is rejected. Do not authenticate or launch a worker in it.

The [Stage 4 seeded incident](../stage-04/README.md) was reproduced, but its patch was simulated. No live receipt, candidate, verification or inference approval is implied by this directory. The original 57 tests (including 12 SIGKILL cases) passed again before changes.

- [Isolation report](isolation-report.md) and [observations](isolation-checks.json). These are reports, never authority to run a worker.
- `npm run build` and `npm test --offline` exercise the deterministic code. [Post-change transcript](tests.txt): 58/58 passed, 12 SIGKILL cases. Docker is not a CI prerequisite.
- `npm run --silent repair -- eligible` performs read-only GitHub freshness checks on the original host. The v1 task ceiling is immutable; `executionLimits` narrows the first attempt to six requests, a 165-second prompt and 180-second supervisory timeout. Freshness expires; recheck at launch and before finalization.

## Docker prerequisite diagnostic

Run from the repository root with Docker Desktop and the official Linux ARM64 Node 26.13.1 Debian image already present locally. This example uses the measured digest and `--pull never`. This sends only the fixed diagnostic on stdin, not a host directory. No authentication, repair code, Docker socket, host PID namespace, or network is supplied to the container.

```sh
docker --context desktop-linux run --rm -i --pull never --network none --read-only \
  --user 65534:65534 --cap-drop ALL --security-opt no-new-privileges=true \
  --pids-limit 32 --memory 256m --cpus 0.5 \
  --tmpfs /candidate:rw,nosuid,nodev,noexec,size=1m,mode=0700,uid=65534,gid=65534 \
  --tmpfs /tmp:rw,nosuid,nodev,noexec,size=1m,mode=0700,uid=65534,gid=65534 \
  --workdir /candidate --entrypoint /usr/bin/env node@sha256:0042e17d232a87a2cd485be1da7900fca4d10a4ad11b29e9285da1d2e54798c9 \
  -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/tmp LANG=C node --input-type=module - < test/docker-probe.mjs
```

A nonzero exit means stop and inspect. A missing binary is not a kernel denial. This checks only local synthetic file permissions, network closure, process placement and Linux namespace prerequisites. Even a pass cannot establish Tirion startup, isolation from a sibling process, provider-only egress, authentication, or tree cleanup. Do not disable seccomp, add capabilities, mount user data, or relax the required inner sandbox to force a pass.

## Linux CLI compatibility check (not a worker)

The [diagnostic Dockerfile](../../test/first-light.Dockerfile) uses an empty build context. The build needs network access for Debian packages and the installer. The installer verified the ARM64 release signature; this does **not** pin the installer script, apt packages or future image ID. The build used project-local [Buildx state](https://docs.docker.com/build/building/variables). It does not authenticate Tirion. Reuse the recorded local image if available; otherwise build and inspect the new ID and version before using it. Never include the repository as context.

```sh
BUILDX_CONFIG="$PWD/.omega/dawnproof/buildx-first-light" docker --context desktop-linux build \
  --builder desktop-linux --platform linux/arm64 --load --progress plain - < test/first-light.Dockerfile
```

For the measured image only, run the following standalone diagnostic. Check the required-mode result, not just the command exit code. Do not use `--probe`, authentication or an inference prompt.

```sh
docker --context desktop-linux run --rm --pull never --network none --read-only \
  --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges=true \
  --pids-limit 64 --memory 512m --cpus 1 \
  --tmpfs /candidate:rw,nosuid,nodev,noexec,size=4m,mode=0700,uid=1000,gid=1000 \
  --tmpfs /tmp:rw,nosuid,nodev,noexec,size=64m,mode=0700,uid=1000,gid=1000 \
  --workdir /candidate --entrypoint /usr/bin/env \
  sha256:9c76620af4064501d900d08a8d44f9549865af7357c541816b1d862885156914 \
  -i PATH=/home/node/.local/bin:/usr/local/bin:/usr/bin:/bin HOME=/tmp LANG=C \
  timeout 30s /home/node/.local/bin/tirion doctor --linux-sandbox --no-update-check
```
