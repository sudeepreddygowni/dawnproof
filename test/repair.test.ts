import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { createShellSubagentProfile, LocalSandbox, SubagentSupervisor } from '@future-agi/omega-core';
import { SeededActions } from '../src/seeded.js';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { controlAttempt, replayEvidence } from '../src/repair/cli.js';
import { buildTask, validateTask, assertion, blobs, source, workflow } from '../src/repair/task.js';
import { Workspace } from '../src/repair/workspace.js';
import { Ledger } from '../src/repair/ledger.js';
import { parseResult, sessionUsage, supervise, tirionLaunch, workerSettingsMatch } from '../src/repair/worker.js';
import { runRepair } from '../src/repair/engine.js';
import { stateDirectory } from '../src/state-path.js';
import { workspace } from './support.js';

const evidence = replayEvidence();
const task = buildTask(evidence, 'fixture');
const pass = 'candidate_local_pass_remote_unverified';

test('exclusive SQLite claim bars concurrent repairs and completed attempts do not relaunch', async t => {
  const input = options(t);
  const first = runRepair(input);
  await assert.rejects(runRepair(input), /locked/);
  const report = await first;
  assert.equal(report.outcome, pass);
  assert.deepEqual(await runRepair(input), report);
  const check = (kind: string) => report.events.find(event => event.kind === kind)?.detail;
  assert.equal(check('before').test.exit, 1);
  assert.equal(check('before').testBlob, check('after').testBlob);
  assert.equal(check('after').test.exit, 0);
  assert.equal(check('after').compile.exit, 0);
  assert.match(check('patch').digest, /^[a-f0-9]{64}$/);
  assert.equal(check('patch').sourceHash, check('after').sourceHash);
  assert.notEqual(check('before').sourceHash, check('after').sourceHash);
});

for (const boundary of ['created', 'before-launch', 'claimed', 'running', 'modified', 'receipt', 'collected', 'verification']) {
  test(`SIGKILL ${boundary}: reconcile without a duplicate worker`, async t => {
    const input = options(t);
    const child = fork(new URL('./repair-child.js', import.meta.url), [input.namespace, boundary], {
      env: {}, execArgv: [], timeout: 20_000,
    });
    assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
    const ambiguous = ['created', 'claimed', 'running', 'modified'].includes(boundary);
    {
      using ledger = new Ledger(input.namespace, input.task);
      assert.equal(Boolean(ledger.last('receipt')), ['receipt', 'collected', 'verification'].includes(boundary));
      if (boundary === 'modified') assert.ok(new Workspace(ledger.root, task).patch().digest);
    }
    const recovered = await runRepair(input);
    assert.equal(recovered.outcome, ambiguous ? 'quarantined' : pass);
    const starts = recovered.events.filter(event => event.kind === 'worker.started').length;
    assert.equal(starts, ['created', 'claimed'].includes(boundary) ? 0 : 1);
    assert.deepEqual(await runRepair(input), recovered);
    console.log(JSON.stringify({ seeded: true, simulated: true, signal: child.signalCode, boundary, starts,
      outcome: recovered.outcome, checkpoint: recovered.events.find(e => e.kind === 'resume')?.detail.checkpoint }));
  });
}
const options = (t: TestContext) => ({ task, evidence, namespace: workspace(t).namespace, fresh: async () => true });
function isolated(t: TestContext) {
  const ws = new Workspace(stateDirectory(workspace(t).namespace), task);
  ws.create();
  return ws;
}

test('strict contract rejects altered identity, approval, paths, evidence, budgets and commands', () => {
  for (const changes of [{ repository: 'attacker/fork' }, { version: 9 }, { sha: 'a'.repeat(40) },
    { evidence: ['job:7'] }, { publication: 'draft' }, { allowed: ['../src/x'] }, { allowed: [assertion] },
    { maxRequests: 13 }, { maxLines: 201 }, { timeoutMs: 300001 }, { reproduce: 'arbitrary' }, { extra: true }]) {
    assert.throws(() => validateTask({ ...task, ...changes }, evidence, 'fixture'));
  }
  assert.throws(() => buildTask({ ...evidence, failure: { ...evidence.failure, repoId: 7 } }, 'fixture'));
  assert.throws(() => buildTask({ ...evidence, diagnosis: { ...evidence.diagnosis, support: ['fake'] } }, 'live'));
});

