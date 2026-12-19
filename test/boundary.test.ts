import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import test from 'node:test';
import { admitted, consumeGrant, controls, repairPolicy, verifyProof, type BoundaryEvidence } from '../src/boundary.js';
import { hash } from '../src/fixture.js';
import * as boundary from '../src/boundary.js';
import { checkSeed, currentSeed, scheduledRepair, seedIncident } from '../src/night-repair.js';
import { NightStore, type Poll, type Window } from '../src/night-state.js';
import { replayEvidence } from '../src/repair/cli.js';
import { buildTask } from '../src/repair/task.js';
import { schedule } from '../src/scheduler.js';
import { seed } from '../src/seeded.js';
import { start, window } from './night-fixtures.js';
import { workspace } from './support.js';

// Disposable test keys, never used by issueGrant. A valid packet is NOT a sandbox.
const operator = generateKeyPairSync('ed25519'), attestor = generateKeyPairSync('ed25519');
const trust = { operator: operator.publicKey, attestor: attestor.publicKey };
const task = buildTask(replayEvidence(), 'live');
const config: Window = { ...window, mode: 'live', limits: { ...window.limits, repairs: 1, modelRequests: 6 } };
function signed<T>(body: T, key: KeyObject) {
  return { body, signature: sign(null, Buffer.from(JSON.stringify(body)), key).toString('base64') };
}
function proof(modify?: (evidence: BoundaryEvidence) => void, deadline = start + 180_000) {
  const evidence: BoundaryEvidence = { schema: 'dawnproof.boundary.v1', environment: 'isolated-linux',
    image: hash('image'), policy: hash('policy'), workload: hash('test'), testedAt: start, expiresAt: start + 240_000,
    controls: Object.fromEntries(controls.map(name => [name, { passed: true, receiptDigest: hash(name) }])) as BoundaryEvidence['controls'] };
  modify?.(evidence);
  return { approval: signed(repairPolicy(config, task, evidence, deadline), operator.privateKey),
    boundary: signed(evidence, attestor.privateKey) };
}

test('independent authorization binds the precise shift, worker, budget, source and expiry; no packet is a grant', async t => {
  const packet = proof();
  assert.ok(verifyProof(config, task, packet, trust, start));
  for (const at of [start - 1, start + 180_000, NaN]) assert.equal(verifyProof(config, task, packet, trust, at), false);
  assert.equal(verifyProof({ ...config, id: 'different' }, task, packet, trust, start), false);
  assert.equal(verifyProof(config, { ...task, allowed: ['test/'] }, packet, trust, start), false);
  assert.equal(verifyProof(config, task, packet, { ...trust, operator: trust.attestor }, start), false);
  assert.equal(verifyProof(config, task, proof(undefined, start + 180_001), trust, start), false);
  const changed = structuredClone(packet);
  Object.assign(changed.approval.body, { publish: true });
  assert.equal(verifyProof(config, task, changed, trust, start), false);
  const fake = { authorizationRef: hash(packet.approval.signature), deadlineMs: packet.approval.body.deadlineMs };
  assert.equal(admitted(fake, config, task), false);
  assert.equal(consumeGrant(fake, task), null);
  await assert.rejects(schedule(config, { namespace: workspace(t).namespace, grant: fake }), /Untrusted live driver/);
});

test('even signed incomplete, expired, failed or unbound boundary receipts cannot authorize repair', () => {
  for (const name of controls) {
    const failed = proof(b => { b.controls[name].passed = false; });
    assert.equal(verifyProof(config, task, failed, trust, start), false, name);
  }
  for (const packet of [proof(b => { b.expiresAt = start + 1; }), proof(b => { b.testedAt++; }),
    proof(b => { b.controls.shellDenied.receiptDigest = ''; }), proof(b => { Reflect.deleteProperty(b.controls, 'privateStorage'); }),
    proof(b => { b.workload = 'host'; })]) assert.equal(verifyProof(config, task, packet, trust, start), false);
});

test('replayed diagnosis needs the current failed pinned attempt, not a stale observation or another branch', () => {
  const current = { source: 'github', branch: seed.branch, status: 'failed', seeded: true, sha: seed.sha, headSha: seed.sha,
    workflowId: seed.workflow, workflowPath: '.github/workflows/seeded.yml', runId: seed.runId, attempt: seed.attempt,
    reason: 'seeded_demonstration_failure', collectedAt: new Date(start).toISOString() } as const;
  assert.ok(currentSeed(current, start));
  assert.equal(currentSeed(current, start + 60_001), false);
  for (const data of [{ branch: 'main' }, { headSha: 'f'.repeat(40) }, { attempt: 2 }, { seeded: false },
    { workflowId: 1 }, { reason: 'unknown' }, { runId: 1 }]) assert.equal(currentSeed({ ...current, ...data }, start), false);
});

test('bootstrap cannot export grants; a valid test signature does not reach the scheduler or retain the sandbox', async t => {
  assert.equal('issueGrant' in boundary, false);
  const { namespace } = workspace(t);
  using store = new NightStore(namespace);
  const grant = { authorizationRef: hash('synthetic'), deadlineMs: start + 180_000 };
  assert.throws(() => boundary.bindReservation(grant, store, config.id, 'synthetic', task), /Missing live admission/);
  let disposals = 0;
  const packet = proof();
  const runner = { ...packet.boundary.body, executable: '/never/run', sandbox: { async dispose() { disposals++; } } };
  await assert.rejects(boundary.runAutonomous(config, packet, runner as unknown as boundary.MeasuredRunner,
    new AbortController().signal));
  assert.equal(disposals, 1);
});

test('worker freshness persists body-only seed throttles across a scheduler restart', async t => {
  const { namespace } = workspace(t);
  const now = Date.now();
  {
    using store = new NightStore(namespace);
    const run = store.start(config, start);
    const receipt = await checkSeed(async () => Response.json({ message: 'You have exceeded a secondary rate limit.' },
      { status: 403 }), store, run, Date.now);
    assert.equal(receipt.reason, 'rate_limited');
    assert.equal(run.cooldown, receipt.retryAt);
    assert.equal(currentSeed(receipt, now), false);
  }
  using reopened = new NightStore(namespace);
  const run = reopened.read(config.id)!;
  assert.ok(run.cooldown > now);
  assert.equal(run.events.at(-1)?.kind, 'api.cooldown');
});

test('lost live admission after a durable reservation quarantines the incident, without another worker or refund', async t => {
  const { namespace } = workspace(t);
  const poll: Poll = { epoch: 'test', started: start, completed: null, reservation: {
    authorizationRef: hash('synthetic'), deadlineMs: start + 180_000, attempt: task.attemptId } };
  {
    using store = new NightStore(namespace);
    const run = store.start(config, start);
    run.polls.push(poll);
    store.discover(run, poll, [seedIncident(task, start)], start);
    run.used.repairs = 1;
    run.used.modelRequests = 6;
    store.save(run, start, 'repair.reserved');
  }
  using store = new NightStore(namespace);
  const run = store.start(config, start + 1);
  await scheduledRepair(store, run, run.polls[0]!, new AbortController().signal, () => start + 1, async () => assert.fail());
  assert.equal(run.incidents[0]?.state, 'quarantined');
  assert.equal(run.events.at(-1)?.kind, 'repair.ambiguous');
  assert.equal(run.used.modelRequests, 6);
  assert.equal(run.used.repairs, 1);
  assert.equal(run.polls[0]?.repair, undefined);
});
