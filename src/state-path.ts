import { createHash } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { userInfo } from 'node:os';
import { writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ledgers = {
  fixture: ['incidents.sqlite', 'tools.sqlite'], watchtower: ['watchtower.sqlite'], 'seeded-ci': ['watchtower.sqlite'],
  repair: ['repairs.sqlite', 'tools.sqlite', 'publication.sqlite'], night: ['night.sqlite', 'tools.sqlite'],
};
const namespaces = Object.keys(ledgers) as (keyof typeof ledgers)[];
const files = new Set(Object.values(ledgers).flat());
const guard = 'external-state';
const optionalRepair = ['tools.sqlite', 'publication.sqlite'] as const;
type Addition = typeof optionalRepair[number];

// Only for separately approved offline staging on a candidate. No IF NOT
// EXISTS: provisioning must never reuse or modify an existing ledger.
export const emptyPublicationSchema = `CREATE TABLE publication(
      candidate TEXT, effect TEXT, plan TEXT NOT NULL, intent INTEGER NOT NULL,
      authorization TEXT, receipt TEXT, PRIMARY KEY(candidate,effect)) STRICT;
    CREATE TABLE observation(
      plan TEXT NOT NULL, started INTEGER NOT NULL, result TEXT) STRICT;`;

function localRoot(create: boolean) {
  let path = process.cwd();
  if (path !== resolve(fileURLToPath(new URL('../../', import.meta.url)))) {
    throw new Error('Run the compiled fixture from the repository root');
  }
  for (const part of ['.omega', 'dawnproof']) {
    path = join(path, part);
    if (create) mkdirSync(path, { mode: 0o700, recursive: true });
    const stat = lstatSync(path);
    if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & (part === '.omega' ? 0o022 : 0o077))) {
      throw new Error('Unsafe state directory');
    }
  }
  return path;
}

