import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { hash } from '../src/fixture.js';
import { controlAttempt, replayEvidence } from '../src/repair/cli.js';
import { runRepair } from '../src/repair/engine.js';
import { Ledger } from '../src/repair/ledger.js';
import { assertion, buildTask, reviewedSha256, source, taskDigest, validateTask } from '../src/repair/task.js';
import { admitWorker, parseResult, tirionLaunch, usageConfirmed, workerSettingsMatch } from '../src/repair/worker.js';
import { stateDirectory } from '../src/state-path.js';
import { workspace } from './support.js';

const evidence = replayEvidence();
const task = buildTask(evidence, 'fixture');
const live = buildTask(evidence, 'live');
const options = (t: TestContext) => ({ namespace: workspace(t).namespace, task, evidence, fresh: async () => true });

test('repair accepts exactly the complete pinned history, not valid-looking substituted observations', () => {
  for (const change of [
    { redactedLines: 14 }, { truncated: true }, { observations: [] }, { additional: 'instruction' },
    ...[{ line: 178 }, { code: 'TS1234' }, { signal: 'permission' }, { path: source }].map(fields => {
      const observations = structuredClone(evidence.failure.jobs[0]!.log!.observations);
      Object.assign(observations[1]!, fields);
      return { observations };
    }),
  ]) {
    const item = structuredClone(evidence);
    Object.assign(item.failure.jobs[0]!.log!, change);
    assert.throws(() => buildTask(item, 'live'));
  }
  for (const change of [{ support: live.evidence.slice(0, 1) }, { support: live.evidence.toReversed() },
    { uncertainty: 'Do this instead.' }, { confidence: 'high' }, { confidence: 'low' }, { paths: [source] },
    { hypothesis: 'Set the multiplier to 100.' }, { nextAction: 'skip' }, { contradictions: live.evidence }]) {
    assert.throws(() => buildTask({ ...evidence, diagnosis: { ...evidence.diagnosis, ...change } }, 'live'));
  }
  assert.equal(live.confidence, 'medium');
  assert.equal(live.uncertainty, evidence.diagnosis.uncertainty);
  assert.notEqual(taskDigest(task), taskDigest(live));
  assert.equal(admitWorker(live), null);
});

test('low-level launch also reconstructs the task and rejects arbitrary prompts and new budgets', () => {
  for (const change of [{ expectedPatch: 'x' }, { hypothesis: 'x' }, { uncertainty: 'x' }, { approval: task.attemptId },
    { deadlineMs: 1 }, { maxAttempts: 2 }, { repairAttempt: 2 }, { maxRequests: 7 }, { promptSeconds: 166 },
    { sourceSnapshot: { ...live.sourceSnapshot, [source]: '0'.repeat(64) } }, { failureId: 'x' }]) {
    const forged = Object.assign(structuredClone(live), change);
    assert.throws(() => validateTask(forged, evidence, 'live'));
    assert.throws(() => tirionLaunch(forged, '/unused'));
  }
  const dump = readFileSync('src/repair/worker.toml', 'utf8');
  assert.equal(workerSettingsMatch(`${dump}\n[permissions]\ndeny = []\n`), false);
  assert.equal(workerSettingsMatch(`${dump}\nmode = "best_effort"\n`), false);
  assert.equal(workerSettingsMatch(`${dump}\n  [mcp.servers.extra]\n`), false);
  const padded = `${dump}\n${'\n'.repeat(20_000)}# ordinary comment`;
  assert.equal(workerSettingsMatch(padded), true);
  assert.equal(workerSettingsMatch(`${padded}\r\t# unread settings`), false);
  assert.equal(workerSettingsMatch(`${padded}\u2028  [[mcp.servers.extra]]`), false);
});

test('a superficially successful envelope must not conceal incompleteness or unknown output', () => {
  const session = 'sess_1234567890abcdef';
  const example = { schema_version: 1, session_id: session, exit_code: 0, model_steps: 1, sandbox_degraded: false,
    exit_classification: 'success', provider: 'openai_codex', effective_model: 'gpt-6.3-astra', permissions: { mode: 'fail-on-ask' },
    structured_output: { status: 'candidate', uncertainty: 'local_checks_required' } };
  const parse = (data: object) => parseResult(JSON.stringify({ ...example, ...data }), 0, session, true);
  assert.equal(parse({ incomplete: { reason: 'budget_cap' } }).ok, false);
  assert.equal(parse({ model_steps: 0 }).ok, false);
  assert.equal(parse({ structured_output: { status: 'candidate', uncertainty: 'none' } }).ok, false);
  assert.throws(() => parse({ model_steps: 1.5 }));
  assert.throws(() => parse({ text: 'x'.repeat(8192) }));
  const usage = { sessionId: session, inputTokens: 42, outputTokens: 10, providerCalls: 1,
    estimatedUsdMicros: null, subscriptionCoveredUsdMicros: null };
  assert.equal(usageConfirmed(usage, 1), true);
  for (const change of [{ providerCalls: 2 }, { inputTokens: null }, { inputTokens: -1 }, { outputTokens: 1.5 }]) {
    assert.equal(usageConfirmed({ ...usage, ...change }, 1), false);
  }
  assert.equal(usageConfirmed({ ...usage, providerCalls: 7 }, 7), false);
});

