import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { continuous, exportNight, firstNight, monitoringWindow } from '../src/continuous.js';
import { markdown } from '../src/markdown.js';
import { validateWindow } from '../src/night-state.js';
import { renderSaved, runAndReport } from '../src/night.js';
import type { Morning } from '../src/reporter.js';
import { stateDirectory } from '../src/state-path.js';
import { observations, start, transport, window } from './night-fixtures.js';
import { workspace } from './support.js';
import { quietSources } from './nightfall-samples.js';

const preflight = ['preflight-2026-12-18'];
const minute = 60_000;
function clock(namespace: string, initial = start) {
  let wall = initial, mono = 0;
  const advance = (ms: number, active = ms) => { wall += ms; mono += active; };
  return { namespace, sources: observations(), transport, now: () => wall, monotonic: () => mono,
    advance, async pause(ms: number) { advance(ms); } };
}

// Compare every byte to an independent terminal ledger read, then simulate a
// partial export and prove replay does not schedule, collect or append evidence.
async function checkExports(namespace: string, args: string[], data: Morning) {
  const dir = join(stateDirectory(namespace), `report-${data.run.id}`);
  const saved = renderSaved(data.run.id, namespace);
  assert.deepEqual(data, saved);
  assert.equal(saved.schema, 'dawnproof.morning.v2');
  assert.equal(saved.heartbeats.at(-1)?.state, 'terminal');
  assert.equal(saved.heartbeats.at(-1)?.next, null);
  const { heartbeats, timeline, ...dashboard } = saved;
  const expected = {
    'morning-report.json': JSON.stringify(saved, null, 2), 'morning-report.md': markdown(saved).trimEnd(),
    'timeline.json': JSON.stringify(timeline, null, 2), 'dashboard.json': JSON.stringify(dashboard, null, 2),
    'operations.jsonl': heartbeats.map(h => JSON.stringify(h)).join('\n'),
  };
  function check() {
    assert.deepEqual(readdirSync(dir).sort(), Object.keys(expected).sort());
    assert.equal(statSync(dir).mode & 0o077, 0);
    for (const [name, content] of Object.entries(expected)) {
      assert.equal(statSync(join(dir, name)).mode & 0o077, 0);
      assert.equal(readFileSync(join(dir, name), 'utf8'), content + '\n');
    }
  }
  check();
  rmSync(join(dir, 'dashboard.json'));
  let work = 0;
  const replay = await continuous(args, { namespace, now: () => Date.parse(data.config.end) + minute,
    sources: observations(), progress() { work++; }, transport: async () => { work++; throw new Error('No transport'); } });
  assert.equal(work, 0);
  assert.deepEqual(replay, data);
  check();
}

const fiveMinutes = (id: string) => [id, window.start, '2026-12-20T23:05:00+05:30', '5'];

test('continuous presets are closed to inference, repair, excessive duration and alternate execution identities', () => {
  const main = monitoringWindow([firstNight.id], start);
  assert.deepEqual(main, firstNight);
  assert.equal(validateWindow(main).start, Date.parse('2026-12-18T17:30:00Z'));
  assert.equal(validateWindow(main).end, Date.parse('2026-12-19T01:30:00Z'));
  assert.equal(main.maxRuntimeMs / main.intervalMs, 32);
  assert.deepEqual(main.limits, { incidents: 20, diagnoses: 0, repairs: 0, modelRequests: 0, apiRequests: 480 });
  const dry = monitoringWindow(preflight, start);
  assert.equal(dry.maxRuntimeMs / dry.intervalMs, 6);
  assert.equal(dry.limits.apiRequests, 90);
  for (const args of [[], ['live'], ['fixture'], [main.id, main.start, main.end, '5'],
    ['foo', main.start, main.end, '1'], ['../etc', main.start, main.end, '15'],
    ['foo', main.start, '2026-12-19T08:00:00+05:30', '15']]) assert.throws(() => monitoringWindow(args, start));
});