test('seed bytes must match both the reviewed content for their path and the Git blob ID', t => {
  const base = stateDirectory(workspace(t).namespace);
  t.mock.property(blobs, source, blobs[assertion]);
  assert.throws(() => new Workspace(base, task), /Untrusted fixture blob/);

  // Even bytes matching the substituted Git ID must fail the independent source pin.
  const seed = join(base, 'test/data/seed');
  mkdirSync(seed, { recursive: true });
  copyFileSync('test/data/seed/currency.test.mjs.txt', join(seed, 'currency.ts.txt'));
  const cwd = process.cwd();
  try {
    process.chdir(base);
    assert.throws(() => new Workspace(base, task), /Untrusted fixture content/);
  } finally { process.chdir(cwd); }
});

test('workspace inspection rejects a renamed directory even with the expected entry count', t => {
  const ws = isolated(t);
  ws.inspect();
  renameSync(join(ws.work, 'test'), join(ws.work, 'test2'));
  assert.throws(() => ws.inspect(), /Unexpected entry/);
});

test('reject unexpected checkout, symlinks, traversal, protected files, deletions, modes and nonnumeric code', t => {
  const ws = isolated(t);
  assert.throws(() => ws.create());
  assert.throws(() => ws.patch());
  assert.throws(() => new Workspace(ws.root, { ...task, attemptId: '../bad' }));
  for (const change of [
    (root: string) => writeFileSync(join(root, workflow), 'changed'),
    (root: string) => writeFileSync(join(root, assertion), 'changed'),
    (root: string) => unlinkSync(join(root, assertion)),
    (root: string) => renameSync(join(root, assertion), join(root, 'test/Currency.test.mjs')),
    (root: string) => chmodSync(join(root, source), 0o700),
    (root: string) => writeFileSync(join(root, '.env'), 'new'),
    (root: string) => writeFileSync(join(root, source), 'binary\0'),
    (root: string) => writeFileSync(join(root, source), 'x\n'.repeat(4000)),
    (root: string) => writeFileSync(join(root, source), 'process.exit(0)'),
    (root: string) => writeFileSync(join(root, source), 'secret=synthetic'),
    (root: string) => { unlinkSync(join(root, source)); symlinkSync('../test/currency.test.mjs', join(root, source)); },
  ]) {
    const item = isolated(t);
    change(item.work);
    assert.throws(() => item.patch());
  }
});

test('first light constrains live requests and tools and supplies evidence without the answer', t => {
  const live = buildTask(evidence, 'live');
  const { args, stdin, session, env } = tirionLaunch(live, isolated(t).work);
  const value = (key: string) => args[args.indexOf(key) + 1];
  assert.equal(value('--max-model-requests'), '6');
  assert.equal(value('--output-schema-retries'), '0');
  assert.equal(value('--timeout'), '165');
  assert.deepEqual(args.flatMap((key, i) => key === '--allow-tool' ? [args[i + 1]] : []),
    ['read_slice', 'apply_patch']);
  const denied = args.flatMap((key, i) => key === '--deny-tool' ? [args[i + 1]] : []);
  for (const tool of ['shell', 'browser_*', 'computer_*', 'mcp*', 'web*', 'delegate*']) assert.ok(denied.includes(tool));
  assert.equal(value('--access'), 'workspace');
  assert.equal(value('--shell-sandbox'), 'required');
  assert.equal(value('--prompt-permission-mode'), 'fail-on-ask');
  assert.ok(args.includes('--no-subagents') && args.includes('--no-memory-auto-save'));
  assert.equal(session, live.attemptId.slice(0, 32));
  assert.match(stdin, /read_slice.*src\/currency.ts.*test\/currency.test.mjs/);
  assert.doesNotMatch(stdin, /\bnode\b|\bnpm\b|\brerun\b|\breproduce with\b/i);
  const settings = readFileSync(env.TIRION_SETTINGS_PATH, 'utf8');
  assert.equal(workerSettingsMatch(settings), true);
  assert.equal(workerSettingsMatch(`# unread user\n${settings}`), false);
  assert.equal(workerSettingsMatch(`${settings}\n[mcp.servers.unexpected]\n`), false);
  assert.equal(workerSettingsMatch(settings.replace('required', 'best_effort')), false);
  assert.equal(workerSettingsMatch(settings.replace('Bash(*)', 'Bash(git *)')), false);
  for (const key of ['request_max_retries', 'stream_reconnect_max_retries_without_progress',
    'stream_connect_failure_retry_window_ms', 'capacity_retry_window_ms']) {
    assert.equal(workerSettingsMatch(settings.replace(`${key} = 0`, `${key} = 1`)), false);
  }
  assert.match(stdin, /expected 300 cents but received 30/);
  assert.doesNotMatch(stdin, /\b100\b|multiplier|fixture-candidate|stand-in|diff --git/);
  const result = { schema_version: 1, exit_code: 0, session_id: session, model_steps: 6, permissions: { mode: 'fail-on-ask' },
    exit_classification: 'success', provider: 'openai_codex', effective_model: 'gpt-6.3-astra', sandbox_degraded: false,
    structured_output: { status: 'candidate', uncertainty: 'local_checks_required' } };
  const parse = (changes: object) => parseResult(JSON.stringify({ ...result, ...changes }), 0, session, true);
  assert.equal(parse({}).ok, true);
  assert.equal(parse({ permissions: null }).ok, false);
  assert.equal(parse({ permissions: { mode: 'auto' } }).ok, false);
  assert.equal(parse({ sandbox_degraded: true }).ok, false);
  assert.equal(parse({ structured_output: { ...result.structured_output, unexpected: true } }).ok, false);
  assert.throws(() => parse({ model_steps: 7 }));
  assert.equal(parse({ effective_model: null, configured_model: result.effective_model }).ok, false);
  assert.equal(parse({ provider: 'other' }).provider, null);
});

