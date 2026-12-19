import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { monitorNamespace, runConnected, type Target } from '../src/connected.js';
import { NightStore, sixHours, type Window } from '../src/night-state.js';
import { stateDirectory } from '../src/state-path.js';

const target: Target = { repository: 'acme/widgets', repositoryId: 42, branch: 'main', workflowId: 123,
  project: 'acme_widgets', organization: 'acme' };
const options = { synthetic: true, signal: new AbortController().signal };
function setup(t: TestContext) {
  const workspace = `test-${randomUUID()}`;
  const namespace = monitorNamespace(workspace, target, true);
  const start = Date.now() - 1000;
  const config: Window = { ...sixHours, mode: 'monitor', zone: 'UTC', start: new Date(start).toISOString(),
    end: new Date(start + sixHours.maxRuntimeMs).toISOString() };
  t.after(() => rmSync(stateDirectory(namespace), { recursive: true, force: true }));
  return { workspace, namespace, config };
}

test('synthetic monitoring uses native reservations, Omega checkpoints, unchanged terminal reports and persistent decisions', async t => {
  const { workspace, config, namespace } = setup(t);
  const stages: string[] = [];
  const result = await runConnected(workspace, target, config, { ...options, progress: stage => stages.push(stage) });
  assert.equal(result.run.id, config.id);
  assert.equal(result.run.mode, 'monitor');
  assert.equal(result.run.provenance, 'synthetic_monitoring');
  assert.equal(result.run.stoppedBy, 'once');
  assert.equal(result.run.status, 'review_required');
  assert.equal(result.repository, target.repository);
  assert.equal(result.activity.completed, 1);
  assert.equal(result.activity.apiReservations, 15);
  assert.equal(result.timeline.filter(e => e.kind === 'api.reserved').length, result.activity.apiReservations);
  assert.equal(result.omega.workflows.length, 1);
  assert.ok(result.omega.checkpoints >= 6);
  assert.ok(stages.includes('discover.saved') && stages.includes('poll.completed'));
  assert.deepEqual(result.config.used, { incidents: 1, diagnoses: 0, modelRequests: 0, repairs: 0, apiRequests: 15 });
  assert.equal(result.tirion.enabled, false);
  const poll = result.observations[0]!;
  assert.equal(poll.verification.state, 'not_started');
  assert.equal(poll.ci?.status, 'failed');
  assert.equal(poll.ci?.workflow, 123);
  assert.equal(poll.ci?.sha, poll.head);
  assert.equal(poll.sonar?.revision, poll.head);
  assert.equal(poll.sonar?.project, target.project);
  assert.equal(poll.sonar?.branch, target.branch);
  assert.equal(poll.sonar?.status, 'passed');
  assert.equal(result.incidents[0]?.source, 'github');
  assert.equal(result.incidents[0]?.decision, 'human_review');
  assert.equal(result.incidents[0]?.diagnosis, null);
  assert.doesNotMatch(JSON.stringify(result), /sudeepreddygowni|\.omega/);
  assert.deepEqual(await runConnected(workspace, { ...target }, config, options), result);
  const next = await runConnected(workspace, target, { ...config, id: 'later' }, options);
  assert.equal(next.activity.discovered, 0);
  assert.equal(next.activity.duplicates, 1);
  assert.equal(next.activity.carriedUnresolved, 1);
  assert.deepEqual(next.queue, result.queue);
  const other = setup(t);
  assert.equal((await runConnected(other.workspace, target, config, options)).activity.discovered, 1);
  assert.notEqual(monitorNamespace(workspace, target, false), namespace);
  for (const patch of [{ branch: 'release' }, { repository: 'acme/tools' }, { repositoryId: 43 }, { project: 'another' },
    { organization: 'other' }, { workflowId: 234 }]) {
    assert.notEqual(monitorNamespace(workspace, { ...target, ...patch }, true), namespace);
    await assert.rejects(runConnected(workspace, { ...target, ...patch }, config, options));
  }
});