test('offline clock only: 32 fixed slots, durable heartbeats, end boundary and all five private exports', async t => {
  const { namespace } = workspace(t);
  const directory = stateDirectory(namespace);
  const time = clock(namespace, Date.parse(firstNight.start));
  const data = await continuous([firstNight.id], time);
  assert.equal(data.run.stoppedBy, 'window');
  assert.equal(data.activity.completed, 32);
  assert.equal(data.activity.missed, 0);
  assert.equal(data.activity.duplicates, 62);
  assert.equal(data.activity.apiReservations, 64);
  assert.equal(data.tirion.runtimeAttempts, 0);
  assert.equal(data.run.unattended, null);
  assert.equal(data.timing.observedActiveMs, 480 * minute);
  assert.equal(data.timing.longestSegmentMs, 480 * minute);
  assert.equal(data.heartbeats.at(-1)?.state, 'terminal');
  assert.equal(data.heartbeats.at(-1)?.remainingRequests, 416);
  assert.equal(data.heartbeats.at(-1)?.next, null);
  const dir = join(directory, `report-${firstNight.id}`);
  const file = (name: string) => readFileSync(join(dir, name), 'utf8');
  assert.deepEqual(JSON.parse(file('morning-report.json')), data);
  assert.equal(JSON.parse(file('dashboard.json')).queue.length, 2);
  assert.match(file('morning-report.md'), /Prioritized morning actions/);
  assert.deepEqual(JSON.parse(file('timeline.json')), data.timeline);
  assert.equal(file('operations.jsonl').trim().split('\n').length, data.heartbeats.length);
  assert.equal(statSync(dir).mode & 0o077, 0);
  const exports = ['morning-report.json', 'morning-report.md', 'timeline.json', 'dashboard.json', 'operations.jsonl'];
  console.log(JSON.stringify({ simulatedWindow: true, beats: data.heartbeats.length,
    exportBytes: exports.reduce((sum, name) => sum + statSync(join(dir, name)).size, 0),
    ledgerBytes: statSync(join(directory, 'night.sqlite')).size, journalBytes: statSync(join(directory, 'tools.sqlite')).size }));
  await checkExports(namespace, [firstNight.id], data);
});

test('resume after interruption does not reset start, requests, ownership, active time or missed slots', async t => {
  const time = clock(workspace(t).namespace);
  await assert.rejects(continuous(preflight, { ...time, async pause() { throw new Error('interruption'); } }), /interruption/);
  time.advance(11 * minute, 0);
  const data = await continuous(preflight, time);
  assert.equal(data.run.elapsedMs, 30 * minute);
  assert.equal(data.activity.missed, 1);
  assert.equal(data.activity.completed, 5);
  assert.equal(data.activity.apiReservations, 10);
  assert.equal(data.timing.observedActiveMs, 19 * minute);
  assert.equal(data.timing.interruptions[0]?.reason, 'restart');
  assert.equal(new Set(data.heartbeats.map(h => h.instance)).size, 2);
});

test('possible sleep and delayed execution break continuity; backwards clock stops without extending the deadline', async t => {
  for (const sleep of [true, false]) {
    const time = clock(workspace(t).namespace);
    let calls = 0;
    const data = await continuous(preflight, { ...time, async pause(ms) {
      if (++calls === 3) time.advance(12 * minute, sleep ? 0 : 12 * minute);
      else time.advance(ms);
    } });
    assert.equal(data.timing.interruptions[0]?.reason, sleep ? 'sleep_or_clock_jump' : 'execution_gap');
    assert.equal(data.timing.observedActiveMs, 18 * minute);
    assert.equal(data.timing.longestSegmentMs, 16 * minute);
    assert.equal(data.activity.missed, 2);
    assert.equal(data.activity.completed, 4);
  }
  const time = clock(workspace(t).namespace);
  const stopped = await continuous(preflight, { ...time, async pause(ms) { time.advance(-ms, ms); } });
  assert.equal(stopped.run.stoppedBy, 'runtime');
  assert.equal(stopped.timing.observedActiveMs, 0);
  assert.equal(stopped.timing.interruptions[0]?.reason, 'clock_change');
});

test('a suspended host past the end records missed slots without catching up or extending the window', async t => {
  const time = clock(workspace(t).namespace);
  const data = await continuous(preflight, { ...time, async pause() { time.advance(45 * minute, 2000); } });
  assert.equal(data.activity.completed, 1);
  assert.equal(data.activity.missed, 5);
  assert.equal(data.timing.observedActiveMs, 0);
  assert.equal(data.run.stoppedBy, 'window');
  assert.equal(data.heartbeats.length, 3);
});

