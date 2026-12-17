# Local fixture evidence — stages 1–2

The [test transcript](tests.txt) records the actual Node test run. Rerun from the
repository root with the commands in the project README. Timestamps, durations,
claim IDs and checkpoint IDs are generated anew. All incidents and data patches
are synthetic. This is not evidence of live repair, a Sonar gate, or an overnight run.

In the first crash case, a separate host acknowledges entry into verification.
The parent confirms the host holds the SQLite lock, sends SIGKILL, waits for the
signal exit, and inspects the database before starting another host. The test
compares the saved checkpoint ID with the resume event, checks the exact node
start counts, then polls the same incident again. In the second case the supervised
worker signals readiness before the host is killed. The host's incomplete effect
is quarantined on restart. A worker process may briefly outlive its host; the
trusted stand-in has no write or network permission and a bounded lifetime.

## Recorded commands and exits

Node 26.13.1, npm 11.20.0, TypeScript 7.0.2, Omega core and SDK 1.4.0.

| Command | Exit | Result |
| --- | ---: | --- |
| `npm ci --ignore-scripts --no-audit --no-fund --cache .npm --registry=https://registry.npmjs.org/` | 0 | 8 packages installed from the lockfile |
| `npm run build --cache .npm` | 0 | Strict ESM compilation |
| `npm test --cache .npm > runs/stages-1-2/tests.txt` | 0 | 11 passed, 0 failed, 0 skipped |
| `npm run fixture --cache .npm` | 0 | Existing persistent fixture deduplicated; terminal ID `workflow_checkpoint_ff3f2ec8-2117-4374-8158-76d7ffc1d083` |

Both intentionally killed hosts exited by signal `SIGKILL` with no numeric exit
code. The separate verification restart exited 0. The transcript contains the
private test namespaces' checkpoint IDs, distinct from the persistent CLI fixture.

Negative tests use SQLite triggers to abort actual checkpoint transactions and
alter isolated test records to check rejection paths. Synthetic gate claims test
only the local evidence boundary, not SonarQube integration.
