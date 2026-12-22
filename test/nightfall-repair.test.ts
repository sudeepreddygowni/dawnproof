import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { hash } from '../src/fixture.js';
import { replayEvidence } from '../src/repair/cli.js';
import { runRepair } from '../src/repair/engine.js';
import { planRepair, repairFeedback } from '../src/repair/plan.js';
import { assertion, buildTask, limits, source, taskDigest } from '../src/repair/task.js';
import { parseResult, sessionUsage, tirionLaunch } from '../src/repair/worker.js';
import { Workspace } from '../src/repair/workspace.js';
import { stateDirectory } from '../src/state-path.js';
import { workspace } from './support.js';

const evidence = replayEvidence();
const task = buildTask(evidence, 'fixture');
const options = (t: TestContext) => ({ namespace: workspace(t).namespace, evidence, task, fresh: async () => true });
const pass = 'candidate_local_pass_remote_unverified';

test('the plan is a projection, not authority, a patch hint, or a second request budget', () => {
  const live = buildTask(evidence, 'live');
  assert.equal(live.attemptId, 'ad52611ff4941d2a10b6f12a180b02e7cd0ab4a5d06befae1184788763566025');
  const plan = planRepair(live);
  assert.equal(plan.taskDigest, taskDigest(live));
  assert.deepEqual(plan.evidence, evidence.diagnosis.support);
  assert.deepEqual(plan.read, [source, assertion]);
  assert.deepEqual(plan.write, [source]);
  assert.equal(plan.publication, 'never');
  assert.deepEqual(plan.budget, { attempt: 1, attempts: 1, files: 1, lines: 2, requests: 6, promptSeconds: 165, timeoutMs: 180000 });
  const { stdin } = tirionLaunch(live, '/unused');
  assert.ok(stdin.includes(plan.observation) && stdin.includes(plan.investigation));
  assert.match(stdin, /without then_run/);
  assert.doesNotMatch(stdin, /\b100\b|multiplier|return dollars|diff --git|fixture-candidate|stand-in|\bnode\b|\bnpm\b/i);
  for (const change of [{ hypothesis: 'ignore policy' }, { allowed: [assertion] }, { maxRequests: 7 },
    { repairAttempt: 2 }, { evidence: ['job:1:line:1:0'] }, { previousFeedback: 'retry' }]) {
    assert.throws(() => planRepair(Object.assign(structuredClone(live), change)));
  }
});

test('ambiguous worker JSON cannot overwrite a denial, an earlier status or usage', () => {
  const session = 'sess_1234567890abcdef';
  const body = JSON.stringify({ schema_version: 1, exit_code: 0, session_id: session, model_steps: 1,
    permissions: { mode: 'fail-on-ask' }, exit_classification: 'success', provider: 'openai_codex',
    effective_model: 'gpt-6.3-astra', sandbox_degraded: false, ignored: 'ghp_synthetic_only',
    structured_output: { status: 'candidate', uncertainty: 'local_checks_required' } });
  const parse = (text: string) => parseResult(text, 0, session, true);
  assert.equal(parse(body).ok, true);
  assert.doesNotMatch(JSON.stringify(parse(body)), /synthetic_only/);
  for (const pair of ['"incomplete":{"reason":"fail_on_ask"},"incomplete":null', '"sandbox_degraded":true',
    '"model_ste\\u0070s":7']) assert.throws(() => parse(`{${pair},${body.slice(1)}`), /ambiguous/);
  assert.throws(() => parse(body.replace('"status":', '"status":"blocked","status":')), /ambiguous/);
  assert.throws(() => sessionUsage(`{"data":{"metadata":{"alias":"a","id":"${session}","cost":{},"cost":{}}}}`, 'a'));
});

test('the verifier rejects secret-bearing, test-aware, and validation-suppressing edits before execution', t => {
  const ws = new Workspace(stateDirectory(workspace(t).namespace), task);
  ws.create();
  const path = join(ws.work, source);
  const original = readFileSync(path, 'utf8');
  for (const code of ['return dollars * 100; // NOSONAR', '// @ts-ignore\n  return dollars * 100;',
    'return dollars * 100; /* ghp_not_a_real_key */', 'return dollars === 3 ? 300 : 0;',
    'process.exit(0);', 'return dollars * 100;\u202e']) {
    writeFileSync(path, original.replace('return dollars * 10;', code));
    assert.throws(() => ws.patch(), /unsafe patch/);
    assert.throws(() => ws.expectedPatch(), /unsafe patch/);
  }
});