test('unmapped public monitoring keeps GitHub checks and incidents without reserving any Sonar request', async t => {
  const { workspace, config } = setup(t);
  const unmapped = { ...target, project: '', organization: '' };
  const namespace = monitorNamespace(workspace, unmapped, false);
  t.after(() => rmSync(stateDirectory(namespace), { recursive: true, force: true }));
  assert.notEqual(namespace, monitorNamespace(workspace, target, false));
  await assert.rejects(runConnected(workspace, unmapped, config, options)); // Synthetic scope stays pinned.

  const sha = 'b'.repeat(40);
  const repo = { id: target.repositoryId, full_name: target.repository, private: false };
  const head = { name: target.branch, commit: { sha } };
  const run = { id: 91, run_attempt: 1, run_number: 3, head_sha: sha, head_branch: target.branch,
    workflow_id: target.workflowId, event: 'push', repository: repo, head_repository: repo,
    status: 'completed', conclusion: 'failure' };
  const listing = { total_count: 1, workflow_runs: [run] };
  const jobs = { total_count: 1, jobs: [{ id: 92, run_id: run.id, run_attempt: 1, head_sha: sha, head_branch: target.branch,
    status: 'completed', conclusion: 'failure', steps: [{ number: 1, status: 'completed', conclusion: 'failure' }] }] };
  const replies = [repo, head, listing, jobs, run, listing, head, repo, head];
  const urls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    urls.push(new URL(input));
    return Response.json(replies.shift());
  });
  const controller = new AbortController();
  const result = await runConnected(workspace, unmapped, config, { synthetic: false, signal: controller.signal,
    progress(stage) { if (stage === 'poll.completed') controller.abort(); } });
  assert.equal(result.activity.apiReservations, 9);
  assert.equal(urls.length, 9);
  assert.ok(urls.every(url => url.origin === 'https://api.github.com'));
  const poll = result.observations[0]!;
  assert.equal(poll.ci?.status, 'failed');
  assert.deepEqual(result.incidents.map(item => item.source), ['github']);
  assert.equal(poll.sonar?.project, '');
  assert.equal(poll.sonar?.branch, target.branch);
  assert.equal(poll.sonar?.status, 'unavailable');
  assert.equal(poll.sonar?.reason, 'not_configured');
  assert.equal(poll.sonar?.gate, null);
  assert.equal(poll.sonar?.analysis, null);
  assert.equal(poll.sonar?.revision, null);
  assert.equal(poll.sonar?.openIssues, null);
  assert.equal(result.activity.verified, 0);
});

test('connected monitor rejects malformed identities, nonmonitor capabilities, invalid time bounds and inflated limits', async t => {
  const { workspace, config } = setup(t);
  for (const patch of [{ branch: 'a/../b' }, { repository: 'acme/..' }, { repositoryId: -1 }, { workflowId: 0 },
    { project: '' }, { organization: '' }, { project: '123' }, { project: ' ', organization: ' ' },
    { project: 'foo&issue=1' }, { organization: 'acme#foo' }, { token: 'unexpected' }, { branch: 'private-token' }]) {
    assert.throws(() => monitorNamespace(workspace, { ...target, ...patch }, false));
  }
  await assert.rejects(runConnected('../host', target, config, options));
  for (const change of [{ mode: 'fixture' }, { mode: 'live' }, { mode: 'dry-run' }, { intervalMs: 3_600_001 },
    { start: new Date(Date.now() + 60_000).toISOString(), maxRuntimeMs: 60_000 },
    { start: '2025-01-01T00:00:00Z', end: '2025-01-01T06:00:00Z' },
    { end: new Date(Date.parse(config.end) + 1).toISOString() }]) {
    await assert.rejects(runConnected(workspace, target, { ...config, ...change } as Window, options));
  }
  for (const change of [{ apiRequests: 0 }, { apiRequests: 361 }, { incidents: 0 }, { incidents: 51 },
    { diagnoses: 1 }, { repairs: 1 }, { modelRequests: 1 }]) {
    await assert.rejects(runConnected(workspace, target, { ...config, limits: { ...config.limits, ...change } }, options));
  }
});

test('budget and cancellation cannot create a failure from an unconfirmed head', async t => {
  const { workspace, config } = setup(t);
  const denied = await runConnected(workspace, target, { ...config, limits: { ...config.limits, apiRequests: 14 } }, options);
  assert.equal(denied.activity.apiReservations, 14);
  assert.equal(denied.observations[0]?.ci?.reason, 'head_unconfirmed');
  assert.equal(denied.activity.discovered, 0);
  const controller = new AbortController();
  const stopped = await runConnected(workspace, target, { ...config, id: 'stopped' }, { synthetic: true, signal: controller.signal,
    progress(stage) { if (stage === 'hosted.saved') controller.abort(); } });
  assert.equal(stopped.run.stoppedBy, 'shutdown');
  assert.equal(stopped.activity.apiReservations, 7);
  assert.equal(stopped.activity.discovered, 0);
});

test('SIGKILL after discovery resumes the native frontier without another GET or decision', async t => {
  const { workspace, config, namespace } = setup(t);
  const child = fork(new URL('./connected-child.js', import.meta.url), [workspace, config.start], {
    env: {}, execArgv: [], timeout: 20_000,
  });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  {
    using store = new NightStore(namespace);
    const poll = store.read(config.id)?.polls[0];
    assert.ok(poll?.checkpoint);
    assert.equal(poll.decision, true);
    assert.equal(poll.completed, null);
  }
  const resumed = await runConnected(workspace, target, config, options);
  assert.equal(resumed.omega.resumes, 1);
  assert.equal(resumed.omega.recovered, 1);
  assert.equal(resumed.activity.apiReservations, 15);
  assert.equal(resumed.activity.discovered, 1);
  assert.equal(resumed.activity.duplicates, 0);
});