test('real timers: cancelling a pending wait promptly saves a final report, no requests before the window', async t => {
  const { namespace } = workspace(t);
  const signal = new AbortController();
  const startAt = Date.now() + minute;
  const asIst = (time: number) => new Date(time + 330 * minute).toISOString().replace('Z', '+05:30');
  const startTime = performance.now();
  const timer = setTimeout(() => signal.abort(), 150);
  try {
    const data = await continuous(['cancel-test', asIst(startAt), asIst(startAt + 30 * minute), '5'],
      { namespace, signal: signal.signal, sources: observations(), transport: async () => assert.fail() });
    assert.ok(performance.now() - startTime >= 100);
    assert.equal(data.run.stoppedBy, 'shutdown');
    assert.equal(data.activity.apiReservations, 0);
    assert.equal(data.timing.observedActiveMs, 0);
    assert.equal(data.heartbeats.at(-1)?.state, 'terminal');
  } finally { clearTimeout(timer); }
});

test('a provider cooldown prevents remaining calls, skips blocked slots and retains a recovery interval', async t => {
  const time = clock(workspace(t).namespace);
  let calls = 0;
  const data = await continuous(preflight, { ...time,
    sources: { ...time.sources, async head(send) {
      const response = await send('https://api.github.com', { method: 'GET' });
      return response.ok ? 'b'.repeat(40) : null;
    } },
    transport: async () => ++calls === 1 ? new Response(null, { status: 429, headers: { 'retry-after': '900' } })
      : new Response(null, { status: 204 }) });
  assert.equal(data.activity.apiFailures, 1);
  assert.equal(data.activity.failed, 1);
  assert.equal(data.activity.missed, 2);
  assert.equal(data.activity.completed, 4);
  assert.equal(calls, 13);
  assert.ok(data.heartbeats.some(h => h.blockers.includes('rate_limit')));
  await checkExports(time.namespace, preflight, data);
});

test('failure during head read is persisted, API budget prevents any extra dispatch', async t => {
  const time = clock(workspace(t).namespace);
  const limits = { ...window.limits, apiRequests: 1 };
  let attempts = 0;
  const data = await runAndReport({ ...window, limits }, { ...time, drive: 'window',
    sources: { ...time.sources, async head(send) { await send('https://api.github.com', { method: 'GET' }); return null; } },
    transport: async () => { attempts++; throw new Error('secret'); } });
  assert.equal(data.run.stoppedBy, 'budget');
  assert.equal(data.activity.failed, 1);
  assert.equal(data.activity.networkFailures, 1);
  assert.equal(attempts, 1);
  assert.doesNotMatch(JSON.stringify(data), /secret/);
});

test('a partial export after a successful green poll regenerates all five files without another GET', async t => {
  const time = clock(workspace(t).namespace);
  const args = fiveMinutes('green');
  const dir = join(stateDirectory(time.namespace), 'report-green');
  // Force rename of the third projection to fail after the ledger is terminal.
  const obstacle = join(dir, 'dashboard.json');
  mkdirSync(obstacle, { recursive: true, mode: 0o700 });
  await assert.rejects(continuous(args, { ...time, sources: { ...time.sources,
    async ci(head, send) { return { ...await time.sources.ci(head, send), status: 'passed', reason: 'required_checks_passed' }; },
    async sonar(head, send) { return { ...await time.sources.sonar(head, send), status: 'passed', reason: 'gate_ok', gate: 'OK', issues: [] }; },
  } }), /EISDIR|ENOTDIR/);
  assert.deepEqual(readdirSync(dir).sort(), ['dashboard.json', 'morning-report.json', 'morning-report.md']);
  rmSync(obstacle, { recursive: true });
  const saved = renderSaved('green', time.namespace);
  assert.equal(saved.run.status, 'completed');
  assert.equal(saved.activity.completed, 1);
  assert.equal(saved.activity.apiReservations, 2);
  assert.equal(saved.activity.verified, 0);
  assert.deepEqual(await continuous(args, { ...time, transport: async () => assert.fail() }), saved);
  await checkExports(time.namespace, args, saved);
});

