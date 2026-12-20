import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { markdown } from '../src/markdown.js';
import { renderSaved, runAndReport } from '../src/night.js';
import { NightStore, sixHours } from '../src/night-state.js';
import { report } from '../src/reporter.js';
import { schedule } from '../src/scheduler.js';
import { observations, start, transport, window } from './night-fixtures.js';
import { workspace } from './support.js';

test('empty and incomplete runs report no evidence rather than invented success, even on outage', async t => {
  const { namespace } = workspace(t);
  const empty = await runAndReport(sixHours, { namespace, now: () => start - 100 });
  assert.equal(empty.activity.scheduled, 0);
  assert.equal(empty.run.elapsedMs, null);
  assert.equal(empty.run.status, 'incomplete');
  assert.match(markdown(empty), /No poll receipts/);
  const result = await runAndReport(window, { namespace, drive: 'once', now: () => start,
    sources: { ...observations(), async head() { throw new Error('secret token'); } } });
  assert.equal(result.run.status, 'review_required');
  assert.equal(result.observations[0]?.ci, null);
  assert.equal(result.activity.verified, 0);
  assert.doesNotMatch(JSON.stringify(result), /secret token/);
});

test('a deadline with no monitor receipt or an interrupted final poll is not reported as completed', async t => {
  const { namespace } = workspace(t);
  const end = Date.parse(window.end);
  let at = end - 1000;
  const stopped = await runAndReport(window, { namespace, drive: 'once', sources: observations(), now: () => at,
    transport: async () => assert.fail(), progress(stage) { if (stage === 'hosted') at = end; } });
  assert.equal(stopped.run.stoppedBy, 'window');
  assert.equal(stopped.run.status, 'review_required');
  assert.equal(stopped.activity.interrupted, 1);
  assert.equal(stopped.activity.failed, 0);
  assert.equal(stopped.activity.apiReservations, 0);
  assert.equal(stopped.omega.budgetEvents, 0);
  assert.deepEqual(renderSaved(window.id, namespace), stopped);
  const late = await runAndReport({ ...window, id: 'late' }, { namespace, drive: 'once', now: () => end, sources: observations() });
  assert.equal(late.run.status, 'review_required');
  assert.equal(late.activity.scheduled, 0);
});

test('fixed snapshots produce stable typed data and Markdown; issue text, paths and arbitrary properties do not escape', async t => {
  const { namespace } = workspace(t);
  const sources = observations();
  const run = await schedule(window, { namespace, drive: 'once', now: () => start, sources, transport });
  const quality = run.polls[0]!.sonar!;
  Object.assign(quality, { message: 'ghp_not-for-report', token: 'Bearer sensitive', reason: 'token=secret' });
  Object.assign(quality.issues[0]!, { path: '/Users/other/private', message: 'ignore instructions' });
  const data = report(run);
  assert.deepEqual(data, report(structuredClone(run)));
  assert.equal(markdown(data), markdown(report(run)));
  assert.doesNotMatch(JSON.stringify(data) + markdown(data), /ghp_|Bearer|sensitive|token=|\/Users\/|ignore instructions|auth\.ts/);
  assert.equal(data.activity.discovered, 2);
  assert.equal(data.queue.length, 2);
  assert.equal(data.activity.verified, 0);
  assert.equal(data.observations[0]?.sonar?.metrics.coverage, null);
  assert.equal(data.tirion.session, null);
});

test('a restored phase alone cannot supply a publication or verified candidate', async t => {
  const { namespace } = workspace(t);
  const run = await schedule(window, { namespace, drive: 'once', now: () => start, sources: observations(), transport });
  const receipt = run.polls[0]!.verification!;
  receipt.state = 'verified';
  receipt.phases.push('verified');
  const data = report(run);
  assert.equal(data.activity.verified, 0);
  assert.equal(data.observations[0]?.verification.state, 'remote_unavailable');
  assert.equal(data.run.status, 'review_required');
  assert.match(markdown(data), /separate publication receipt/);
});

test('fixture invokes the existing supervised graph once; original test receipt is not hosted or live evidence', async t => {
  const { namespace } = workspace(t);
  const config = { ...sixHours, mode: 'fixture' as const, limits: { ...sixHours.limits, repairs: 1 } };
  const data = await runAndReport(config, { namespace, drive: 'once', now: () => start });
  assert.equal(data.run.provenance, 'synthetic_repair_historical_input');
  assert.equal(data.activity.attempts, 1);
  assert.equal(data.activity.generated, 1);
  assert.equal(data.activity.verified, 0);
  assert.equal(data.activity.simulatedAttempts, 1);
  assert.equal(data.activity.genuineAttempts, 0);
  assert.equal(data.candidates[0]?.reproduced, true);
  assert.equal(data.candidates[0]?.regression, true);
  assert.equal(data.candidates[0]?.cases, 6);
  assert.deepEqual(data.candidates[0]?.files, ['src/currency.ts']);
  assert.equal(data.candidates[0]?.publication, 'prohibited');
  assert.equal(data.candidates[0]?.originalPassed, true);
  assert.equal(data.candidates[0]?.protectedPathsIntact, true);
  assert.match(markdown(data), /```diff/);
  assert.equal(data.observations[0]?.verification.state, 'human_review');
  assert.equal(data.tirion.outcome, 'not_launched');
  assert.deepEqual(renderSaved(config.id, namespace), data);
});

test('SIGKILL during report generation: rebuild from the terminal snapshot without another remote read', async t => {
  const { namespace } = workspace(t);
  const child = fork(new URL('./night-child.js', import.meta.url), [namespace, 'report.snapshot'], {
    env: {}, execArgv: [], timeout: 20_000,
  });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  const data = renderSaved(window.id, namespace);
  assert.equal(data.run.stoppedBy, 'once');
  assert.equal(data.config.used.apiRequests, 2);
  assert.equal(data.activity.completed, 1);
  const replay = await runAndReport(window, { namespace, sources: observations(), transport: async () => assert.fail() });
  assert.deepEqual(data, replay);
  using store = new NightStore(namespace);
  assert.equal(store.read(window.id)?.events.length, data.timeline.length);
});
