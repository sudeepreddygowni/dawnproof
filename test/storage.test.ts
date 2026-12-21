import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, copyFileSync, cpSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  renameSync, rmSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { SqliteOmegaDurableTaskJournalStore } from '@future-agi/omega-core';
import { emptyPublicationSchema } from '../src/state-path.js';

// Run even the production namespace resolver in a synthetic checkout. Never
// change this process's root selection, open a real ledger, or touch its pin.
function setup(t: TestContext) {
  const base = mkdtempSync(join(realpathSync.native(tmpdir()), 'state-copy-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const cwd = join(base, 'checkout'), source = join(cwd, '.omega/dawnproof');
  const backup = join(base, 'offline'), candidate = join(base, 'private');
  const guard = join(source, 'external-state'), pin = join(guard, 'pin');
  mkdirSync(join(cwd, 'dist/src'), { mode: 0o700, recursive: true });
  copyFileSync(new URL('../src/state-path.js', import.meta.url), join(cwd, 'dist/src/state-path.mjs'));
  const schemas = {
    'night/night.sqlite': 'CREATE TABLE nights(id); CREATE TABLE discoveries(id); INSERT INTO nights VALUES(34)',
    'night/tools.sqlite': 'PRAGMA journal_mode=WAL; CREATE TABLE omega_durable_task_journal(id)',
    'repair/repairs.sqlite': 'CREATE TABLE events(id)',
    'repair/tools.sqlite': 'CREATE TABLE omega_durable_task_journal(id)',
    'repair/publication.sqlite': 'CREATE TABLE publication(id); CREATE TABLE observation(id)',
  };
  for (const [name, sql] of Object.entries(schemas)) {
    mkdirSync(join(source, name.split('/')[0]!), { recursive: true, mode: 0o700 });
    const path = join(source, name);
    writeFileSync(path, '', { flag: 'wx', mode: 0o600 });
    using db = new DatabaseSync(path);
    db.exec(sql);
  }
  for (const dest of [backup, candidate]) cpSync(source, dest, { recursive: true });
  const call = (operation: string, root?: string) => {
    const script = `import { stateDirectory, verifyStateCopies } from './dist/src/state-path.mjs';
      const [op, backup, candidate] = process.argv.slice(1);
      const staged = op === 'stage' ? ['tools.sqlite', 'publication.sqlite'] : [];
      process.stdout.write(op === 'verify' || op === 'stage' ? verifyStateCopies(backup, candidate, staged) : stateDirectory(op));`;
    return spawnSync(process.execPath, ['--input-type=module', '-e', script, operation, backup, candidate], {
      cwd, encoding: 'utf8', env: root === undefined ? {} : { DAWNPROOF_STATE_ROOT: root }, timeout: 10_000,
    });
  };
  const check = (operation: string, root?: string) => {
    const result = call(operation, root);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const blocked = (operation: string, root?: string) => {
    const result = call(operation, root);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /Error/);
  };
  const activate = (operation = 'verify') => {
    const value = check(operation);
    assert.match(value, /^[a-f0-9]{64}\n$/);
    mkdirSync(guard, { mode: 0o700 });
    writeFileSync(pin, value, { flag: 'wx', mode: 0o600 });
  };
  return { source, backup, candidate, guard, pin, activate, check, blocked };
}

test('cold verification + explicit identity pin route production only, fail closed on missing selection or fallback', t => {
  const { source, backup, candidate, pin, guard, activate, check, blocked } = setup(t);
  assert.equal(check('night'), join(source, 'night'));
  blocked('night', candidate); // no implicit activation or replacement database creation
  activate();
  assert.equal(check('night', candidate), join(candidate, 'night'));
  assert.equal(check('repair', candidate), join(candidate, 'repair'));
  const ns = `test-${randomUUID()}`;
  assert.equal(check(ns, candidate), join(source, ns));
  blocked('night');
  blocked('night', '');
  blocked('night', backup); // even a byte-identical backup isn't the live root
  blocked('night', join(source, 'night'));
  blocked('watchtower', candidate); // omitted production namespaces cannot initialize silently
  blocked('night', candidate + '/.');
  const alias = candidate + '-alias';
  symlinkSync(candidate, alias);
  blocked('night', alias);
  chmodSync(pin, 0o644);
  blocked('night', candidate);
  unlinkSync(pin);
  blocked('night', candidate);
  blocked('night');
  // Rollback only before any post-cutover operation: retired guard + old bytes.
  renameSync(guard, guard + '-retired');
  assert.equal(check('night'), join(source, 'night'));
});

test('mutable commits preserve pins, private mode violations, truncation and replaced publication ledgers do not', t => {
  const { candidate, activate, check, blocked } = setup(t);
  activate();
  const path = join(candidate, 'repair/publication.sqlite');
  { using db = new DatabaseSync(path); db.exec('INSERT INTO publication VALUES (7)'); }
  check('repair', candidate);
  chmodSync(candidate, 0o755);
  blocked('repair', candidate);
  chmodSync(candidate, 0o700);
  chmodSync(path, 0o640);
  blocked('repair', candidate);
  chmodSync(path, 0o600);
  linkSync(path, path + '-alias');
  blocked('night', candidate);
  unlinkSync(path + '-alias');
  renameSync(path, path + '-old');
  blocked('repair', candidate);
  copyFileSync(path + '-old', path);
  blocked('repair', candidate);
  unlinkSync(path);
  renameSync(path + '-old', path);
  check('night', candidate);
  truncateSync(join(candidate, 'night/tools.sqlite'));
  blocked('night', candidate);
});

test('cold copies retain empty, interrupted and complete Slack claims without allowing gaps or extra files', t => {
  const { source, backup, candidate, check, blocked } = setup(t);
  const roots = [source, backup, candidate];
  const dirs = roots.map(root => join(root, 'night/report-daybreak'));
  const claims = dirs.map(dir => `${dir}.slack`);
  for (const dir of dirs) {
    mkdirSync(dir, { mode: 0o700 });
    for (const file of ['dashboard.json', 'morning-report.json', 'morning-report.md', 'operations.jsonl', 'timeline.json']) {
      writeFileSync(join(dir, file), 'synthetic', { mode: 0o600 });
    }
  }
  mkdirSync(claims[0]!, { mode: 0o700 });
  blocked('verify');
  for (const dir of claims.slice(1)) mkdirSync(dir, { mode: 0o700 });
  check('verify');
  const add = (name: string) => {
    for (const dir of claims) writeFileSync(join(dir, name), '{', { mode: 0o600 });
  };
  add('attempt.json');
  blocked('verify');
  add('reservation.json');
  check('verify');
  add('result.json');
  check('verify');
  const result = join(claims[2]!, 'result.json');
  writeFileSync(result, '}');
  blocked('verify');
  writeFileSync(result, '{');
  chmodSync(result, 0o644);
  blocked('verify');
  chmodSync(result, 0o600);
  add('unrecognized.json');
  blocked('verify');
});

function beforeRepairTools(t: TestContext) {
  const roots = setup(t);
  for (const root of [roots.source, roots.backup, roots.candidate]) {
    for (const name of ['tools.sqlite', 'publication.sqlite']) unlinkSync(join(root, 'repair', name));
  }
  return roots;
}

async function provision(candidate: string) {
  const tools = join(candidate, 'repair/tools.sqlite'), publication = join(candidate, 'repair/publication.sqlite');
  writeFileSync(tools, '', { mode: 0o600, flag: 'wx' });
  const journal = await SqliteOmegaDurableTaskJournalStore.open(tools);
  await journal.close();
  writeFileSync(publication, '', { mode: 0o600, flag: 'wx' });
  using db = new DatabaseSync(publication);
  db.exec(emptyPublicationSchema);
  const columns = (name: string) => db.prepare('SELECT name FROM pragma_table_info(?) ORDER BY cid').all(name).map(c => c.name);
  assert.deepEqual(columns('publication'), ['candidate', 'effect', 'plan', 'intent', 'authorization', 'receipt']);
  assert.deepEqual(columns('observation'), ['plan', 'started', 'result']);
  return { tools, publication };
}

test('repairs-only history pins as-is without implicit creation or post-activation repinning', async t => {
  const { candidate, check, activate, blocked } = beforeRepairTools(t);
  activate();
  check('night', candidate);
  blocked('repair', candidate);
  await provision(candidate);
  blocked('night', candidate);
  blocked('stage');
});

test('only explicit, empty, exact SDK and publication schemas may be staged on a candidate', async t => {
  const { source, backup, candidate, check, activate, blocked } = beforeRepairTools(t);
  blocked('stage');
  const { tools, publication } = await provision(candidate);
  blocked('verify');
  const original = readFileSync(publication);
  for (const sql of ["INSERT INTO observation VALUES('rogue',1,NULL)", 'CREATE TABLE extra(id)',
    'CREATE TRIGGER interfere AFTER INSERT ON publication BEGIN DELETE FROM publication; END']) {
    { using db = new DatabaseSync(publication); db.exec(sql); }
    blocked('stage');
    writeFileSync(publication, original);
  }
  { using db = new DatabaseSync(tools); db.exec('DROP INDEX omega_durable_task_journal_task_idx'); }
  blocked('stage');
  const journal = await SqliteOmegaDurableTaskJournalStore.open(tools);
  await journal.close();
  for (const root of [source, backup]) {
    const path = join(root, 'repair/publication.sqlite');
    copyFileSync(publication, path);
    blocked('stage');
    unlinkSync(path);
  }
  activate('stage');
  check('repair', candidate);
  unlinkSync(publication);
  blocked('night', candidate);
});

test('offline check rejects unsafe workspace, sidecars, changed backup, symlinks and identical corrupt copies', t => {
  const { source, backup, candidate, check, blocked } = setup(t);
  const extra = join(source, 'repair', 'f'.repeat(64));
  mkdirSync(extra, { mode: 0o700 });
  blocked('verify');
  rmSync(extra, { recursive: true });
  const wal = join(candidate, 'night/tools.sqlite-wal');
  writeFileSync(wal, 'partial', { mode: 0o600 });
  blocked('verify');
  unlinkSync(wal);
  const backupDb = join(backup, 'night/night.sqlite');
  const original = readFileSync(backupDb);
  { using db = new DatabaseSync(backupDb); db.exec('DELETE FROM nights'); }
  blocked('verify');
  unlinkSync(backupDb);
  symlinkSync(join(source, 'night/night.sqlite'), backupDb);
  blocked('verify');
  unlinkSync(backupDb);
  writeFileSync(backupDb, original, { mode: 0o600 });
  check('verify');
  for (const root of [source, backup, candidate]) writeFileSync(join(root, 'night/night.sqlite'), Buffer.alloc(4096, 65));
  blocked('verify');
});