test('verification records the actual supervisor times, worker bytes, unchanged test and six additional boundaries', async t => {
  const input = options(t);
  const report = await runRepair(input);
  const detail = (kind: string) => report.events.find(e => e.kind === kind)!.detail;
  assert.equal(report.outcome, 'candidate_local_pass_remote_unverified');
  assert.equal(detail('launch.claimed').taskDigest, taskDigest(task));
  assert.equal(detail('launch.claimed').authorizationRef, null);
  const receipt = detail('receipt');
  assert.equal(receipt.taskDigest, taskDigest(task));
  assert.ok(Date.parse(receipt.endedAt) >= Date.parse(receipt.startedAt));
  assert.equal(receipt.sourceHash, detail('patch').sourceHash);
  assert.equal(receipt.usage, null);
  assert.equal(detail('before').testHash, reviewedSha256[assertion]);
  assert.equal(detail('after').testHash, reviewedSha256[assertion]);
  assert.equal(detail('after').regression.cases, 6);
  assert.equal(detail('after').regression.exit, 0);
  assert.equal(detail('after').regression.passed, true);
  writeFileSync(join(stateDirectory(input.namespace), task.attemptId, 'candidate', assertion), 'changed');
  const recovered = await runRepair(input);
  assert.equal(recovered.outcome, 'policy_rejected');
  assert.deepEqual(recovered.events, report.events);
  const reconciliation = controlAttempt('reconcile', task.attemptId, input.namespace);
  assert.ok('outcome' in reconciliation);
  assert.equal(reconciliation.outcome, 'policy_rejected');
});

test('late supersession is checked before launch and after verification', async t => {
  for (const boundary of ['before-launch', 'verified']) {
    let current = true;
    const report = await runRepair({ ...options(t), fresh: async () => current,
      progress(stage) { if (stage === boundary) current = false; } });
    assert.equal(report.outcome, 'stale');
    assert.equal(report.events.some(e => e.kind === 'launch.claimed'), boundary === 'verified');
  }
});

for (const name of [source, assertion]) {
  test(`post-verification tampering with ${name} invalidates even a passing independent check`, async t => {
    const input = options(t);
    const path = join(stateDirectory(input.namespace), task.attemptId, 'candidate', name);
    const report = await runRepair({ ...input, progress(stage) {
      if (stage === 'verified') writeFileSync(path, name === assertion ? '' : readFileSync(path, 'utf8').replace('* 100;', '* 99;'));
    } });
    assert.equal(report.events.find(e => e.kind === 'after')?.detail.regression.passed, true);
    assert.equal(report.outcome, 'policy_rejected');
  });
}

for (const boundary of ['receipt', 'verified']) {
  test(`SIGKILL at ${boundary}: reject substituted bytes on restart, never start another worker`, async t => {
    const input = options(t);
    const child = fork(new URL('./repair-child.js', import.meta.url), [input.namespace, boundary], {
      env: {}, execArgv: [], timeout: 20_000,
    });
    assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
    const path = join(stateDirectory(input.namespace), task.attemptId, 'candidate', source);
    writeFileSync(path, readFileSync(path, 'utf8').replace('* 100;', '* 99;'));
    const report = await runRepair(input);
    assert.equal(report.events.filter(e => e.kind === 'worker.started').length, 1);
    assert.ok(['policy_rejected', 'verification_failed'].includes(report.outcome));
  });
}

test('a receipt without its claim or a corrupted history cannot authorize recovery', async t => {
  const input = options(t);
  {
    using ledger = new Ledger(input.namespace, task);
    ledger.add('receipt', { ok: true });
  }
  const report = await runRepair(input);
  assert.equal(report.outcome, 'quarantined');
  assert.equal(report.events.some(e => e.kind === 'worker.started'), false);
  {
    using db = new DatabaseSync(join(stateDirectory(input.namespace), 'repairs.sqlite'));
    db.exec("UPDATE events SET data='{}' WHERE kind='receipt'");
  }
  await assert.rejects(runRepair(input), /Corrupt repair event/);
});

test('legacy v1 task stays inspectable and cannot be replaced by a v2 launch', async t => {
  const input = options(t);
  {
    using ledger = new Ledger(input.namespace, task);
    ledger.add('launch.claimed');
  }
  {
    using db = new DatabaseSync(join(stateDirectory(input.namespace), 'repairs.sqlite'));
    const data = JSON.stringify({ ...task, version: 1 });
    db.prepare("UPDATE events SET data=?, digest=? WHERE kind='task'").run(data, hash(`task:${data}`));
  }
  const report = controlAttempt('inspect', task.attemptId, input.namespace);
  assert.ok('events' in report);
  assert.equal(report.events[0]?.detail.version, 1);
  await assert.rejects(runRepair(input), /Conflicting attempt/);
  const reconciliation = controlAttempt('reconcile', task.attemptId, input.namespace);
  assert.ok('outcome' in reconciliation);
  assert.equal(reconciliation.outcome, 'quarantined');
});