test('read-only policy agents compare bound scans, distinguish gate failures and never authorize an edit', async t => {
  const time = clock(workspace(t).namespace);
  const base = quietSources();
  let scans = 0;
  const data = await continuous(preflight, { ...time, sources: { ...base,
    async ci(head, send) { return { ...await base.ci(head, send), collectedAt: new Date(time.now()).toISOString() }; },
    async sonar(head, send) {
      const old = await base.sonar(head, send);
      const collectedAt = new Date(time.now()).toISOString();
      const scan = { ...old, collectedAt, analyzedAt: collectedAt, analysisId: `scan-${++scans}` };
      if (scans === 1) return scan;
      return { ...scan, status: 'failed', gate: 'ERROR', reason: 'gate_error',
        conditions: [{ status: 'ERROR', metricKey: 'new_security_rating', comparator: 'GT', actualValue: '3', errorThreshold: '1' }],
        issues: [{ key: 'repeat', rule: 'typescript:S123', severity: 'CRITICAL', type: 'VULNERABILITY', path: null }] };
    } } });
  const reviews = data.observations.map(o => o.assessment!);
  assert.equal(reviews[0]?.action, 'continue_observing');
  assert.equal(reviews[1]?.action, 'security_review');
  assert.equal(reviews[1]?.selection.priorGate, 'OK');
  assert.equal(reviews[1]?.selection.persistent, 0);
  assert.equal(reviews[2]?.selection.persistent, 1);
  assert.equal(data.activity.discovered, 1);
  assert.equal(data.activity.duplicates, 4);
  assert.equal(data.activity.attempts, 0);
  assert.match(markdown(data), /What went wrong/);
  assert.match(markdown(data), /new_security_rating/);
  assert.match(markdown(data), /security review/);
  await checkExports(time.namespace, preflight, data);
});

test('a committed Watchtower selection resumes into deterministic triage without replaying observations', async t => {
  const time = clock(workspace(t).namespace);
  const child = fork(new URL('./night-child.js', import.meta.url), [time.namespace, 'watchtower.committed', 'continuous'],
    { env: {}, execArgv: [], timeout: 20_000 });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  const before = renderSaved(preflight[0]!, time.namespace);
  assert.equal(before.timeline.filter(e => e.kind === 'patrol.watchtower').length, 1);
  assert.equal(before.observations[0]?.assessment, undefined);
  const checkpoint = before.timeline.find(e => e.kind === 'patrol.watchtower')!.ref;
  assert.ok(checkpoint);
  console.log(JSON.stringify({ synthetic: true, run: before.run.id, stopped: 'SIGKILL', node: 'watchtower', checkpoint }));
  const after = await continuous(preflight, time);
  assert.equal(after.omega.resumes, 1);
  assert.equal(after.run.id, before.run.id);
  assert.equal(after.timeline.find(e => e.kind === 'omega.resume')?.ref, checkpoint);
  assert.equal(after.activity.apiReservations, 12);
  assert.equal(after.activity.diagnoses, 0);
  assert.equal(after.config.used.modelRequests, 0);
  for (const kind of ['patrol.watchtower', 'patrol.diagnostician']) {
    const receipts = after.timeline.filter(e => e.kind === kind);
    assert.equal(receipts.length, 6);
    assert.ok(receipts.every(r => after.timeline.some(e => e.kind === 'omega.checkpoint' && e.ref === r.ref)));
  }
  assert.equal(after.observations[0]?.assessment?.action, 'refresh_missing_receipts');
  assert.equal(after.observations[0]?.assessment?.selection.source, 'injected');
  await checkExports(time.namespace, preflight, after);
  console.log(JSON.stringify({ synthetic: true, run: after.run.id, resumedFrom: checkpoint, resumes: after.omega.resumes,
    polls: after.activity.completed, reservations: after.activity.apiReservations, handover: after.handover.id }));
});

test('SIGKILL after hosted receipt: resume one Omega epoch, skip the occupied slot, regenerate five exports', async t => {
  const time = clock(workspace(t).namespace);
  const child = fork(new URL('./night-child.js', import.meta.url), [time.namespace, 'hosted.saved', 'continuous'],
    { env: {}, execArgv: [], timeout: 20_000 });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  const interrupted = renderSaved(preflight[0]!, time.namespace);
  assert.equal(interrupted.run.status, 'incomplete');
  assert.equal(interrupted.activity.interrupted, 1);
  assert.equal(interrupted.activity.apiReservations, 1);
  assert.throws(() => exportNight(interrupted, time.namespace), /terminal continuous run/);
  time.advance(5 * minute, 0);
  const data = await continuous(preflight, time);
  assert.equal(data.omega.recovered, 1);
  assert.equal(data.omega.resumes, 1);
  assert.equal(data.observations[0]?.epoch, interrupted.observations[0]?.epoch);
  assert.equal(data.activity.missed, 1);
  assert.equal(data.activity.completed, 5);
  assert.equal(data.activity.apiReservations, 10);
  assert.equal(data.timeline.filter(e => e.kind === 'github.collected').length, 5);
  assert.equal(data.observations[1]?.started, new Date(start + 10 * minute).toISOString());
  await checkExports(time.namespace, preflight, data);
});

