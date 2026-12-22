# Ubuntu diagnostic · 22 December 2026

**Decision: no live repair.** The [corrected GitHub Actions diagnostic](https://github.com/sudeepreddygowni/dawnproof/actions/runs/51124557264) ran on `ubuntu-24.04` at `cf72f68c1819e045794847885df94767b8886d99` with Tirion `0.5.0.983` (`a793bae22837`, x86_64 Linux musl). This is a compatibility check, not a repair attempt or an overnight run.

- The required-mode doctor exited 1. `/usr/bin/bwrap` was present but could not construct the sandbox. With `kernel.apparmor_restrict_unprivileged_userns=1`, the created user namespace lacked capabilities to map the account or bring up network loopback. Seccomp and Landlock ABI 8 were available, but insufficient. The direct-syscalls backend refused before spawn.
- The separate shell permission query returned `Deny` and `required`. The projected grants field was `null`, not the expected `false`, so that assertion also failed. A policy denial is not proof that an isolated worker ran.

Do not substitute best-effort mode or relax admission. The independent read-only patrol does not need a repair worker; it still requires its own verified installation, state identity and operator preflight.
