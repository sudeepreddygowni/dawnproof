import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { localVerdict } from '../src/fixture.js';
import { runFixture } from '../src/host.js';
import { count, counts, workspace } from './support.js';

async function childRun(namespace: string, barrier?: 'worker' | 'verify') {
  const child = fork(new URL('./child.js', import.meta.url), [namespace, barrier ?? 'none'], {
    env: {}, execArgv: [], timeout: 25_000,
  });
  const exit = once(child, 'exit');
  try {
    const message = await Promise.race([
      once(child, 'message').then(([value]) => value),
      exit.then(([code, signal]) => { throw new Error(`Child exited before acknowledgement: ${code}/${signal}`); }),
    ]);
    if (barrier) {
      assert.equal(message, barrier);
      await assert.rejects(runFixture(namespace), /database is locked/);
      assert.ok(child.kill('SIGKILL'));
    }
    const [code, signal] = await exit;
    assert.deepEqual([code, signal], barrier ? [null, 'SIGKILL'] : [0, null]);
    return { message, code, signal };
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await exit;
    }
  }
}

test('SIGKILL in verification: fresh host resumes the committed repair, not earlier steps', async t => {
  const { namespace, open } = workspace(t);
  const killed = await childRun(namespace, 'verify');
  let checkpoint;
  {
    using db = open();
    const last = db.prepare(`SELECT seq,checkpoint,detail FROM audit WHERE kind='checkpoint.committed'
      ORDER BY seq DESC LIMIT 1`).get();
    assert.ok(last && typeof last.checkpoint === 'string');
    checkpoint = last.checkpoint;
    const detail = JSON.parse(String(last.detail));
    assert.deepEqual(detail.completed, ['input', 'reproduce', 'diagnose', 'repair']);
    assert.deepEqual(detail.next, ['verify']);
    const entered = db.prepare("SELECT seq FROM audit WHERE kind='verification.entered'").get();
    assert.ok(Number(entered?.seq) > Number(last.seq));
    assert.equal(db.prepare('SELECT json_extract(snapshot,\'$.id\') id FROM incidents').get()?.id, checkpoint);
    assert.equal(count(db, 'workflow.finished'), 0);
  }
  const restarted = await childRun(namespace);
  assert.equal(restarted.message.status, 'resumed');
  assert.equal(restarted.message.verdict, localVerdict);
  const duplicate = await runFixture(namespace);
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(duplicate.checkpoint, restarted.message.checkpoint);
  using db = open();
  assert.equal(db.prepare("SELECT checkpoint FROM audit WHERE kind='workflow.resuming'").get()?.checkpoint, checkpoint);
  assert.deepEqual(counts(db), { input: 1, reproduce: 1, diagnose: 1, repair: 1, verify: 2, final: 1 });
  assert.equal(count(db, 'repair.planned'), 1);
  assert.equal(count(db, 'repair.started'), 1);
  assert.equal(count(db, 'repair.recorded'), 1);
  assert.equal(count(db, 'verification.entered'), 2);
  assert.equal(count(db, 'workflow.finished'), 1);
  assert.equal(count(db, 'incident.duplicate'), 1);
  assert.equal(db.prepare('SELECT count(*) n FROM incidents').get()?.n, 1);
  console.log(JSON.stringify({ at: new Date().toISOString(), simulated: true, stopped: killed.signal,
    resumedFrom: checkpoint, restartExit: restarted.code, final: duplicate.checkpoint,
    starts: counts(db), verdict: duplicate.verdict }));
});

test('SIGKILL during the supervised stand-in: unresolved effect is quarantined, never relaunched', async t => {
  const { namespace, open } = workspace(t);
  const killed = await childRun(namespace, 'worker');
  await assert.rejects(runFixture(namespace), /Ambiguous simulated repair/);
  await assert.rejects(runFixture(namespace), /quarantined/);
  using db = open();
  const row = db.prepare("SELECT effect,json_extract(snapshot,'$.id') id FROM incidents").get();
  assert.equal(row?.effect, 'quarantined');
  assert.equal(count(db, 'repair.planned'), 1);
  assert.equal(count(db, 'repair.started'), 1);
  assert.equal(count(db, 'repair.recorded'), 0);
  assert.equal(count(db, 'verification.entered'), 0);
  assert.equal(counts(db).repair, 1);
  console.log(JSON.stringify({ at: new Date().toISOString(), simulated: true, during: killed.message,
    stopped: killed.signal, checkpoint: row?.id, effect: row?.effect, starts: counts(db) }));
});
