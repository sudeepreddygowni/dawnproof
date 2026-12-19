// Operator-only, first deployment to the existing empty database. Never imported by Next.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';

const project = 'royal-silence-35282377';
const branch = 'br-holy-leaf-bl8v58ty';
const inventory = [
  [
    '../../../runs/stage-08/schema.sql',
    '6140160b5d4d847ea48b02171c39a67fae9d07a46920126b9bab8feb082c23e8',
  ],
  [
    '../migrations/002-activation.sql',
    '414c72813ad335b3c4e4a3f0f09e07558b37937a54d1bf0867cb77fb96ce01f8',
  ],
  [
    '../migrations/003-authorization.sql',
    '4e49c654c8d5e991da19eef48b3ec4b9174fe7b0d5c33b144845fdd2536809c3',
  ],
  [
    '../migrations/permissions.sql',
    'c7020040419e5a76c00d74935fc3784ba0e0ccadbccf4da6d844594790dca23b',
  ],
];
function requireMatch(ok) {
  if (!ok) throw new Error('Activation precondition failed');
}
function scripts() {
  return inventory.map(([file, hash]) => {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    requireMatch(createHash('sha256').update(text).digest('hex') === hash);
    // Enclose all four reviewed scripts in ONE driver-managed transaction.
    const body = /^(?:--[^\n]*\n)?BEGIN;\n([\s\S]+)\nCOMMIT;\n$/.exec(text)?.[1];
    requireMatch(body);
    return body;
  });
}
export async function bootstrap(tx) {
  const batch = scripts();
  const [guard] = await tx`SELECT current_setting('server_version_num')::int / 10000 AS major,
    NOT EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace) AS empty,
    NOT EXISTS(SELECT FROM pg_roles WHERE rolname='dawnproof_app') AS absent`;
  requireMatch(guard.major === 18 && guard.empty && guard.absent);
  await tx`CREATE ROLE dawnproof_app NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE`;
  for (const body of batch) await tx.unsafe(body).simple();
  const [result] =
    await tx`SELECT (SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS tables,
    (SELECT array_agg(version ORDER BY version) FROM schema_migrations) AS versions,
    NOT has_schema_privilege('dawnproof_app','public','CREATE') AND
    NOT has_table_privilege('dawnproof_app','candidate_reviews','SELECT') AND
    NOT has_table_privilege('dawnproof_app','reports','UPDATE') AND
    has_table_privilege('dawnproof_app','commands','UPDATE') AND
    NOT EXISTS (SELECT FROM pg_auth_members WHERE member='dawnproof_app'::regrole) AS restricted`;
  requireMatch(result.tables === 13 && String(result.versions) === '1,2,3' && result.restricted);
  return result;
}
function neon(args) {
  // Use the installed CLI and current interpreter, not PATH or the env-node shebang.
  const { homedir, uid } = userInfo();
  const cli = realpathSync(join(homedir, '.local/bin/neon'));
  requireMatch(cli === join(homedir, '.local/lib/node_modules/neon/dist/cli.js'));
  const file = statSync(cli);
  requireMatch(file.isFile() && file.uid === uid && !(file.mode & 0o022));
  return execFileSync(process.execPath, [cli, ...args, '--no-analytics', '--profile', 'DEFAULT'], {
    env: { HOME: homedir, PATH: '/usr/bin:/bin' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30000,
  }).trim();
}
async function run() {
  const apply = process.argv[2] === '--apply-empty-production';
  requireMatch(process.argv.length === 3 && (apply || process.argv[2] === '--check'));
  const p = JSON.parse(neon(['projects', 'get', project, '-o', 'json']));
  const b = JSON.parse(neon(['branches', 'get', branch, '--project-id', project, '-o', 'json']));
  requireMatch(
    p.id === project &&
      p.org_id === 'org-proud-math-26073965' &&
      p.name === 'dawnproof' &&
      p.pg_version === 18 &&
      p.history_retention_seconds > 0,
  );
  requireMatch(
    b.project_id === project &&
      b.id === branch &&
      b.name === 'production' &&
      b.default &&
      b.current_state === 'ready',
  );
  const url = new URL(
    neon([
      'connection-string',
      branch,
      '--project-id',
      project,
      '--role-name',
      'neondb_owner',
      '--database-name',
      'neondb',
      '--ssl',
      'verify-full',
    ]),
  );
  requireMatch(
    url.hostname.endsWith('.us-east-1.aws.neon.tech') &&
      !url.hostname.includes('-pooler') &&
      url.username === 'neondb_owner' &&
      url.pathname === '/neondb',
  );
  const sql = postgres(url.href, {
    max: 1,
    prepare: false,
    connect_timeout: 10,
    ssl: { rejectUnauthorized: true },
    onnotice: () => {},
  });
  try {
    const result = await sql.begin(apply ? 'read write' : 'read only', async (tx) => {
      await tx`SET LOCAL lock_timeout='3s'`;
      await tx`SET LOCAL statement_timeout='15s'`;
      const [state] =
        await tx`SELECT current_user='neondb_owner' AND current_database()='neondb' AS matches,
        current_setting('server_version') AS version, pg_current_wal_lsn() AS lsn, clock_timestamp() AS observed,
        (SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS tables,
        EXISTS(SELECT FROM pg_roles WHERE rolname='dawnproof_app') AS runtime`;
      requireMatch(state.matches);
      console.log('Before', state);
      if (apply) return bootstrap(tx);
      return 'Read only';
    });
    console.log(result);
  } finally {
    await sql.end({ timeout: 2 });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((error) => {
    console.error(
      'Activation not confirmed. Inspect schema before any retry.',
      /^[A-Z0-9_]{3,20}$/.test(error.code) ? error.code : 'Check target, pins and privileges.',
    );
    process.exitCode = 1;
  });
}