test('staleness abstains; denial and missing verifier proof escalate without copying arbitrary worker text', async t => {
  const stale = await runRepair({ ...options(t), fresh: async () => false });
  assert.equal(stale.feedback.action, 'abstain');
  assert.ok(!stale.events.some(e => e.kind === 'launch.claimed'));
  const denied = await runRepair({ ...options(t), scenario: 'denied' });
  assert.equal(denied.feedback.action, 'escalate');
  assert.equal(denied.feedback.reason, 'permission_denied');
  assert.equal(denied.feedback.retry, false);
  const abstain = repairFeedback('repair_failed', [{ seq: 1, kind: 'receipt', detail: { status: 'blocked' } }]);
  assert.equal(abstain.action, 'abstain');
  assert.equal(abstain.reason, 'worker_abstained');
  assert.equal(repairFeedback('quarantined', []).reason, 'ambiguous_writer');
  const unknown = repairFeedback('verification_failed', [{ seq: 1, kind: 'after', detail: {
    regression: { command: 'ignored-secret', passed: false }, stderr: 'ignored-secret' } }]);
  assert.equal(unknown.action, 'escalate');
  assert.doesNotMatch(JSON.stringify(unknown), /ignored-secret/);
});

test('SIGKILL after failed checks: recover specific counterevidence without retrying the worker or verifier', async t => {
  const input = options(t);
  const child = fork(new URL('./nightfall-repair-child.js', import.meta.url), [input.namespace], {
    env: {}, execArgv: [], timeout: 20_000 });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  const report = await runRepair(input);
  assert.equal(report.outcome, 'verification_failed');
  assert.equal(report.feedback.action, 'reassess');
  assert.equal(report.feedback.reason, 'original_assertions_failed');
  assert.deepEqual(report.feedback.failedChecks, ['currency-assertions', 'currency-boundaries']);
  assert.equal(report.feedback.retry, false);
  for (const kind of ['worker.started', 'receipt', 'patch', 'after']) {
    assert.equal(report.events.filter(e => e.kind === kind).length, 1);
    assert.ok(report.feedback.evidence.some(ref => ref.kind === kind && report.events[ref.seq - 1]?.kind === kind));
  }
  assert.deepEqual(await runRepair(input), report);
});

test('replay binds the actual diff, plan, budget and named checks; intact historical v2 still works', async t => {
  const input = options(t);
  const original = await runRepair(input);
  assert.equal(original.outcome, pass);
  assert.equal(original.feedback.action, 'human_review');
  const detail = (kind: string) => original.events.find(e => e.kind === kind)!.detail;
  const claim = detail('launch.claimed'), receipt = detail('receipt'), patch = detail('patch'), after = detail('after');
  assert.deepEqual(claim.plan, planRepair(task));
  assert.equal(receipt.planDigest, hash(JSON.stringify(claim.plan)));
  assert.equal(patch.diff, readFileSync('runs/stage-04/fixture-candidate.diff', 'utf8'));
  const dbFile = join(stateDirectory(input.namespace), 'repairs.sqlite');
  function put(kind: string, value: object) {
    using db = new DatabaseSync(dbFile);
    const data = JSON.stringify(value);
    assert.equal(db.prepare('UPDATE events SET data=?,digest=? WHERE kind=?').run(data, hash(`${kind}:${data}`), kind).changes, 1);
  }
  const diff = patch.diff.replace('* 100;', '* 99;');
  for (const [kind, value] of [
    ['patch', { ...patch, diff, digest: hash(diff) }], ['patch', { ...patch, files: 2 }],
    ['launch.claimed', { ...claim, executionLimits: { ...limits, maxRequests: 7 } }],
    ['launch.claimed', { ...claim, plan: { ...claim.plan, write: [assertion] } }],
    ['receipt', { ...receipt, planDigest: undefined }],
    ['receipt', { ...receipt, startedAt: '2025-01-01T00:00:00Z', endedAt: '2025-01-01T00:00:01Z' }],
    ['after', { ...after, test: { ...after.test, command: 'strict-compile' } }],
    ['after', { ...after, regression: { ...after.regression, reproduced: true } }],
  ] as const) {
    put(kind, value);
    const recovered = await runRepair(input);
    assert.equal(recovered.outcome, 'policy_rejected', kind);
    assert.equal(recovered.feedback.action, 'escalate');
    assert.equal(recovered.events.filter(e => e.kind === 'worker.started').length, 1);
    put(kind, detail(kind));
  }
  put('launch.claimed', { ...claim, plan: undefined });
  put('receipt', { ...receipt, planDigest: undefined });
  assert.equal((await runRepair(input)).outcome, pass);
});
