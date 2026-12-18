# Stage 6.5 · GitHub collection and limits

**Offline engineering checks only.** No GitHub request, rerun, credential change, remote write, paid inference or live repair was made for this workstream. These checks do not establish the current state of hosted CI. The earlier preflight's final HTTP 403 and missing head are still an incomplete collection. The status code alone does not distinguish quota exhaustion from lack of access.

## Read and failure matrix

| Observation | Handling |
| --- | --- |
| HTTP 401, or 403 without throttle evidence | `denied`, no automatic retry. A routine reset header alone is not proof of throttling. Check the repository, resource permissions and organization policy before any further authorized operation. |
| HTTP 403 with zero remaining, valid `Retry-After`, or a recognized GitHub rate/abuse message; HTTP 429 | `rate_limited`, no in-request retry. Only the bounded top-level JSON message (8 KiB body cap) can establish a message-only limit; the message is discarded. |
| `Retry-After` on 502/503/504 | Back off instead of doing a gateway retry. Without provider backoff, permit one GET retry after 200 ms within the original 8 s deadline. |
| Last quota unit consumed on a valid 200 or conditional 304 | Use that observation, then stop further calls during the cooldown. The scheduler and the per-pass transport use the same header calculation. |
| Conditional GET | Only a bounded, syntactically valid JSON response with an opaque quoted ETag can be reused on a subsequent matching 304. Match the exact URL including query/page and the requested full SHA within one client. Reject unsolicited or conflicting 304s. Respect `no-store` and `Vary: *`. |
| Changed 200, denial, 404, partial response, timeout, parse error, budget stop or outage | Re-evaluate changed data; never fall back to the older success. No inferred success from an unconfirmed head, missing run/job, or inconclusive conclusion. Missing, forbidden or expired optional job logs remain unavailable, never synthesized. |

`Retry-After` accepts nonnegative decimal seconds or a canonical HTTP date in GMT. `X-RateLimit-Reset` is **epoch seconds**, not milliseconds. Use the later applicable deadline; a positive remaining balance means the routine primary reset does not extend a secondary wait. Preserve whole-second precision and account conservatively for a slow provider clock. With no usable future deadline on a throttle, wait 60 seconds. No retry loop, token switching, or requests to probe capacity. The scheduler can delay longer or skip slots; it must still honor the run's deadline and budget.

## Evidence and cost

- `mainSources` reads the public `main` head independently before and after the checks. These probes have no prior trusted revision and never reuse a cached result. `collectCI` requests the branch's run list twice (up to three 25-row pages each), checks the exact run and attempt, and confirms the head twice. The repeated list and branch reads can send `If-None-Match`; all identity and freshness checks still run. No validator, response body or signed URL is persisted as a cache. No cache survives the client or transfers to another credential.
- The required result is bound to repository and head repository, branch, SHA, workflow ID/path/name/event, latest run number, run ID, attempt, single complete job and ordered reviewed steps. GitHub can leave a gap before cleanup, not before the build step. A rerun or a newer run on the same commit supersedes an old pass. A PR checkout is not attested as its head; a seeded demonstration can never confer a pass. This is a point-in-time receipt, not a remote lock or a verification of local changes.
- Hosted CI does not download logs. Separate failure discovery checks run/attempt/SHA, job and step identity, then checks the run and head again after collecting logs. At most three failed jobs, 16 failed step IDs per job and 128 KiB per job log; only typed, redacted observations leave log sampling. A signed storage redirect is one hop to the allowed HTTPS origins, without GitHub authorization or validators. Raw error text and headers are not evidence.
- Charge **every** transport attempt, including a 304, retry or signed download. The client allows 40 attempts per pass; scheduled requests also consume the durable run budget. A normal single-page completed CI collection takes six GitHub requests, plus the two independent scheduler head reads. At five-minute cadence this can require **96 GitHub requests/hour**, more than the typical unauthenticated public REST allowance of 60/hour per IP, before other traffic. Conditional reads can save bytes, not guaranteed quota. Expect gaps; reduce frequency or scope in a separately approved plan rather than bypass limits.

## Least privilege and regression evidence

Monitoring remains unauthenticated, GET-only, scoped to `sudeepreddygowni/dawnproof`. No new credential path or permission is required. For a separately authorized authenticated reader, restrict access to that repository only: read-only Contents for branch lookup, Actions read for runs/jobs/logs and ordinary metadata read. No write, dispatch, workflow administration, publication, merge or bypass permissions. Never share tokens, signed URLs, raw logs or session state in reports.

Node 26.13.1: `npm run build` passed; `node --test dist/test/github-http.test.js dist/test/github.test.js dist/test/hosted-ci.test.js dist/test/watch-safety.test.js dist/test/watchtower.test.js` passed **43/43**, no skips. These are synthetic transports and local crash/restart fixtures. The complete offline suite and any separately authorized hosted evidence are tracked outside this workstream.