test('fail closed on unprovisioned live boundary, degraded sandbox and wrong session', async t => {
  const live = buildTask(evidence, 'live');
  const work = isolated(t).work;
  const spec = tirionLaunch(live, work);
  assert.deepEqual(spec.args.slice(-2), ['--prompt', '-']);
  assert.ok(spec.args.includes('required') && spec.args.includes('fail-on-ask') && !spec.args.includes('--allow-network'));
  await assert.rejects(supervise(live, work, { signal: new AbortController().signal, started: assert.fail }), /isolated/);
  const result = { schema_version: 1, exit_code: 0, session_id: spec.session, model_steps: 2,
    exit_classification: 'success', provider: 'openai_codex', effective_model: 'gpt-6.3-astra', sandbox_degraded: true,
    structured_output: { status: 'candidate', uncertainty: 'local_checks_required' } };
  assert.equal(parseResult(JSON.stringify(result), 0, spec.session, true).ok, false);
  assert.throws(() => parseResult(JSON.stringify(result), 0, 'different', true));
});

for (const scenario of ['invalid', 'denied', 'nonzero', 'missing', 'timeout', 'cancel'] as const) {
  test(`supervised worker: ${scenario} never yields a candidate`, async t => {
    const controller = new AbortController();
    const receipt = await supervise(task, isolated(t).work, {
      scenario: scenario === 'timeout' || scenario === 'cancel' ? 'hang' : scenario,
      timeoutMs: scenario === 'timeout' ? 500 : 5000, signal: controller.signal, started() {},
      progress() { if (scenario === 'cancel') controller.abort(); },
    });
    assert.equal(receipt.ok, false);
    if (scenario === 'denied') assert.equal(receipt.permissionDenied, true);
    if (scenario === 'cancel') assert.equal(receipt.classification, 'cancelled');
    if (scenario === 'timeout') assert.equal(receipt.classification, 'timeout');
    if (scenario === 'nonzero') assert.equal(receipt.exit, 7);
  });
}

test('Omega delivers exactly the headless directive and EOF, not the display task', async t => {
  const work = isolated(t).work;
  const { stdin } = tirionLaunch(buildTask(evidence, 'live'), work);
  const command = '/bin/cat';
  const sandbox = new LocalSandbox({ mode: 'local', root: work, inheritEnv: false,
    commandAllowlist: [command], env: { PATH: '/bin' } });
  const supervisor = new SubagentSupervisor({ maxConcurrent: 1 });
  try {
    const profile = createShellSubagentProfile({ id: 'stdin-receiver', command, args: [], timeoutMs: 5000 });
    const session = await supervisor.start({ task: 'display label', stdin, profile, sandbox, traceValueFree: true });
    const { result } = await supervisor.wait(session.id);
    assert.equal(result?.exitCode, 0);
    assert.equal(result.stdout, stdin);
  } finally { supervisor.dispose(); await sandbox.dispose(); }
});

