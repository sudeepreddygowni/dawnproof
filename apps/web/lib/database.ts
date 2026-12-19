import { DatabaseSync } from 'node:sqlite';
import { lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import postgres from 'postgres';

export type Query = (
  sql: string,
  params?: (string | number | null)[],
) => Promise<Record<string, unknown>[]>;

// Also the migration source. Never create or migrate a hosted database during a request.
export const schema = `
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
      db.exec(schema);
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
  const url = process.env.DATABASE_URL;
  if (!url || !/^postgres(ql)?:\/\//.test(url)) throw new Error('Hosted storage unavailable');
  pool ??= postgres(url, {
    max: 3,
    prepare: false,
    ssl: { rejectUnauthorized: true },
    connect_timeout: 6,
    idle_timeout: 15,
  });
  return (await pool.begin(async (sql) =>
    fn(async (text, args = []) => [...(await sql.unsafe(text, args))]),
  )) as T;
}
