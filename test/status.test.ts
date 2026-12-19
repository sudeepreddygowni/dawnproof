import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { observe } from '../src/heartbeat.js';
import { NightStore } from '../src/night-state.js';
import { stateDirectory } from '../src/state-path.js';
import { publishStatus, readStatus } from '../src/status.js';
import { observations, start, transport, window } from './night-fixtures.js';
import { workspace } from './support.js';

function setup(t: TestContext) {
  const { namespace } = workspace(t);
  const directory = stateDirectory(namespace);
  const store = new NightStore(namespace);
  t.after(() => store[Symbol.dispose]());
  const run = store.start(window, start);
  const read = (now = start) => readStatus(directory, window.id, now);
  return { store, run, directory, read, file: join(directory, 'status.json') };
}

test('projection is allowlisted, private, tied to the expected run and fresh, including terminal samples', async t => {
  const { store, run, directory, read, file } = setup(t);
  assert.equal(read(), undefined);
  const sources = observations();
  const head = 'b'.repeat(40);
  const secret = 'token-sensitive-/private/project';
  run.fixtureNamespace = secret;
  run.polls.push({ epoch: secret, started: start, completed: start, head,
    ci: await sources.ci(head, transport), sonar: await sources.sonar(head, transport) });
  run.used.apiRequests = 12;
  run.nextAt = start + 30_000;
  using observer = observe(store, run, () => start, () => 0, start + 60_000);
  const beat = run.beats!.at(-1)!;
  beat.blockers.push(secret);
  publishStatus(directory, run, start);
  assert.equal(fs.statSync(file).mode & 0o7777, 0o600);
  const body = fs.readFileSync(file, 'utf8');
  for (const banned of [secret, beat.instance, head, 'src/auth.ts', 'example']) assert.ok(!body.includes(banned));
  assert.deepEqual(read(start + 100), { schema: 'dawnproof.status.v1', run: window.id, at: start, state: 'waiting',
    lastCompleted: start, next: run.nextAt, collectedAt: start, remaining: { ...window.limits, apiRequests: window.limits.apiRequests - 12 },
    blockers: ['live_repair_disabled', 'quality_gate', 'ci_failed'], ageMs: 100, collectionAgeMs: 100 });
  assert.equal(readStatus(directory, 'other', start), undefined);
  assert.equal(read(start - 1), undefined);
  assert.equal(read(start + 120_001), undefined);
  run.finished = start;
  run.stop = 'shutdown';
  observer.pulse();
  assert.equal(read()?.state, 'terminal');
  assert.equal(read()?.next, null);
  assert.equal(read(start + 120_001), undefined);
});

test('partial, oversized, injected, loose-mode, linked or unauthorized status is never trusted', t => {
  const { store, run, directory, read, file } = setup(t);
  using observer = observe(store, run, () => start, () => 0, start + 60_000);
  assert.equal(observer.signal.aborted, false);
  const raw = fs.readFileSync(file, 'utf8');
  for (const body of [raw.slice(0, -10), 'x'.repeat(5000), raw.replace('{', '{"extra":1,'), raw.replace('{', '{"run":"other",'),
    raw.replace('waiting', 'approved'), raw.replace('live_repair_disabled', 'injected'), raw.replace('"repairs":0', '"repairs":-1')]) {
    fs.writeFileSync(file, body);
    assert.equal(read(), undefined);
  }
  fs.writeFileSync(file, raw);
  const other = join(directory, 'other');
  fs.renameSync(file, other);
  for (const link of [fs.symlinkSync, fs.linkSync]) {
    link(other, file);
    assert.equal(read(), undefined);
    assert.throws(() => publishStatus(directory, run, start));
    fs.unlinkSync(file);
  }
  fs.renameSync(other, file);
  for (const [path, mode] of [[file, 0o600], [directory, 0o700]] as const) {
    fs.chmodSync(path, mode | 0o044);
    assert.equal(read(), undefined);
    assert.throws(() => publishStatus(directory, run, start));
    fs.chmodSync(path, mode);
  }
  t.mock.method(process as { getuid(): number }, 'getuid', () => -1);
  assert.equal(read(), undefined);
  assert.throws(() => publishStatus(directory, run, start));
});

test('ENOSPC cannot roll back a heartbeat or replace the last complete view', t => {
  const { store, run, directory, read } = setup(t);
  let now = start;
  using observer = observe(store, run, () => now, () => now - start, start + 60_000);
  const fail = t.mock.method(fs, 'fsyncSync', () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); });
  now++;
  observer.pulse();
  assert.equal(fail.mock.callCount(), 1);
  assert.equal(read(now)?.at, start);
  assert.equal(store.read(window.id)?.beats?.at(-1)?.at, now);
  assert.ok(!fs.readdirSync(directory).some(n => n.startsWith('.status-')));
  fail.mock.restore();
  now++;
  observer.pulse();
  assert.equal(read(now)?.at, now);
});

test('SIGKILL just before rename leaves the previous projection and the next committed heartbeat', async t => {
  const { namespace } = workspace(t), dir = stateDirectory(namespace);
  const child = fork(new URL('./status-child.js', import.meta.url), [namespace, 'crash'], { env: {}, execArgv: [], timeout: 15_000 });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  assert.equal(readStatus(dir, window.id, start + 1)?.at, start);
  assert.ok(fs.readdirSync(dir).some(n => n.startsWith('.status-')));
  using store = new NightStore(namespace);
  assert.equal(store.read(window.id)?.beats?.at(-1)?.at, start + 1);
});

test('concurrent reads beside the exclusive DB owner never combine two generations', async t => {
  const { namespace } = workspace(t), dir = stateDirectory(namespace);
  const child = fork(new URL('./status-child.js', import.meta.url), [namespace, 'race'], { env: {}, execArgv: [], timeout: 15_000 });
  const exit = once(child, 'exit');
  assert.equal((await once(child, 'message'))[0], 'ready');
  child.send('go');
  let samples = 0;
  while (child.exitCode === null && !child.signalCode) {
    const view = readStatus(dir, window.id, start + 64);
    if (view) {
      assert.equal(view.remaining.apiRequests, window.limits.apiRequests - (view.at - start));
      samples++;
    }
    await setImmediate();
  }
  assert.deepEqual(await exit, [0, null]);
  assert.ok(samples > 0);
  assert.equal(readStatus(dir, window.id, start + 64)?.at, start + 64);
});