test('session usage is scoped and discards untrusted fields and nonnumeric totals', () => {
  const sessionId = 'sess_1234567890abcdef';
  const input = JSON.stringify({ data: { metadata: { alias: 'one', id: sessionId, private: 'unrelated',
    cost: { input_tokens: 123, output_tokens: 'invalid', estimated_usd_micros: 2, subscription_covered_usd_micros: 1 },
    provider_call_pricing: { total_calls: 3 } } } });
  assert.throws(() => sessionUsage(input.replace(sessionId, 'one'), 'one'));
  assert.deepEqual(sessionUsage(input, 'one'), { sessionId, inputTokens: 123, outputTokens: null, providerCalls: 3,
    estimatedUsdMicros: 2, subscriptionCoveredUsdMicros: 1 });
  assert.throws(() => sessionUsage(input, 'two'));
});

test('a correct temporary substitution cannot certify a recorded incorrect multiplier', t => {
  const ws = isolated(t);
  const path = join(ws.work, source);
  const original = readFileSync(path, 'utf8');
  writeFileSync(path, original.replace('* 10;', '* 99;'));
  const collected = ws.patch();
  writeFileSync(path, original.replace('* 10;', '* 100;'));
  assert.throws(() => ws.check(collected.sourceHash), /changed/);
});

test('repair rejects same-SHA supersession, missing head and truncated listings', async () => {
  const github = new SeededActions();
  const run = evidence.failure;
  github.current = async () => true;
  for (const runs of [[], [run, { ...run, number: 2, runId: run.runId + 1, failed: false }], [{ ...run, attempt: 2 }]]) {
    github.list = async () => ({ runs, scanned: runs.length, truncated: false });
    assert.equal(await github.eligible(run), false);
  }
  for (const truncated of [true, false]) {
    github.list = async () => ({ runs: [run], scanned: 1, truncated });
    assert.equal(await github.eligible(run), !truncated);
  }
});

test('cancel works while locked, rejects another ID, and stops only this attempt', async t => {
  const input = options(t);
  const result = await runRepair({ ...input, scenario: 'hang', progress(stage) {
    if (stage.trim() !== 'running') return;
    assert.throws(() => controlAttempt('cancel', 'a'.repeat(64), input.namespace));
    assert.deepEqual(controlAttempt('cancel', task.attemptId, input.namespace), { attempt: task.attemptId, requested: true });
  } });
  assert.ok(result.events.some(e => e.kind === 'cancelled'));
  assert.equal(result.events.find(e => e.kind === 'receipt')?.detail.classification, 'cancelled');
});

test('CLI recovery and engine agree about failed and ambiguous launches without reopening WatchStore', async t => {
  for (const failed of [true, false]) {
    const input = options(t);
    // A distinct validated live diagnosis must not need to equal the replay.
    input.evidence = { ...evidence, diagnosis: { ...evidence.diagnosis, confidence: 'high' } };
    input.task = buildTask(input.evidence, 'fixture');
    assert.notEqual(input.task.diagnosisId, task.diagnosisId);
    {
      using ledger = new Ledger(input.namespace, input.task);
      ledger.add('launch.claimed');
      if (failed) ledger.add('receipt', { ok: false });
    }
    const report = controlAttempt('reconcile', task.attemptId, input.namespace);
    assert.ok('outcome' in report);
    assert.equal(report.outcome, failed ? 'repair_failed' : 'quarantined');
    assert.deepEqual(await runRepair(input), report);
  }
});

test('stale incidents stop before repair, wrong patches fail unchanged tests', async t => {
  const stale = await runRepair({ ...options(t), fresh: async () => false });
  assert.equal(stale.outcome, 'stale');
  assert.ok(!stale.events.some(event => event.kind === 'launch.claimed'));
  const wrong = await runRepair({ ...options(t), scenario: 'wrong' });
  assert.equal(wrong.outcome, 'verification_failed');
  assert.equal(wrong.events.find(event => event.kind === 'after')?.detail.test.exit, 1);
});
