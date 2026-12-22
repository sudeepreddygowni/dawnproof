import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { hash } from '../src/fixture.js';
import { NightStore } from '../src/night-state.js';
import { pollWorkflow } from '../src/night-workflow.js';
import { replayEvidence } from '../src/repair/cli.js';
import { buildTask } from '../src/repair/task.js';
import { createBoundedDisposer, parseResult, sessionUsage, tirionLaunch } from '../src/repair/worker.js';
import { stateDirectory } from '../src/state-path.js';
import { observations, start, transport, window } from './night-fixtures.js';
import { workspace } from './support.js';

function timeoutFlag(args: string[]) {
  const index = args.indexOf('--timeout');
  assert.ok(index >= 0 && index + 1 < args.length);
  return Number(args[index + 1]);
}

test('pollWorkflow keeps one stable Omega journal runId across resume and replays committed tool steps', async t => {
  const { namespace } = workspace(t);
  using store = new NightStore(namespace);
  const run = store.start({ ...window, id: 'omega-journal-stable' }, start);
  const poll: (typeof run.polls)[number] = { epoch: 'ep-1', started: start, completed: null };
  run.polls.push(poll);
  store.save(run, start, 'poll.scheduled', poll.epoch);

  const base = observations();
  let ciCalls = 0;
  let headCheckpoint: typeof poll.checkpoint;
  let hostedCompleted = false;
  const sources = {
    ...base,
    async ci(sha: string, send: typeof fetch) {
      ciCalls++;
      return base.ci(sha, send);
    },
  };

  // Run through `hosted` completion so Omega writes its `succeeded` record into tools.sqlite,
  // then fail before `discover` finishes. Capture the checkpoint right after `head`.
  await assert.rejects(pollWorkflow(store, run, poll, {
    now: () => start,
    sources,
    progress(stage) {
      if (stage === 'head.saved') return;
      if (stage === 'hosted.saved') {
        hostedCompleted = true;
        headCheckpoint = structuredClone(poll.checkpoint);
      }
      if (stage === 'quality') throw new Error('crash-after-hosted');
    },
  }, transport, new AbortController().signal, () => {}), /Night workflow stopped/);

  assert.equal(hostedCompleted, true);
  assert.equal(ciCalls, 1);
  assert.deepEqual(headCheckpoint?.nextNodeIds, ['hosted']);

  // Simulate crash between hosted tool commit in tools.sqlite and poll.checkpoint/poll.ci save,
  // plus extra events (like a heartbeat) changing run.events.length before resume.
  poll.checkpoint = headCheckpoint;
  delete poll.ci;
  store.save(run, start + 1000, 'heartbeat', 'inst-1');

  await pollWorkflow(store, run, poll, { now: () => start + 2000, sources },
    transport, new AbortController().signal, () => {});

  // Omega must replay the committed `hosted` step from tools.sqlite rather than re-running ci().
  assert.equal(ciCalls, 1);
  const expectedRunId = hash(`${run.config.id}:${poll.epoch}`);
  using db = new DatabaseSync(join(stateDirectory(namespace), 'tools.sqlite'), { readOnly: true });
  const ids = db.prepare('SELECT DISTINCT task_id FROM omega_durable_task_journal').all()
    .map(row => String(row.task_id));
  assert.deepEqual(ids, [expectedRunId]);
});

test('tirionLaunch clamps --timeout to remaining execution deadline with grace margin', () => {
  const live = buildTask(replayEvidence(), 'live');
  assert.equal(timeoutFlag(tirionLaunch(live, '/unused').args), 165);
  assert.equal(timeoutFlag(tirionLaunch(live, '/unused', 180_000).args), 165);
  assert.equal(timeoutFlag(tirionLaunch(live, '/unused', 170_000).args), 155);
  assert.equal(timeoutFlag(tirionLaunch(live, '/unused', 40_000).args), 30);
  assert.equal(timeoutFlag(tirionLaunch(live, '/unused', 2_000).args), 1);
  assert.equal(timeoutFlag(tirionLaunch(live, '/unused', 500_000).args), 165);
  for (const invalid of [999, 0, -1000, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => tirionLaunch(live, '/unused', invalid), /Invalid worker deadline/);
  }
});

test('envelope parsing handles braces and quotes inside strings while rejecting duplicates', () => {
  const session = 'sess_1234567890abcdef';
  const valid = JSON.stringify({
    schema_version: 1, exit_code: 0, session_id: session, model_steps: 1,
    permissions: { mode: 'fail-on-ask' }, exit_classification: 'success',
    provider: 'openai_codex', effective_model: 'gpt-6.3-astra', sandbox_degraded: false,
    note: 'literal { and } and \\" { "a": 1 }',
    structured_output: { status: 'candidate', uncertainty: 'local_checks_required' },
  });
  assert.equal(parseResult(valid, 0, session, true).ok, true);
  assert.throws(() => parseResult(valid.replace('"model_steps":1', '"model_steps":1,"model_ste\\u0070s":2'), 0, session, true), /ambiguous/);
  assert.throws(() => parseResult(`{"msg":"{","a":1,"a":2,${valid.slice(1)}`, 0, session, true), /ambiguous/);
  assert.throws(() => sessionUsage(`{"data":{"metadata":{"alias":"x}","id":"${session}","cost":{"input_tokens":1,"input_tokens":2}}}}`, 'x}'));
  assert.equal(sessionUsage(JSON.stringify({ data: { metadata: { alias: 'a{b}c', id: session, cost: { input_tokens: 5 },
    items: [{ k: 1 }, { k: 2 }] } } }), 'a{b}c').inputTokens, 5);
});

test('createBoundedDisposer bounds hanging disposal without claiming termination or double-waiting', async () => {
  let calls = 0;
  const ok = createBoundedDisposer(async () => { calls++; }, 100);
  await ok();
  await ok();
  assert.equal(calls, 1);

  const err = new Error('dispose-failed');
  const failing = createBoundedDisposer(async () => { throw err; }, 100);
  await assert.rejects(failing(), error => error === err);
  await assert.rejects(failing(), error => error === err);

  let rejectLate!: (reason?: unknown) => void;
  let hangCalls = 0;
  const hanging = createBoundedDisposer(() => {
    hangCalls++;
    return new Promise<void>((_, reject) => { rejectLate = reject; });
  }, 40);
  await assert.rejects(hanging(), /termination unconfirmed/);
  const startSecond = performance.now();
  await assert.rejects(hanging(), /termination unconfirmed/);
  assert.ok(performance.now() - startSecond < 30);
  assert.equal(hangCalls, 1);

  // Late rejection after timeout must be absorbed cleanly without unhandledRejection.
  rejectLate(new Error('late-failure'));
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.throws(() => createBoundedDisposer(async () => {}, 0), /Invalid disposal timeout/);
});
