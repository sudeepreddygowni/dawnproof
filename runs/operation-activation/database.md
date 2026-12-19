# Neon cutover · 19 December 2026 UTC

**Bootstrap committed and independently read back. Do not rerun. Runtime sign-in not enabled.** This supersedes the database creation instructions in Stage 8.1. No second database, temporary Neon branch, env pull, credential change or application-data write was needed.

## Target and procedure

Installed Neon CLI 9.22.2, profile DEFAULT. Project `dawnproof` / `royal-silence-35282377`, organization `org-proud-math-26073965`, region `aws-us-east-1`, default primary `production` / `br-holy-leaf-bl8v58ty`, `neondb` on PostgreSQL 18.7. Management API confirmed the CLI's direct hostname matches the branch read/write compute, zero CREATE TABLE statements before migration and only the owner role. CLI metadata and direct connectivity are different checks: DNS initially failed; after owner remediation the direct TLS read-only preflight matched, zero tables, role absent, 14:52:32.863Z.

Operator commands used from the repository root with Node 26 and the installed Neon CLI on PATH:

```sh
node apps/web/scripts/activate.mjs --check
# One-time historical command, explicitly approved only for that empty target:
node apps/web/scripts/activate.mjs --apply-empty-production
```

[Operator script](../../apps/web/scripts/activate.mjs) checks identity and target metadata, reads credentials only in memory, refuses existing public relations or role, checks SQL hashes, and combines the four scripts below in one bounded transaction. No direct URL belongs in Vercel. Immediately before the approved write: **14:53:13.525Z**, WAL position `0/1BA0C90`, empty database, no runtime role. Returned 13 tables, versions 1/2/3, restricted true, exit 0.

1. [v1](../stage-08/schema.sql) — sessions, workspaces, runners, commands, reports, incidents.
2. [v2](../../apps/web/migrations/002-activation.sql) — schema_migrations, identities, audit_events, delivery_receipts and indexes.
3. [v3](../../apps/web/migrations/003-authorization.sql) — tenant-bound repository_access, incident_history, candidate_reviews. No candidate is created by a monitor.
4. [Permissions](../../apps/web/migrations/permissions.sql) — revoke public schema CREATE, grant only explicitly listed operations to the SQL-created `dawnproof_app` NOLOGIN role. No grant to assume the role.

## Independent postflight

A fresh direct read-only transaction at 14:53:45.509Z confirmed **13 tables, 27 indexes, 10 foreign keys, versions 1/2/3, zero workspaces**. No login, superuser, create role/database, bypass RLS, schema creation or public DDL privileges. Effective grants checked across all 13 tables:

- SELECT only: migration history. INSERT only: audit and incident history.
- SELECT + INSERT: reports and delivery receipts. SELECT + INSERT + DELETE: sessions.
- SELECT + INSERT + UPDATE: identities, workspaces, repository access, runners, commands and incidents.
- No table privileges: candidate reviews. No TRUNCATE, REFERENCES or TRIGGER rights observed.

The separate pooled TLS read as migration owner saw versions 1/2/3 and confirmed runtime CONNECT and public USAGE. Both attempts to `SET LOCAL ROLE dawnproof_app` returned SQLSTATE 42501; `pg_has_role(...,'SET')` was false. This is a denied impersonation, not proof of a successful or failed password login. No membership was added. No production INSERT or application session test. Isolation is enforced in application transactions by authenticated owner, locked workspace, scoped statements and composite foreign keys; no RLS claim.

## Rehearsal, recovery and retention

From `apps/web` use `PG_TEST_BIN=/absolute/path/to/postgresql18/bin node --test scripts/postgres.test.mjs` with trusted PostgreSQL 18 binaries, Node 26 and OpenSSL. The script discards inherited endpoints, creates a temporary SCRAM/TLS cluster and tears it down. Final 18.7 test 1/1, 1.587 s, exit 0: out-of-order rejection, whole-bootstrap rollback including role, successful bootstrap, duplicate bootstrap refusal, replay of scripts, restricted real login, denied DDL/mutations, transaction rollback, two mock GitHub identities, authorization changes, pairing race, eight duplicate requests, twelve claims, one ACK, report redelivery, incident history, owner-only downloads, signed removal and replay. Provider responses were mocked, not SQL.

On error before commit, roll back. On a lost response, inspect role, schema and migration rows before any retry. For post-commit trouble keep both flags off and keep runtime login disabled; do not run a v2-only app against v3. The project reported a **21,600-second** history window at preflight, not an indefinite backup or a tested restore. If recovery is needed, stop writes, preserve post-change data, verify that the recorded point is still available and obtain separate approval for a restore rehearsal and cutover. Never drop production tables or reset the branch to troubleshoot. Arrange tested backups before user data is admitted.

Sessions expire in 30 minutes; pending OAuth in ten. Expired rows are removed on issuance. Pairing codes expire after five minutes, runner credentials after 30 days. Reports, receipts, incidents and audit records are not automatically deleted; a workspace stops at 30 shifts. Define owner-approved export, archive, erasure and legal retention policy before expanding beyond the pilot. SQLite checkpoints and native repair journals stay private on the runner.

See [owner steps](deployment.md) for separate credential activation. References: [Neon roles](https://neon.com/docs/manage/roles), [connection selection](https://neon.com/docs/connect/choose-connection).
