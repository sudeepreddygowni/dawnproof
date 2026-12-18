import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { markdown } from '../src/markdown.js';
import { renderSaved, runAndReport } from '../src/night.js';
import type { Sources } from '../src/night-workflow.js';
import { observations, sha, start, transport, window } from './night-fixtures.js';
import { workspace } from './support.js';

function sequence(namespace: string) {
  const base = observations();
  const sources: Sources = { ...base,
    async ci(head, send) { return { ...await base.ci(head, send), workflowId: 457728724 }; },
    async sonar(head, send) {
      const scan = await base.sonar(head, send);
      return { ...scan, issues: [...scan.issues, { key: 'two', rule: 'typescript:S5850', severity: 'MAJOR',
        path: 'src/github.ts', type: 'BUG' }] };
    } };
  let now = start;
  return { sources, run: (id: string, changes: Partial<Sources> = {}) => {
    now += 60_000;
    return runAndReport({ ...window, id }, { namespace, drive: 'once', now: () => now,
      transport, sources: { ...sources, ...changes } });
  } };
}

test('consecutive green CI / failed gate runs: duplicate work suppressed, two prior human decisions remain', async t => {
  const { namespace } = workspace(t);
  const { sources, run } = sequence(namespace);
  const green: Sources['ci'] = async (head, send) => ({ ...await sources.ci(head, send), status: 'passed' });
  const first = await run('original', { ci: green });
  const again = await run('another', { ci: green });
  assert.equal(first.activity.discovered, 2);
  assert.equal(again.activity.discovered, 0);
  assert.equal(again.activity.carriedUnresolved, 2);
  assert.equal(again.activity.duplicates, 2);
  assert.equal(again.activity.repeatedObservations, 2);
  assert.equal(again.activity.decisions, 2);
  assert.deepEqual(again.queue, first.queue);
  assert.equal(again.queue[0]?.priority, 1);
  assert.equal(again.config.used.incidents, 0);
  assert.equal(again.activity.resolved, 0);
  assert.equal(again.observations[0]?.sonar?.openIssues, 2);
  assert.match(markdown(again), /carried forward/);
  const updated = await run('next-head', { ci: green, head: async () => 'c'.repeat(40) });
  assert.equal(updated.activity.discovered, 0);
  assert.equal(updated.activity.repeatedObservations, 2);
  assert.deepEqual(updated.queue, again.queue);
  assert.equal(updated.incidents[0]?.originalRevision, sha);
  assert.equal(updated.incidents[0]?.lastSeenRevision, 'c'.repeat(40));
  assert.deepEqual(renderSaved('another', namespace), again);
});

test('an outage is not disappearance; even a complete empty scan is not a resolution receipt', async t => {
  const { sources, run } = sequence(workspace(t).namespace);
  await run('initial');
  const outage = await run('outage', { head: async () => null });
  assert.equal(outage.activity.noLongerObserved, 0);
  assert.equal(outage.queue.length, 3);
  const absent = await run('absent', { sonar: async (head, send) => ({ ...await sources.sonar(head, send),
    status: 'passed', gate: 'OK', reason: 'gate_ok', issues: [] }) });
  assert.equal(absent.activity.noLongerObserved, 2);
  assert.equal(absent.activity.resolved, 0);
  assert.equal(absent.queue.length, 3);
  assert.match(markdown(absent), /no repair inferred/);
  const back = await run('again');
  assert.equal(back.activity.noLongerObserved, 0);
  assert.equal(back.activity.discovered, 0);
  assert.equal(back.queue.length, 3);
});

test('SIGKILL after reconciling an older run cannot hide decisions or undo resolutions recorded by an intervening ID', async t => {
  const { namespace } = workspace(t);
  const { sources, run } = sequence(namespace);
  const older = { ...window, id: 'older' };
  const initial = await runAndReport(older, { namespace, now: () => start, transport, sources });
  assert.equal(initial.queue.length, 3);
  const newer = await run('newer', {
    ci: async (head, send) => ({ ...await sources.ci(head, send), seeded: false,
      status: 'passed', workflowPath: '.github/workflows/ci.yml', headSha: head, attempt: 2 }),
    sonar: async (head, send) => {
      const result = await sources.sonar(head, send);
      return { ...result, collectedAt: new Date(start + 60_000).toISOString(),
        issues: [...result.issues, { ...result.issues[0]!, key: 'newer' }] };
    },
  });
  assert.equal(newer.activity.resolved, 1);
  assert.equal(newer.activity.discovered, 1);
  const child = fork(new URL('./night-child.js', import.meta.url), [namespace, 'reconciled', 'reconcile'],
    { env: {}, execArgv: [], timeout: 20_000 });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  const snapshot = renderSaved('older', namespace);
  assert.deepEqual(snapshot.queue, newer.queue);
  assert.equal(snapshot.timeline.at(-1)?.kind, 'run.reconciled');
  const resumed = await runAndReport(older, { namespace, now: () => start + window.intervalMs,
    drive: 'once', sources, transport: async () => assert.fail() });
  assert.deepEqual(resumed.queue, newer.queue);
  assert.equal(resumed.activity.resolved, 1);
  assert.equal(resumed.activity.carriedUnresolved, 1);
  const outage = await run('after-resume', { head: async () => null });
  assert.deepEqual(outage.queue, newer.queue);
  assert.deepEqual(renderSaved('newer', namespace), newer);
});

test('only a confirmed newer successful attempt resolves the corresponding CI decision', async t => {
  const { sources, run } = sequence(workspace(t).namespace);
  await run('initial');
  const rerun: Sources['ci'] = async (head, send) => ({ ...await sources.ci(head, send), seeded: false,
    status: 'passed', workflowPath: '.github/workflows/ci.yml', headSha: head, attempt: 2 });
  const wrong = await run('unrelated', { ci: async (head, send) => ({ ...await rerun(head, send), runId: 87 }) });
  assert.equal(wrong.activity.resolved, 0);
  const confirmed = await run('confirmed', { ci: rerun });
  assert.equal(confirmed.activity.resolved, 1);
  assert.equal(confirmed.queue.length, 2);
  assert.match(markdown(confirmed), /Resolution receipt: `workflow:457728724:run:91:attempt:2`/);
  const later = await run('later', { ci: rerun });
  assert.equal(later.incidents.length, 2);
  assert.equal(later.activity.resolved, 0);
});