test('six-hour recovery rehearsal: real SIGKILL, simulated clock and providers, no live execution', async t => {
  const time = clock(workspace(t).namespace);
  const args = [window.id, window.start, window.end, '15'];
  const child = fork(new URL('./night-child.js', import.meta.url), [time.namespace, 'hosted.saved', 'six-hour-recovery'],
    { env: {}, execArgv: [], timeout: 20_000 });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  const before = renderSaved(window.id, time.namespace);
  assert.equal(before.run.status, 'incomplete');
  assert.equal(before.activity.apiReservations, 1);
  assert.equal(before.activity.interrupted, 1);
  assert.throws(() => exportNight(before, time.namespace), /terminal continuous run/);

  // Restart after the next slot. Never backfill it, re-collect the saved CI
  // receipt, extend the deadline or count the outage as active time.
  time.advance(16 * minute, 0);
  const data = await continuous(args, time);
  const { id, mode, maxRuntimeMs, ...policy } = window;
  assert.equal(data.run.id, id);
  assert.equal(data.run.mode, mode);
  assert.equal(data.run.status, 'review_required');
  assert.deepEqual(data.config, { ...policy, runtimeLimitMs: maxRuntimeMs, nextEligible: null,
    used: { incidents: 2, apiRequests: 46, diagnoses: 0, repairs: 0, modelRequests: 0 } });
  assert.equal(data.run.stoppedBy, 'window');
  assert.equal(data.run.elapsedMs, 360 * minute);
  assert.equal(data.timing.observedActiveMs, 344 * minute);
  assert.equal(data.timing.interruptions[0]?.reason, 'restart');
  assert.equal(data.omega.recovered, 1);
  assert.equal(data.omega.resumes, 1);
  assert.equal(data.observations[0]?.epoch, before.observations[0]?.epoch);
  assert.equal(data.observations[1]?.started, new Date(start + 30 * minute).toISOString());
  assert.equal(data.activity.missed, 1);
  assert.equal(data.activity.completed, 23);
  assert.equal(data.timeline.filter(e => e.kind === 'github.collected').length, 23);
  assert.equal(data.activity.apiReservations, 46);
  assert.equal(data.activity.attempts, 0);
  assert.equal(data.tirion.runtimeAttempts, 0);
  await checkExports(time.namespace, args, data);
  console.log(JSON.stringify({ synthetic: true, clock: 'simulated', signal: 'SIGKILL',
    completed: data.activity.completed, missed: data.activity.missed, checkpoints: data.omega.checkpoints,
    resumes: data.omega.resumes, recovered: data.omega.recovered, verifiedExports: 5 }));
});

test('terminal exports preserve unresolved decisions across an outage and a mid-poll cancellation', async t => {
  const time = clock(workspace(t).namespace);
  const initial = await continuous(fiveMinutes('initial'), time);
  assert.equal(initial.queue.length, 2);
  const outage = await continuous(preflight, { ...time, sources: { ...time.sources, async head() { return null; } } });
  assert.equal(outage.run.status, 'review_required');
  assert.equal(outage.activity.failed, 6);
  assert.equal(outage.activity.carriedUnresolved, 2);
  assert.deepEqual(outage.queue, initial.queue);
  assert.match(markdown(outage), /carried forward/);
  await checkExports(time.namespace, preflight, outage);
  const args = ['cancelled', '2026-12-20T23:35:00+05:30', '2026-12-20T23:40:00+05:30', '5'];
  const controller = new AbortController();
  const cancelled = await continuous(args, { ...time, signal: controller.signal,
    progress(stage) { if (stage === 'hosted.saved') controller.abort(); } });
  assert.equal(cancelled.run.stoppedBy, 'shutdown');
  assert.equal(cancelled.activity.interrupted, 1);
  assert.equal(cancelled.activity.apiReservations, 1);
  assert.deepEqual(cancelled.queue, initial.queue);
  assert.ok(cancelled.heartbeats.at(-1)?.blockers.includes('collection_incomplete'));
  await checkExports(time.namespace, args, cancelled);
});

test('a monotonic deadline inside a poll stops dispatch before the next heartbeat and is not API exhaustion', async t => {
  const time = clock(workspace(t).namespace);
  const args = fiveMinutes('deadline');
  const data = await continuous(args, { ...time, progress(stage) {
    if (stage === 'hosted') time.advance(0, 5 * minute);
  } });
  assert.equal(data.run.stoppedBy, 'runtime');
  assert.equal(data.activity.apiReservations, 0);
  assert.equal(data.omega.budgetEvents, 0);
  assert.equal(data.activity.interrupted, 1);
  await checkExports(time.namespace, args, data);
});
