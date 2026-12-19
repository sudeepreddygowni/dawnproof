import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  morningFor,
  parseReport,
  source,
  maxBytes,
  stale,
  latest,
  duration,
} from '../lib/evidence.ts';
import { handover } from '../lib/handover.ts';
const raw = (name: string) =>
  readFileSync(new URL(`../lib/snapshots/${name}.json`, import.meta.url), 'utf8');
const recorded = () => parseReport(raw('preflight'));
const check = (data: unknown) => parseReport(JSON.stringify(data));

test('real preflight: a 403 is not upgraded to earlier CI success or a green gate', () => {
  const r = recorded();
  assert.equal(r.omega.workflows.length, 6);
  assert.equal(r.omega.checkpoints, 54);
  assert.equal(r.activity.failed, 1);
  assert.equal(r.timing.samples, 31);
  assert.equal(r.activity.duplicates, 10);
  assert.equal(r.queue.length, 2);
  assert.equal(latest(r)?.ci, null);
  assert.equal(r.observations[4].sonar?.gate, 'ERROR');
  assert.equal(r.observations[4].sonar?.metrics.coverage, null);
  assert.equal(r.tirion.enabled, false);
  assert.equal(r.activity.verified, 0);
  assert.equal(check(JSON.parse(raw('monitor'))).activity.carriedUnresolved, 2);
  assert.match(handover(r, false), /HTTP 403/);
});
test('GitHub-only monitoring accepts an unavailable receipt but no Sonar results or incidents', () => {
  const r = recorded();
  const target = {
    repository: r.repository,
    project: '',
    organization: '',
    branch: 'main',
  };
  const schema = morningFor(target);
  for (const p of r.observations) {
    if (p.sonar)
      p.sonar = {
        ...p.sonar,
        project: '',
        status: 'unavailable',
        reason: 'not_configured',
        gate: null,
        analysis: null,
        analyzed: null,
        revision: null,
        openIssues: null,
        metrics: { ncloc: null, coverage: null },
      };
  }
  assert.equal(schema.safeParse(r).success, false); // Still carries mapped Sonar incidents.
  r.incidents = [];
  r.queue = [];
  r.activity.decisions = 0;
  const result = schema.parse(r);
  assert.equal(result.observations[0].ci?.status, 'passed');
  assert.equal(result.observations[0].sonar?.status, 'unavailable');
  assert.equal(latest(result)?.sonar, null); // No head was observed.
  assert.equal(morningFor({ ...target, organization: 'acme' }).safeParse(r).success, false);
  const poll = r.observations[0];
  const unavailable = poll.sonar!;
  for (const change of [
    { project: 'another' },
    { branch: 'other' },
    { status: 'passed' },
    { status: 'failed' },
    { gate: 'OK' },
    { reason: 'gate_ok' },
    { revision: poll.head },
    { analysis: 'scan' },
    { analyzed: poll.started },
    { metrics: { coverage: 0 } },
    { openIssues: 0 },
  ] as const) {
    poll.sonar = { ...unavailable, ...change };
    assert.equal(schema.safeParse(r).success, false);
  }
});

test('both mapped gate outcomes require the selected scope and a dated analysis of the observed head', () => {
  const r = recorded();
  const poll = r.observations[0];
  const failed = poll.sonar!;
  const passed = {
    ...failed,
    status: 'passed' as const,
    gate: 'OK',
    reason: 'gate_ok',
  };
  for (const gate of [failed, passed]) {
    poll.sonar = gate;
    assert.equal(check(r).observations[0].sonar?.status, gate.status);
    for (const change of [
      { project: 'elsewhere' },
      { branch: 'release' },
      { revision: 'b'.repeat(40) },
      { revision: null },
      { analysis: null },
      { analyzed: null },
      { collected: null },
      { analyzed: '2099-01-01T00:00:00Z' },
      { gate: null },
    ]) {
      poll.sonar = { ...gate, ...change };
      assert.throws(() => check(r));
    }
  }
});

test('simulation stays distinct across presentation and export', () => {
  const r = parseReport(raw('fixture'));
  assert.equal(source(r, true), 'Simulated fixture');
  assert.match(handover(r, false), /Simulated fixture/);
  assert.equal(latest(r)?.candidate?.compiled, true);
  assert.equal(latest(r)?.verification.state, 'human_review');
  r.run.mode = 'monitor';
  assert.throws(() => check(r));
});
test('fixture cannot claim verification and review decisions cannot be silently removed', () => {
  const r = parseReport(raw('fixture'));
  r.observations[0].verification.state = 'verified';
  r.activity.verified = 1;
  assert.throws(() => check(r));
  const omit = recorded();
  omit.queue = [];
  omit.activity.decisions = 0;
  assert.throws(() => check(omit));
});
test('malformed, unsafe or oversized inputs fail closed', () => {
  for (const text of ['', '{}', '<script>', 'a'.repeat(maxBytes + 1)])
    assert.throws(() => parseReport(text));
  for (const id of ['../report', 'a/b', 'token-test', 'sk-abc', 'x'.repeat(49)]) {
    const r = recorded();
    r.run.id = id;
    assert.throws(() => check(r));
  }
  const r = recorded();
  r.activity.verified = 1;
  assert.throws(() => check(r));
});
test('strip unknown fields and reject unsafe prose before rendering or Markdown export', () => {
  const r = recorded();
  Object.assign(r, { token: 'private', rawLog: 'private' });
  Object.assign(r.incidents[0], { message: 'private' });
  assert.doesNotMatch(JSON.stringify(check(r)), /private/);
  for (const title of [
    '[click](javascript:x)',
    '<b>',
    'Bearer private',
    'ghp_fake',
    '/Users/person',
    'secret',
  ]) {
    r.incidents[0].title = title;
    assert.throws(() => check(r));
  }
});
test('imported verification requires a dated analysis on the exact candidate and never a future scan', () => {
  const r = recorded(),
    p = r.observations[4];
  p.candidate = {
    ...parseReport(raw('fixture')).observations[0].candidate!,
    simulated: false,
    candidateRevision: p.head,
  };
  Object.assign(p.sonar!, { status: 'passed', gate: 'OK', reason: 'gate_ok' });
  p.verification.state = 'verified';
  p.verification.evaluated = p.completed;
  r.activity.verified = 1;
  assert.equal(check(r).activity.verified, 1);
  const valid = p.sonar!.analyzed;
  for (const analyzed of [null, '2099-01-01T00:00:00Z']) {
    p.sonar!.analyzed = analyzed;
    assert.throws(() => check(r));
  }
  p.sonar!.analyzed = valid;
  p.sonar!.revision = 'b'.repeat(40);
  assert.throws(() => check(r));
});
test('empty observations, missing metrics, unavailable sampling and staleness', () => {
  const r = recorded();
  delete r.observations[0].sonar!.metrics.coverage;
  assert.equal(check(r).observations[0].sonar?.metrics.coverage, undefined);
  assert.equal(duration(null), 'Not sampled');
  const now = Date.parse(r.run.started);
  assert.equal(stale(r.run.started, now + 300000), false);
  assert.equal(stale(r.run.started, now + 300001), true);
  assert.equal(stale(null, now), true);
  r.observations = [];
  Object.assign(r.activity, { scheduled: 0, completed: 0, failed: 0 });
  assert.equal(latest(check(r)), undefined);
});
