import { DatabaseSync } from 'node:sqlite';
import { lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import postgres from 'postgres';

export type Query = (
  sql: string,
  params?: (string | number | null)[],
) => Promise<Record<string, unknown>[]>;

// Also the migration source. Never create or migrate a hosted database during a request.
export const initialSchema = `
CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, owner TEXT NOT NULL, expires BIGINT NOT NULL, payload TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, owner TEXT UNIQUE NOT NULL, settings TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runners (id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id),
  pairing TEXT UNIQUE, credential TEXT UNIQUE, expires BIGINT NOT NULL, seen BIGINT, details TEXT NOT NULL,
  UNIQUE(workspace,id));
CREATE TABLE IF NOT EXISTS commands (id TEXT PRIMARY KEY, workspace TEXT NOT NULL, runner TEXT NOT NULL,
  request TEXT NOT NULL, fingerprint TEXT NOT NULL, created BIGINT NOT NULL, lease TEXT, until_ms BIGINT,
  payload TEXT NOT NULL, UNIQUE(workspace,request), UNIQUE(workspace,id),
  FOREIGN KEY(workspace,runner) REFERENCES runners(workspace,id));
CREATE TABLE IF NOT EXISTS reports (workspace TEXT NOT NULL, command TEXT NOT NULL, body TEXT NOT NULL,
  PRIMARY KEY(workspace,command), FOREIGN KEY(workspace,command) REFERENCES commands(workspace,id));
CREATE TABLE IF NOT EXISTS incidents (workspace TEXT NOT NULL REFERENCES workspaces(id), id TEXT NOT NULL,
  body TEXT NOT NULL, PRIMARY KEY(workspace,id));`;

// Version 1 is the published Stage 8 schema. Keep migrations additive and transactional.
export const activationSchema = `
CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS identities (owner TEXT PRIMARY KEY, login TEXT NOT NULL, signed_in BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id),
  occurred BIGINT NOT NULL, actor TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS delivery_receipts (
  workspace TEXT NOT NULL, command TEXT NOT NULL, fingerprint TEXT NOT NULL,
  PRIMARY KEY(workspace,command), FOREIGN KEY(workspace,command) REFERENCES reports(workspace,command));
CREATE INDEX IF NOT EXISTS audit_workspace_time ON audit_events(workspace,occurred,id);
CREATE INDEX IF NOT EXISTS commands_history ON commands(workspace,created DESC,id);
CREATE INDEX IF NOT EXISTS commands_runner ON commands(workspace,runner);
CREATE INDEX IF NOT EXISTS runners_expiry ON runners(workspace,expires);
CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner);
INSERT INTO schema_migrations(version) VALUES (1),(2) ON CONFLICT(version) DO NOTHING;`;
export const authorizationSchema = `
CREATE TABLE IF NOT EXISTS repository_access (
  workspace TEXT NOT NULL REFERENCES workspaces(id), repository_id BIGINT NOT NULL CHECK(repository_id > 0),
  installation BIGINT NOT NULL CHECK(installation > 0), repository TEXT NOT NULL, default_branch TEXT NOT NULL,
  synced_at BIGINT NOT NULL, revoked_at BIGINT, PRIMARY KEY(workspace,repository_id));
CREATE INDEX IF NOT EXISTS access_installation ON repository_access(installation,workspace,revoked_at);
CREATE TABLE IF NOT EXISTS incident_history (
  workspace TEXT NOT NULL, incident TEXT NOT NULL, command TEXT NOT NULL, observed BIGINT NOT NULL,
  disposition TEXT NOT NULL, PRIMARY KEY(workspace,incident,command),
  FOREIGN KEY(workspace,incident) REFERENCES incidents(workspace,id),
  FOREIGN KEY(workspace,command) REFERENCES commands(workspace,id));
CREATE INDEX IF NOT EXISTS history_command ON incident_history(workspace,command);
CREATE TABLE IF NOT EXISTS candidate_reviews (
  workspace TEXT NOT NULL, incident TEXT NOT NULL, command TEXT NOT NULL, attempt TEXT NOT NULL,
  scope_digest TEXT NOT NULL, revision TEXT NOT NULL, evidence TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK(verdict IN ('pending','rejected','local_only','verified')),
  approved_by TEXT, approved_until BIGINT, cancelled_at BIGINT,
  CHECK((approved_by IS NULL AND approved_until IS NULL) OR
        (approved_by IS NOT NULL AND approved_until IS NOT NULL AND verdict='verified')),
  PRIMARY KEY(workspace,attempt), FOREIGN KEY(workspace,incident,command)
    REFERENCES incident_history(workspace,incident,command));
INSERT INTO schema_migrations(version) VALUES (3) ON CONFLICT(version) DO NOTHING;`;
export const schema = initialSchema + activationSchema + authorizationSchema;

export function synthetic() {
  return (
    process.env.NODE_ENV !== 'production' &&
    !process.env.VERCEL &&
    process.env.DAWNPROOF_SYNTHETIC === '1' &&
    !process.env.DATABASE_URL &&
    /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(process.env.DAWNPROOF_ORIGIN ?? '')
  );
}
export function origin() {
  const url = new URL(process.env.DAWNPROOF_ORIGIN ?? '');
  if (url.origin !== process.env.DAWNPROOF_ORIGIN || (!synthetic() && url.protocol !== 'https:')) {
    throw new Error('Configure a fixed HTTPS control origin');
  }
  return url.origin;
}

export function pairingEnabled() {
  return synthetic() || process.env.DAWNPROOF_ALLOW_PAIRING === '1';
}
export function monitoringEnabled() {
  return (
    synthetic() ||
    (process.env.DAWNPROOF_ALLOW_MONITORING === '1' &&
      (process.env.DAWNPROOF_GITHUB_WEBHOOK_SECRET?.length ?? 0) >= 32)
  );
}

// Reject integration-supplied owner or direct URLs before opening a socket. Pass
// explicit options, not a second parser's interpretation of the original URL.
function runtimeOptions() {
  const raw = process.env.DATABASE_URL;
  if (!raw || !/^postgres(ql)?:\/\//.test(raw) || !URL.canParse(raw)) return null;
  const url = new URL(raw);
  const localTest =
    process.env.NODE_ENV === 'test' && !process.env.VERCEL && url.hostname === '127.0.0.1';
  if (
    url.username !== 'dawnproof_app' ||
    !url.password ||
    url.hash ||
    (localTest
      ? url.pathname !== '/postgres'
      : url.pathname !== '/neondb' ||
        (url.port && url.port !== '5432') ||
        !/^ep-[a-z0-9-]+-pooler\.(?:c-[0-9]+\.)?[a-z0-9-]+\.aws\.neon\.tech$/.test(url.hostname))
  )
    return null;
  for (const [key, value] of url.searchParams) {
    if (
      url.searchParams.getAll(key).length !== 1 ||
      !(
        (key === 'sslmode' && ['require', 'verify-full'].includes(value)) ||
        (key === 'channel_binding' && value === 'require')
      )
    )
      return null;
  }
  try {
    return {
      host: url.hostname,
      port: Number(url.port || 5432),
      database: url.pathname.slice(1),
      username: 'dawnproof_app',
      password: decodeURIComponent(url.password),
      channel_binding: url.searchParams.has('channel_binding')
        ? ('require' as const)
        : ('prefer' as const),
    };
  } catch {
    return null;
  }
}

export function runtimeConfigured() {
  return runtimeOptions() !== null;
}

let pool: ReturnType<typeof postgres> | undefined;
function local<T>(fn: (db: Query) => Promise<T>) {
  const path = process.env.DAWNPROOF_TEST_DB;
  if (
    !path ||
    !isAbsolute(path) ||
    !path.endsWith('/control.sqlite') ||
    realpathSync(dirname(path)) !== dirname(path)
  ) {
    throw new Error('Use a dedicated private test directory');
  }
  const directory = lstatSync(dirname(path));
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (
    directory.uid !== process.getuid?.() ||
    directory.mode & 0o077 ||
    (file && (!file.isFile() || file.nlink !== 1 || file.uid !== directory.uid))
  )
    throw new Error('Unsafe test directory');
  const db = new DatabaseSync(path, { timeout: 3000 });
  return (async () => {
    try {
      db.exec('PRAGMA foreign_keys = ON');
      db.exec(`BEGIN IMMEDIATE;${schema}COMMIT;`);
      db.exec('BEGIN IMMEDIATE');
      const value = await fn(async (sql, args = []) => {
        const bindings = Object.fromEntries(args.map((v, i) => [`$${i + 1}`, v]));
        return db.prepare(sql).all(bindings);
      });
      db.exec('COMMIT');
      return value;
    } finally {
      db.close(); // SQLite rolls back any uncommitted transaction.
    }
  })();
}

// Serialize local async transactions to avoid blocking the event loop on our own lock.
let turn = Promise.resolve();
export async function transaction<T>(fn: (db: Query) => Promise<T>): Promise<T> {
  if (synthetic()) {
    const job = turn.then(() => local(fn));
    turn = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  }
  const options = runtimeOptions();
  if (!options) throw new Error('Hosted storage unavailable');
  pool ??= postgres({
    ...options,
    max: 3,
    prepare: false,
    ssl: { rejectUnauthorized: true },
    connect_timeout: 6,
    idle_timeout: 15,
    max_lifetime: 300,
    queue_timeout: 6,
    query_timeout: 10,
  });
  return (await pool.begin(async (sql) => {
    const versions = await sql`SELECT version, current_user AS role FROM public.schema_migrations
        WHERE session_user = current_user AND EXISTS (
          SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname = current_user AND r.rolcanlogin
          AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR r.rolinherit)
          AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member = r.oid)
          AND NOT has_schema_privilege(r.oid, 'public', 'CREATE')
          AND NOT has_database_privilege(r.oid, current_database(), 'CREATE')
          AND NOT has_table_privilege(r.oid, 'public.candidate_reviews', 'SELECT,INSERT,UPDATE,DELETE')
          AND NOT has_table_privilege(r.oid, 'public.schema_migrations', 'INSERT,UPDATE,DELETE,TRUNCATE')
          AND NOT has_table_privilege(r.oid, 'public.reports', 'UPDATE,DELETE,TRUNCATE')
        ) ORDER BY version LIMIT 4`;
    if (
      versions.length !== 3 ||
      versions.some((r, i) => r.version !== i + 1 || r.role !== 'dawnproof_app')
    )
      throw new Error('Unsupported control schema or runtime role');
    return fn(async (text, args = []) => [...(await sql.unsafe(text, args))]);
  })) as T;
}
