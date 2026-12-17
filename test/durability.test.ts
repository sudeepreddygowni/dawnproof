import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { hash, incident, localVerdict } from '../src/fixture.js';
import { runFixture } from '../src/host.js';
import { stateDirectory } from '../src/state-path.js';
import { IncidentStore, incidentKey } from '../src/store.js';
import { count, counts, workspace } from './support.js';

test('incident key includes repository, run, attempt and SHA', () => {
  const key = incidentKey(incident);
  for (const delta of [{ repoId: 2 }, { runId: 43 }, { attempt: 2 }, { sha: 'b'.repeat(40) }]) {
    assert.notEqual(incidentKey({ ...incident, ...delta }), key);
  }
  assert.throws(() => incidentKey({ ...incident, attempt: 0 }));
  assert.throws(() => incidentKey({ ...incident, sha: '../bad' }));
});

for (const boundary of ['repair', 'finished']) {
  test(`SQLite abort at ${boundary} rolls back the checkpoint and stops synchronous execution`, async t => {
    const { namespace, open } = workspace(t);
    {
      using db = open();
      new IncidentStore(db, incident);
      const condition = boundary === 'repair' ? "json_extract(NEW.detail,'$.step')=3"
        : "json_extract(NEW.detail,'$.phase')='finished'";
      db.exec(`CREATE TRIGGER fail_audit BEFORE INSERT ON audit
        WHEN NEW.kind='checkpoint.committed' AND ${condition}
        BEGIN SELECT RAISE(ABORT,'checkpoint storage unavailable'); END`);
    }
    await assert.rejects(runFixture(namespace), /checkpoint storage unavailable/);
    {
      using db = open();
      const row = db.prepare(`SELECT json_extract(snapshot,'$.superstep') step,
        json_extract(snapshot,'$.phase') phase FROM incidents`).get();
      assert.equal(row?.step, boundary === 'repair' ? 2 : 5);
      assert.equal(row?.phase, 'after_superstep');
      assert.equal(count(db, 'verification.entered'), boundary === 'repair' ? 0 : 1);
      assert.equal(count(db, 'repair.recorded'), 1);
      assert.equal(count(db, 'workflow.finished'), 0);
      db.exec('DROP TRIGGER fail_audit');
    }
    const result = await runFixture(namespace);
    assert.equal(result.status, 'resumed');
    assert.equal(result.verdict, localVerdict);
    using db = open();
    assert.equal(count(db, 'repair.planned'), 1);
    assert.equal(count(db, 'repair.started'), 1);
    assert.equal(count(db, 'repair.recorded'), 1);
    assert.equal(count(db, 'verification.entered'), 1);
    assert.equal(counts(db).diagnose, 1);
    assert.equal(counts(db).final, 1);
  });
}

test('incompatible metadata, corrupt snapshot, missing checkpoint and tampered receipt fail closed', async t => {
  const { namespace, open } = workspace(t);
  await runFixture(namespace);
  for (const [column, error] of [
    ['version', /Incompatible graph/], ['input_hash', /incident input/],
    ['checksum', /Corrupt checkpoint/], ['diff_hash', /Corrupt repair receipt/],
  ] as const) {
    let original;
    {
      using db = open();
      original = db.prepare(`SELECT ${column} AS value FROM incidents`).get()?.value;
      assert.equal(typeof original, 'string');
      db.exec(`UPDATE incidents SET ${column}='incompatible'`);
    }
    await assert.rejects(runFixture(namespace), error);
    using db = open();
    db.prepare(`UPDATE incidents SET ${column}=?`).run(String(original));
  }
  {
    using db = open();
    db.exec('UPDATE incidents SET snapshot=NULL,checksum=NULL');
  }
  await assert.rejects(runFixture(namespace), /Missing or stale checkpoint/);
  using db = open();
  assert.equal(count(db, 'repair.planned'), 1);
  assert.equal(count(db, 'incident.duplicate'), 0);
});

test('stale SHA, incompatible graph and invalid frontier are rejected even with fresh checksums', async t => {
  const { namespace, open } = workspace(t);
  await runFixture(namespace);
  let original;
  {
    using db = open();
    original = String(db.prepare('SELECT snapshot FROM incidents').get()?.snapshot);
  }
  for (const [path, value, error] of [
    ['$.state.input.sha', 'b'.repeat(40), /Incompatible checkpoint/],
    ['$.graphFingerprint', 'wrong', /Incompatible checkpoint/],
    ['$.nextNodeIds[0]', 'repair', /Invalid checkpoint frontier/],
    ['$.state.nodes.repair.content.centsPerDollar', 99, /does not match/],
    ['$.state.nodes.verify.content', 'neutral', /Missing local evidence/],
    ['$.state.nodes.verify.content', 'failed', /Missing local evidence/],
    ['$.state.nodes.final', 'remote_verified', /Incomplete fixture/],
  ] as const) {
    {
      using db = open();
      const changed = String(db.prepare('SELECT json_set(?, ?, ?) cp').get(original, path, value)?.cp);
      db.prepare('UPDATE incidents SET snapshot=?,checksum=?').run(changed, hash(changed));
    }
    await assert.rejects(runFixture(namespace), error);
  }
  using db = open();
  assert.equal(count(db, 'incident.duplicate'), 0);
  assert.equal(count(db, 'repair.planned'), 1);
});

test('synthetic neutral, failed or stale gate claims cannot replace a local verdict', async t => {
  const { namespace, open } = workspace(t);
  const result = await runFixture(namespace);
  assert.equal(result.verdict, 'fixture_local_pass_remote_unverified');
  for (const [gate, sha] of [['neutral', incident.sha], ['failed', incident.sha], ['passed', 'b'.repeat(40)]]) {
    {
      using db = open();
      const forged = JSON.stringify({ gate, sha, verdict: 'verified' });
      const changed = String(db.prepare(`SELECT json_set(snapshot, '$.state.nodes.final', json(?)) cp
        FROM incidents`).get(forged)?.cp);
      db.prepare('UPDATE incidents SET snapshot=?,checksum=?').run(changed, hash(changed));
    }
    await assert.rejects(runFixture(namespace), /Incomplete fixture/);
  }
});

test('state rejects escaped namespaces and database symlinks', async t => {
  const { namespace } = workspace(t);
  assert.throws(() => stateDirectory('../outside'), /Invalid state namespace/);
  const root = stateDirectory(namespace);
  symlinkSync('untrusted.sqlite', join(root, 'incidents.sqlite'));
  await assert.rejects(runFixture(namespace), /Unsafe state file/);
});
