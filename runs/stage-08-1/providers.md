# Stage 8.1 · Owner setup for hosted sign-in

**Not provisioned or tested.** Docs checked 2026-12-19. Obtain specific approval for each remote change and live test. Rehearse in isolated staging first. Share **status only** in chat. Keep secrets, callback queries, headers and pairing codes out of Git, arguments, logs and screenshots.

## 1. Neon Free — separate admin and runtime access

1. In a [Free](https://neon.com/docs/introduction/plans) organization, choose [New Project](https://neon.com/docs/manage/projects) → `dawnproof` → region near the Vercel function → Postgres only → Create. Stop if payment or an upgrade is required. Check usage: Free includes 100 CU-hours and 1 GB per project; frequent heartbeats can prevent idle suspension.
2. Select the `production` branch and primary read-write compute. If the default database is `neondb`, choose [Postgres database → Databases → Add database](https://neon.com/docs/manage/databases) → `dawnproof` → existing owner (`neondb_owner`) → Create. Use the empty `dawnproof` database, not the default or an engine ledger.
3. **Admin only:** Dashboard → Connect → that branch, `dawnproof`, owner role, **Connection pooling off** (no `-pooler`). Use a private TLS `psql` session with a password prompt, not a password-bearing command. Confirm database and user with `\conninfo`. Back up before changes. Apply approved [v1 schema.sql](../stage-08/schema.sql), then [v2 002-activation.sql](../../apps/web/migrations/002-activation.sql). Stop on errors or a schema version other than 2.
4. **Before the separate grants script**, follow [Neon’s restricted-role procedure](https://neon.com/docs/manage/roles). In `psql`, substitute a fresh, strong, disposable value in `CREATE ROLE dawnproof_app NOLOGIN PASSWORD '<throwaway>';` then apply [permissions.sql](../../apps/web/migrations/permissions.sql) as owner. Stop on an existing role or unexpected grants. **Do not use Add role**: it grants `neon_superuser`. No ownership, DDL or admin membership for the runtime role.
5. On the same branch, **Roles → dawnproof_app → Reset password**. Store the generated password privately. Only after reset and grant verification run `ALTER ROLE dawnproof_app LOGIN;` as owner. Never put the real password in SQL: statements can be recorded; Neon rejects `psql`’s `\password` hashes.
6. **Runtime only:** Connect → same branch and `dawnproof` → `dawnproof_app` → **Connection pooling on**. Copy the [pooled PostgreSQL URI](https://neon.com/docs/connect/choose-connection) privately to Vercel. Check the role, `-pooler` hostname, `/dawnproof` path and `sslmode=require&channel_binding=require`. Never deploy the direct admin URI or substitute the owner if access fails.

## 2. GitHub App — installation is separate from sign-in

1. In the repository owner’s personal or organization **Settings → Developer settings → GitHub Apps → [New GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app)** (not OAuth Apps), choose a unique name and **Only on this account**. Use these settings:

   | Field | Value |
   | --- | --- |
   | Homepage URL | `https://dawnproof.vercel.app` |
   | Callback URL (one only) | `https://dawnproof.vercel.app/api/auth/callback` |
   | Expire user authorization tokens | On |
   | Request user authorization (OAuth) during installation / Enable Device Flow | Both off |
   | Setup URL / Redirect on update / Webhook Active | Blank / off / off; no events |
   | Repository permissions | Metadata, Contents and Actions **Read-only** per the [Stage 8 pilot](../stage-08/operations.md); everything else **No access**, including organization and account permissions |

2. **Create GitHub App**. In its settings note the numeric **App ID**, distinct **Client ID** and slug from `github.com/apps/<slug>`. Under Client secrets, [Generate a new client secret](https://docs.github.com/en/apps/creating-github-apps/writing-code-for-a-github-app/building-a-login-with-github-button-with-a-github-app). Save it privately now.
3. **[Install App](https://docs.github.com/en/apps/using-github-apps/installing-your-own-github-app) → Install** beside the owning account → **Only select repositories** → select just the approved public repository → **Install**. Never choose All repositories or add private repositories. Stop if organization approval is pending. Installation visibility is not a console sign-in allowlist.

## 3. Vercel — Production only

In the existing `dawnproof` project confirm the production domain above, approved revision, Next.js root `apps/web`, [Node 26.x](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), install `npm ci --ignore-scripts`, build `npm run build`, default output (not `out`). Review automatic deployments before adding credentials.

Project → [Environment Variables → Add New](https://vercel.com/docs/environment-variables/managing-environment-variables) → select **Production only** → choose [Type](https://vercel.com/docs/environment-variables/sensitive-environment-variables) → Save each server variable. No team-wide, Preview, Development, `NEXT_PUBLIC_` or synthetic settings.

| Key | Type | Value |
| --- | --- | --- |
| `DAWNPROOF_ORIGIN` | Config | `https://dawnproof.vercel.app` (no trailing slash) |
| `DATABASE_URL` | Secret | Pooled `dawnproof_app` URI |
| `DAWNPROOF_GITHUB_CLIENT_ID` | Config | Client ID |
| `DAWNPROOF_GITHUB_CLIENT_SECRET` | Secret | Generated client secret |
| `DAWNPROOF_GITHUB_APP_ID` | Config | Numeric App ID, not installation ID |
| `DAWNPROOF_GITHUB_APP_SLUG` | Config | Lowercase slug only, not name or URL |

Changes apply only to **new deployments**. After approval, redeploy the reviewed revision and confirm the production domain points to it.

## 4. Approved owner check and stop point

Open `https://dawnproof.vercel.app/login` → **Sign in with GitHub** → authorize the expected app if prompted → `/console` → **Connections**. Start here, not at the callback: `/api/auth/start` creates one-use state and [S256 PKCE](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) valid for ten minutes. The server uses a GitHub App **user** token for `/user` and [installation/repository discovery](https://docs.github.com/en/rest/apps/installations), then discards access and refresh tokens. No added scopes, PAT, private key or installation token. Public branch and workflow checks are anonymous.

Expect only selected public repositories you own or administer on an active installation. After access changes, sign out and back in. A fresh sign-in invalidates earlier sessions for that account and creates a 30-minute access snapshot. For an approved connection test use the branch, numeric active push **workflow ID** (not run ID) and public SonarQube Cloud organization/project keys. This does not start monitoring.

**Leave both switches unset for sign-in.** Only after separate pairing approval, add `DAWNPROOF_ALLOW_PAIRING=1` in Production and redeploy. Use a trusted runner revision that supports pairing without monitoring. Revoke the test runner, remove the flag and redeploy afterward. Keep `DAWNPROOF_ALLOW_MONITORING` **unset on server and runner** until separately authorized. Never enable monitoring to bypass a pairing refusal.
