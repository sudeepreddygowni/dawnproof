import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { continuous } from '../src/continuous.js';
import { checkSlackRun, claimPatrol, patrolWindow } from '../src/final-dawn.js';
import { hash } from '../src/fixture.js';
import { initializePatrol, NightStore } from '../src/night-state.js';
import { finalizePatrol } from '../src/patrol-evidence.js';
import { openPatrol, stateDirectory } from '../src/state-path.js';
import { observations, start, transport, window } from './night-fixtures.js';
import { workspace } from './support.js';

const args = ['final-dawn-20261220', window.start, '2026-12-21T07:00:00+05:30', '15'];
const revision = '3'.repeat(40);

test('patrol cannot fall back to checkout or overtake an existing ledger', async t => {
  assert.throws(() => stateDirectory('patrol'));
  assert.throws(() => new NightStore('patrol'));
  await assert.rejects(openPatrol(revision), /Invalid patrol installation/);
  const dir = join(stateDirectory(workspace(t).namespace), 'isolated');
  mkdirSync(dir, { mode: 0o700 });
  await initializePatrol(dir);
  for (const name of ['night.sqlite', 'tools.sqlite']) {
    const path = join(dir, name);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    using db = new DatabaseSync(path, { readOnly: true });
    assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
  }
  await assert.rejects(initializePatrol(dir), /EEXIST/);
  for (const invalid of [['first-night-2026-12-18'], ['other', ...args.slice(1)], [...args.slice(0,3), '5'],
    [...args.slice(0,2), '2026-12-21T05:00:00+05:30', '15']]) assert.throws(() => patrolWindow(invalid, start));
});

test('final notification config must be complete, pinned and bound to the exact run before any claim', () => {
  const keys = ['DAWNPROOF_SLACK_APPROVED_RUN_ID', 'DAWNPROOF_SLACK_DESTINATION_SHA256', 'DAWNPROOF_SLACK_WEBHOOK_URL'];
  const url = ['https://hooks.slack.com/services', 'T00000000', 'B00000000', 'X'.repeat(24)].join('/');
  const id = args[0]!;
  try {
    assert.equal(checkSlackRun(id), false);
    process.env.DAWNPROOF_SLACK_WEBHOOK_URL = url;
    assert.throws(() => checkSlackRun(id), /Slack/);
    Object.assign(process.env, { DAWNPROOF_SLACK_DESTINATION_SHA256: hash(url), DAWNPROOF_SLACK_APPROVED_RUN_ID: 'final-dawn-slack-test' });
    assert.throws(() => checkSlackRun(id), /Slack/);
    process.env.DAWNPROOF_SLACK_APPROVED_RUN_ID = id;
    assert.equal(checkSlackRun(id), true);
    process.env.DAWNPROOF_SLACK_DESTINATION_SHA256 = hash('other');
    assert.throws(() => checkSlackRun(id), /Slack/);
  } finally { for (const key of keys) delete process.env[key]; }
});

test('exclusive claim survives SIGKILL and admits only the identical window on restart', async t => {
  const owner = join(stateDirectory(workspace(t).namespace), 'owner.sqlite');
  const child = fork(new URL('./patrol-child.js', import.meta.url), [owner, ...args], { env: {}, execArgv: [], timeout: 15000 });
  const exit = once(child, 'exit');
  const [ready] = await Promise.race([once(child, 'message'), exit]);
  assert.equal(ready, 'claimed');
  const config = patrolWindow(args, start);
  {
    using other = new DatabaseSync(owner, { timeout: 0 });
    assert.throws(() => claimPatrol(other, config), /locked/);
  }
  child.kill('SIGKILL');
  assert.deepEqual(await exit, [null, 'SIGKILL']);
  {
    using db = new DatabaseSync(owner);
    assert.throws(() => claimPatrol(db, { ...config, id: 'final-dawn-20261221' }), /Pending/);
  }
  using resumed = new DatabaseSync(owner);
  claimPatrol(resumed, config);
  assert.equal(resumed.prepare('SELECT count(*) AS n FROM active').get()?.n, 1);
});

test('terminal briefing replay binds all formats, public timeline and receipt status without modifying the five originals', async t => {
  const { namespace } = workspace(t);
  let wall = start;
  const data = await continuous(['sample', window.start, '2026-12-20T23:05:00+05:30', '5'], { namespace,
    now: () => wall, monotonic: () => wall - start, async pause(ms) { wall += ms; }, sources: observations(), transport });
  const manifest = await finalizePatrol(data, revision, namespace);
  const root = stateDirectory(namespace), dir = join(root, 'briefing-sample');
  assert.equal(readdirSync(join(root, 'report-sample')).length, 5);
  assert.equal(manifest.delivery, 'disabled');
  assert.equal(manifest.unattendedAttestation, null);
  for (const [name, digest] of Object.entries(manifest.sha256)) {
    const path = name.startsWith('report/') ? join(root, 'report-sample/morning-report.json') : join(dir, name);
    assert.equal(hash(readFileSync(path, 'utf8')), digest);
    assert.equal(statSync(path).mode & 0o777, 0o600);
  }
  const log = readFileSync(join(dir, 'run-log.jsonl'), 'utf8');
  assert.match(log, /patrol.diagnostician/);
  assert.match(log, /workflow_checkpoint_[a-f0-9-]{36}/);
  assert.match(readFileSync(join(dir, 'morning-report.html'), 'utf8'), /Ledger replay validated/);
  const summary = readFileSync(join(dir, 'public-briefing.md'), 'utf8');
  assert.match(summary, /synthetic_monitoring/);
  assert.doesNotMatch(summary, /src\/auth|hooks.slack|\/Users\/|test-[0-9a-f]{8}/);
  assert.doesNotMatch(log, /src\/auth|hooks.slack|\/Users\/|test-[0-9a-f]{8}/);
  assert.deepEqual(await finalizePatrol(data, revision, namespace), manifest);
  const changed = structuredClone(data);
  changed.activity.completed++;
  await assert.rejects(finalizePatrol(changed, revision, namespace));
  writeFileSync(join(root, 'report-sample/morning-report.json'), '{}');
  await assert.rejects(finalizePatrol(data, revision, namespace), /Export mismatch/);
});
