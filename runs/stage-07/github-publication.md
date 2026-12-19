# Stage 7 · Candidate publication boundary

**Not published.** No live repair, GitHub write, commit, PR, workflow dispatch or merge was performed. The library is not wired into unattended execution. Tests use fabricated transport responses at `github.invalid` in disposable test namespaces. A synthetic `published` result is not an external receipt.

## What the repository permits

The local tracking refs inspected on 18 December 2026 were `origin/main` at `5067df7d1ebb673ea3a305a2fecd9409adb03bd3` and `origin/demo/seeded-currency` at `9fde94430f3e36207758b3e9e5d869bc6afd6564`. The latter is a parentless three-file seed. `git merge-base` returned no common ancestor. They are not evidence of current remote freshness. Never rebase the seed onto main, target main with it, or introduce the defect on main.

- `.github/workflows/ci.yml` on main listens for pushes to main and PRs **targeting main**. Its checkout does not attest candidate-head identity. A PR merge ref is not the candidate SHA.
- `.github/workflows/seeded.yml` exists only in the seed history and listens for pushes to the exact seed branch. Neither a new candidate branch nor a draft against the seed is a configured trigger. The seed itself must not be updated. No successful candidate CI or Sonar verification is therefore expected. See [verification constraints](sonar-verification.md).

## Narrow future operation

`planPublication` accepts only the reviewed seed, exact canonical one-file diff, independently pinned repaired content, unchanged test, nonsimulated candidate identity and passing local checks. The only reviewed patch is SHA-256 `120cfea84d79b236dfa385205bcf1f6e9321da87044cdf0a116e1e2dca65a1b4`. It fixes the currency multiplier, nothing else. The resulting tree must be `1a0579713de2e33ec126ba3c8ecc4af7b7cff649`. A fixed message, reviewed UTC timestamp, single parent and matching GitHub no-reply author/committer determine the proposed commit ID via read-only `git hash-object` (no `-w`). The branch name is derived from repository ID, parent, candidate ID and patch. The plan fixes whether to request a draft against **only** `demo/seeded-currency`. A different scope for that candidate cannot be silently substituted.

Trusted host requirements, not grants:

1. Prepare the private Linux repair state offline, including the separately approved [candidate-only empty publication schema](storage-readiness.md) under umask 077 before sealing the state inventory. Production requires a completed live v2 repair ledger with matching task, worker, before/after, test, regression, source and patch evidence. Recheck the failing seed run, exact base and cancellation before writes. A fixture or old report is not an admission.
2. An independent human operator reviews the exact plan and signs the fresh `dawnproof.publication.v1` challenge through a trusted confirmation callback. The signature is checked against the external operator trust root; it is valid only for this challenge and five-minute window. A repair grant, prior decision, model response or stored task is insufficient. No signing key, token, provider, executable launcher or approval ships here.
3. Supply only short-lived host capabilities restricted to this one repository: Contents write for Git objects and **new ref creation only**, plus a separate Pull requests write capability only if the plan explicitly requests a draft. Enforce actual permissions, branch protection and limits outside the process; the library cannot introspect arbitrary token scopes. No workflow, Actions-write, merge, admin or Sonar-write permission is required. The adapter fixes the host and routes, forbids redirects and does not force, update or delete a ref. It never retries a POST. Do not override a denied or unavailable service.

## Recovery and remaining limits

`publishCandidate` serializes local publishers with SQLite exclusive locking. For each tree, commit, ref and optional draft it durably commits the exact plan, authorization digest and intent **before** POST, then checks the response and reads back identity before accepting a receipt. Immutable Git objects can already exist. A pre-existing ref or PR without matching intent is a conflict. Draft reconciliation includes closed PRs; it checks head and base repositories, refs, SHAs, draft state and reviewed text. Final evidence collection is separately journaled and the refs are rechecked. A shadowed, expired, missing or conflicting observation blocks success.

After interruption supply the **same plan**, including timestamp and original state database, to inspect known operations. Matching remote observations can close interrupted intents without a new POST. Still-absent or ambiguous effects stay quarantined, even after death just before sending. A later unstarted write requires new confirmation. Do not clear the ledger or change the branch to bypass uncertainty. GitHub does not atomically compare the base and create a PR; races or provider differences can leave a remote object requiring human inspection. This is not exactly-once delivery. No deployed credential flow or real GitHub response shape was tested.

Offline tests exercise SIGKILL before the ref request, after accepting each mock write but before returning its receipt, and during evidence collection. They also cover simultaneous publishers, approval mismatch, altered content and refs, a closed draft, branch-only scope, SHA and checkout mismatches, supersession and stale analysis. They do not establish real publication authority or remote success.