function directory(path: string) {
  const stat = lstatSync(path, { bigint: true });
  if (!stat.isDirectory() || Number(stat.uid) !== process.getuid?.() || (stat.mode & 0o7777n) !== 0o700n) {
    throw new Error('Unsafe state directory');
  }
  return `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
}

function file(path: string, test = false) {
  const stat = lstatSync(path, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n || Number(stat.uid) !== process.getuid?.() ||
      (test ? (stat.mode & 0o022n) !== 0n : (stat.mode & 0o7777n) !== 0o600n)) throw new Error('Unsafe state file');
  return { identity: `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`, size: stat.size };
}

function checkFiles(path: string, test: boolean) {
  for (const name of files) {
    for (const suffix of ['', '-journal', '-shm', '-wal']) {
      const db = join(path, name + suffix);
      if (lstatSync(db, { throwIfNoEntry: false })) file(db, test);
    }
  }
}

function separate(a: string, b: string) {
  if (a === b || a.startsWith(b + sep) || b.startsWith(a + sep)) throw new Error('Overlapping state roots');
}

function external(root: string) {
  if (resolve(root) !== root || realpathSync.native(root) !== root) throw new Error('Noncanonical state root');
  separate(root, process.cwd());
  for (let path = dirname(root); path !== dirname(path); path = dirname(path)) {
    const stat = lstatSync(path);
    const stickySystem = stat.uid === 0 && (stat.mode & 0o1000);
    if (!stat.isDirectory() || (stat.uid !== 0 && stat.uid !== process.getuid?.()) ||
        ((stat.mode & 0o022) && !stickySystem)) throw new Error('Unsafe state parent');
  }
  directory(root);
}

// No mutable database contents in the live pin. Missing/recreated namespaces or
// ledgers, including Omega journals, require another offline verification.
function identity(root: string) {
  const ids = [root, directory(root)];
  for (const ns of namespaces) {
    const path = join(root, ns);
    if (!lstatSync(path, { throwIfNoEntry: false })) continue;
    ids.push(ns, directory(path));
    for (const name of ledgers[ns]) {
      const ledger = join(path, name);
      if (ns === 'repair' && optionalRepair.some(n => n === name) && !lstatSync(ledger, { throwIfNoEntry: false })) {
        ids.push(name, 'absent');
        continue;
      }
      const db = file(ledger);
      if (db.size < 512n) throw new Error('Empty state ledger');
      ids.push(name, db.identity);
    }
  }
  if (ids.length === 2) throw new Error('Empty state root');
  return createHash('sha256').update(JSON.stringify(ids)).digest('hex') + '\n';
}

// Connected monitors and test workspaces never touch a production root. Legacy
// external state still requires BOTH a checkout guard and an exact pin.
export const connectedNamespace = (name: string) => /^connected-[a-f0-9]{64}$/.test(name);

// Dedicated, one-time monitor installation, not an alternative selection for
// legacy state. No migration, fallback, implicit provisioning or repinning.
let patrolRoot: string | undefined;
function patrolIdentity(root: string) {
  const owner = join(root, 'owner.sqlite');
  for (const suffix of ['-journal', '-shm', '-wal']) {
    if (lstatSync(owner + suffix, { throwIfNoEntry: false })) file(owner + suffix);
  }
  return createHash('sha256').update(identity(root) + file(owner).identity).digest('hex') + '\n';
}
function patrolDirectory(root: string) {
  external(root);
  const pin = join(process.cwd(), 'monitor.pin');
  if (file(pin).size !== 65n || readFileSync(pin, 'utf8') !== patrolIdentity(root)) throw new Error('Monitor identity changed');
  const dir = join(root, 'night');
  checkFiles(dir, false);
  return dir;
}

export function installationBase(revision: string) {
  const base = join(userInfo().homedir, 'Library/Application Support/Dawnproof');
  const runtime = join(base, `runtime-${revision}`);
  if (!/^[a-f0-9]{40}$/.test(revision) || process.cwd() !== runtime || realpathSync.native(runtime) !== runtime ||
      fileURLToPath(new URL('../../', import.meta.url)) !== runtime + sep || process.env.DAWNPROOF_STATE_ROOT !== undefined ||
      process.execPath !== join(base, 'node-26.13.1') || patrolRoot) throw new Error('Invalid patrol installation');
  directory(base);
  directory(runtime);
  return base;
}

export async function openPatrol(revision: string, provision?: (dir: string) => Promise<void>) {
  const base = installationBase(revision);
  const runtime = process.cwd();
  const root = join(base, 'monitor-v1');
  if (provision) {
    const pin = join(runtime, 'monitor.pin');
    if (lstatSync(pin, { throwIfNoEntry: false })) throw new Error('Existing monitor pin');
    mkdirSync(root, { mode: 0o700 });
    external(root);
    const dir = join(root, 'night');
    mkdirSync(dir, { mode: 0o700 });
    closeSync(openSync(join(root, 'owner.sqlite'), 'wx', 0o600));
    await provision(dir);
    for (const name of ledgers.night) checkCopy(join(dir, name), name);
    writeFileSync(pin, patrolIdentity(root), { mode: 0o600, flag: 'wx', flush: true });
  }
  const dir = patrolDirectory(root);
  patrolRoot = root;
  return dir;
}

export function stateDirectory(namespace = 'fixture'): string {
  if (patrolRoot) {
    if (namespace !== 'patrol') throw new Error('Monitor-only installation');
    return patrolDirectory(patrolRoot);
  }
  const test = /^test-[a-f0-9-]{36}$/.test(namespace);
  const connected = connectedNamespace(namespace);
  const isolated = test || connected;
  if (!isolated && !Object.hasOwn(ledgers, namespace)) throw new Error('Invalid state namespace');
  const configured = isolated ? undefined : process.env.DAWNPROOF_STATE_ROOT;
  const local = localRoot(configured === undefined);
  const lock = join(local, guard);
  let root = local;
  if (!isolated && (configured !== undefined || lstatSync(lock, { throwIfNoEntry: false }))) {
    if (configured === undefined) throw new Error('Missing external state root');
    directory(lock);
    const pin = join(lock, 'pin');
    if (file(pin).size !== 65n) throw new Error('Invalid state pin');
    external(configured);
    if (identity(configured) !== readFileSync(pin, 'utf8')) throw new Error('State identity changed');
    root = configured;
  }
  const path = join(root, namespace);
  if (root === local) mkdirSync(path, { mode: 0o700, recursive: true });
  directory(path);
  // Never hand a writable repair directory to a caller that could implicitly
  // create a journal the cold pin records as absent.
  if (root !== local && namespace === 'repair') {
    for (const name of optionalRepair) file(join(path, name));
  }
  if (connected) {
    // Set private creation modes without changing a multi-tenant process's umask.
    for (const name of ledgers.night) {
      const ledger = join(path, name);
      if (!lstatSync(ledger, { throwIfNoEntry: false })) closeSync(openSync(ledger, 'wx', 0o600));
    }
  }
  checkFiles(path, test);
  return path;
}

const requiredTables: Record<string, string[]> = {
  'incidents.sqlite': ['incidents', 'audit'], 'tools.sqlite': ['omega_durable_task_journal'],
  'watchtower.sqlite': ['limits', 'polls', 'failures', 'snapshots', 'events'], 'repairs.sqlite': ['events'],
  'publication.sqlite': ['publication', 'observation'], 'night.sqlite': ['nights', 'discoveries'],
};

function schemaDigest(db: DatabaseSync) {
  const rows = db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all();
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

function checkAddition(db: DatabaseSync, name: Addition) {
  // Includes indexes, triggers and views. Pin the schema actually created by
  // @future-agi/omega-core 1.4.0; the synthetic test opens it through the SDK.
  const omega = 'cffd61dd6bec01a7b35d7f8d9f37a09a8edc7e29e30614b6df4cf88c073e260d';
  using reference = new DatabaseSync(':memory:');
  reference.exec(emptyPublicationSchema);
  const publication = name === 'publication.sqlite';
  if (schemaDigest(db) !== (publication ? schemaDigest(reference) : omega) ||
      db.prepare('PRAGMA freelist_count').get()?.freelist_count !== 0 ||
      (publication ? db.prepare('SELECT 1 FROM publication UNION ALL SELECT 1 FROM observation LIMIT 1').get()
        : db.prepare('SELECT 1 FROM omega_durable_task_journal LIMIT 1').get())) throw new Error('Invalid staged repair ledger');
}

function checkCopy(path: string, name: string, addition?: Addition) {
  // Cold copies only. Reject every sidecar before using immutable mode, which
  // would otherwise silently ignore uncheckpointed WAL content.
  using db = new DatabaseSync(`${pathToFileURL(path).href}?immutable=1`, { readOnly: true, defensive: true });
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
  const tables = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?");
  if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get() || requiredTables[name]!.some(t => !tables.get(t))) {
    throw new Error('Invalid ledger copy');
  }
  if (addition) checkAddition(db, addition);
}

function digest(path: string) {
  const { size } = file(path);
  const hash = createHash('sha256');
  const bytes = Buffer.alloc(65536);
  const fd = openSync(path, 'r');
  try {
    for (let n; (n = readSync(fd, bytes));) hash.update(bytes.subarray(0, n));
  } finally { closeSync(fd); }
  return `${size}:${hash.digest('hex')}`;
}

// An empty or torn claim still prevents a second send. Preserve its exact
// bytes, not a parsed interpretation, in both independently verified copies.
function slackManifest(dir: string, name: string, names: string[]) {
  if (!names.includes(name.slice(0, -'.slack'.length))) throw new Error('Orphan Slack claim');
  const path = join(dir, name);
  directory(path);
  const receipts = readdirSync(path);
  const order = ['reservation.json', 'attempt.json', 'result.json'];
  const prefix = order.slice(0, receipts.length);
  if (receipts.length > order.length || prefix.some(file => !receipts.includes(file))) throw new Error('Unsafe Slack claim');
  return [`night/${name}/`, ...prefix.map(file => `night/${name}/${file}:${digest(join(path, file))}`)];
}

function manifest(root: string, copy: boolean, staged: readonly Addition[] = []) {
  const entries: string[] = [];
  if (copy && readdirSync(root).some(n => !Object.hasOwn(ledgers, n))) throw new Error('Unexpected state root entry');
  for (const ns of namespaces) {
    const dir = join(root, ns);
    if (!lstatSync(dir, { throwIfNoEntry: false })) continue;
    directory(dir);
    const names = readdirSync(dir).sort();
    const additions = ns === 'repair' ? staged : [];
    for (const name of names) {
      const path = join(dir, name);
      if (ns === 'night' && /^report-[a-z][a-z0-9-]{0,47}\.slack$/.test(name)) {
        entries.push(...slackManifest(dir, name, names));
      } else if (ns === 'night' && /^report-[a-z][a-z0-9-]{0,47}$/.test(name)) {
        directory(path);
        const reports = ['dashboard.json', 'morning-report.json', 'morning-report.md', 'operations.jsonl', 'timeline.json'];
        if (JSON.stringify(readdirSync(path).sort()) !== JSON.stringify(reports)) throw new Error('Incomplete report');
        for (const report of reports) entries.push(`${ns}/${name}/${report}:${digest(join(path, report))}`);
      } else {
        if (!ledgers[ns].includes(name) && !(ns === 'night' && name === 'status.json') &&
            !(ns === 'repair' && /^cancel-[a-f0-9]{64}$/.test(name))) throw new Error('Unsafe cold state or workspace');
        if (!additions.some(n => n === name)) entries.push(`${ns}/${name}:${digest(path)}`);
      }
    }
    if (copy) for (const name of ledgers[ns]) {
      if (names.includes(name)) checkCopy(join(dir, name), name, additions.find(n => n === name));
    }
  }
  return JSON.stringify(entries);
}

// Explicit offline verification only. This never copies data, installs a pin,
// opens the source in SQLite, or decides whether it is safe to stop a writer.
export function verifyStateCopies(backup: string, candidate: string, staged: readonly Addition[] = []): string {
  const source = localRoot(false);
  separate(backup, candidate);
  external(backup);
  external(candidate);
  const original = identity(source);
  const pin = identity(candidate);
  identity(backup);
  if (!Array.isArray(staged) || new Set(staged).size !== staged.length) throw new Error('Invalid additions');
  for (const name of staged) {
    if (!optionalRepair.includes(name) || lstatSync(join(source, 'repair', name), { throwIfNoEntry: false })) {
      throw new Error('Not an absent optional ledger');
    }
    file(join(candidate, 'repair', name));
  }
  const lock = join(source, guard);
  if (lstatSync(lock, { throwIfNoEntry: false })) {
    directory(lock);
    const installed = join(lock, 'pin');
    if (file(installed).size !== 65n || readFileSync(installed, 'utf8') !== pin) throw new Error('Already pinned');
  }
  const before = manifest(source, false);
  if (manifest(backup, true) !== before || manifest(candidate, true, staged) !== before || manifest(source, false) !== before ||
      original !== identity(source) || pin !== identity(candidate)) throw new Error('Cold state mismatch');
  return pin;
}
