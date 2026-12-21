import assert from 'node:assert/strict';
import test from 'node:test';
import { exportNight } from '../src/continuous.js';
import { markdown } from '../src/markdown.js';
import { renderSaved } from '../src/night.js';
import { report, validateReport } from '../src/reporter.js';
import { schedule } from '../src/scheduler.js';
import { observations, start, transport, window } from './night-fixtures.js';
import { workspace } from './support.js';
import { quietSources } from './nightfall-samples.js';

const options = { now: () => start, transport, sources: quietSources(), drive: 'once' as const };

test('a quiet synthetic poll supports only point-in-time claims; every briefing and agent reference resolves', async t => {
  const { namespace } = workspace(t);
  const run = await schedule(window, { ...options, namespace });
  const data = report(run);
  const h = data.handover;
  assert.equal(h.health, 'observed checks passed');
  assert.equal(h.generatedAt, new Date(start).toISOString());
  assert.match(h.evidence, /synthetic/);
  assert.equal(data.run.provenance, 'synthetic_monitoring');
  assert.equal(report({ ...run, inputs: 'mixed' }).run.provenance, 'synthetic_monitoring');
  assert.equal(h.metrics.actualNetworkRequests, null);
  assert.equal(h.metrics.responses, 2);
  assert.equal(h.metrics.transportAttemptsConfirmed, 2);
  assert.equal(h.metrics.remotePasses, 0);
  assert.equal(h.actions.length, 0);
  assert.equal(h.agents.length, 5);
  for (const row of [...h.claims, ...h.agents]) {
    assert.ok(row.refs.length);
    for (const path of row.refs) {
      let value: unknown = data;
      for (const part of path.slice(1).split('/')) {
        assert.ok(value && typeof value === 'object' && Object.hasOwn(value, part), path);
        value = Reflect.get(value, part);
      }
    }
  }
  const saved = renderSaved(window.id, namespace);
  assert.equal(markdown(saved), markdown(data));
  assert.deepEqual(validateReport(run, JSON.parse(JSON.stringify(data))), saved);
  assert.match(markdown(data), /No incident decision recorded/);
});

test('a mismatched checkout, analysis, attempt, scope or future receipt cannot support the briefing', async t => {
  const run = await schedule(window, { ...options, namespace: workspace(t).namespace });
  for (const changes of [{ checkoutSha: 'a'.repeat(40) }, { workflowId: 2 }, { branch: 'dev' },
    { collectedAt: new Date(start + 1).toISOString() }, { headSha: null }, { job: { conclusion: 'failure' } }]) {
    const copy = structuredClone(run);
    Object.assign(copy.polls[0]!.ci!, changes);
    assert.equal(report(copy).handover.health, 'inconclusive');
  }
  for (const changes of [{ analyzedAt: new Date(start + 1).toISOString() }, { sha: 'a'.repeat(40) },
    { projectKey: 'other' }, { organization: 'other' }, { gate: 'ERROR' }, { analysisId: null }, { retryAt: start }]) {
    const copy = structuredClone(run);
    Object.assign(copy.polls[0]!.sonar!, changes);
    assert.equal(report(copy).handover.health, 'inconclusive');
  }
  run.polls[0]!.ci!.attempt = -1;
  assert.throws(() => report(run), /Inconsistent/);
});

test('a real fixture receipt requires the original checks, patch, status and matching attempt on regeneration', async t => {
  const { namespace } = workspace(t);
  const run = await schedule({ ...window, mode: 'fixture', limits: { ...window.limits, repairs: 1 } },
    { namespace, drive: 'once', now: options.now });
  const data = report(run);
  assert.equal(data.handover.portfolio.simulatedLocal.length, 1);
  assert.equal(data.handover.portfolio.localOnly.length, 0);
  assert.equal(data.candidates[0]?.feedback?.retry, false);
  assert.match(data.candidates[0]?.planDigest ?? '', /^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(data.candidates[0]?.checkMs));
  for (const change of [{ originalPassed: false }, { protectedPathsIntact: false }, { simulated: false },
    { testBlob: 'f'.repeat(40) }, { candidateId: 'a'.repeat(64) }, { digest: 'b'.repeat(64) }]) {
    const copy = structuredClone(run);
    Object.assign(copy.polls[0]!.verification!.candidate!, change);
    assert.equal(report(copy).handover.metrics.localPasses, 0);
    assert.equal(report(copy).incidents[0]?.final, 'review');
  }
  run.polls[0]!.verification!.state = 'verified';
  assert.equal(report(run).activity.generated, 0);
  assert.throws(() => validateReport(run, data), /snapshot/);
});

test('edited claims, metrics and decision references fail before private continuous export', async t => {
  const { namespace } = workspace(t);
  let at = start;
  const run = await schedule({ ...window, maxRuntimeMs: 60_000 }, { namespace, drive: 'window',
    now: () => at, monotonic: () => at - start, async pause(ms) { at += ms; }, sources: observations(), transport });
  const data = report(run);
  for (const action of data.handover.actions) {
    assert.equal(data.incidents[Number(action.evidence.split('/').at(-1))]?.id, action.incident);
  }
  for (const edit of ['text', 'metric', 'reference', 'mode'] as const) {
    const copy = structuredClone(data);
    if (edit === 'text') copy.handover.claims[0]!.text = 'All fixed';
    if (edit === 'metric') copy.activity.verified++;
    if (edit === 'reference') copy.handover.actions[0]!.evidence = '/incidents/999';
    if (edit === 'mode') copy.handover.evidence = 'live';
    assert.throws(() => exportNight(copy, namespace), /snapshot/);
  }
  run.used.apiRequests++;
  assert.throws(() => report(run), /Inconsistent/);
});

test('uncertain dispatch after reservation is not a completed call; sparse older snapshots remain non-live', async t => {
  const run = await schedule(window, { ...options, namespace: workspace(t).namespace });
  run.events = run.events.filter(e => e.kind !== 'api.response');
  delete run.reportAt;
  delete run.inputs;
  const data = report(run);
  assert.equal(data.handover.metrics.responses, 0);
  assert.equal(data.handover.metrics.unconfirmedReservations, 2);
  assert.equal(data.handover.generatedAt, null);
  assert.match(data.handover.evidence, /unknown/);
  assert.match(markdown(data), /actual dispatch count is unknown/);
});
