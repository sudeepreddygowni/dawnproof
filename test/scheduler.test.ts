import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { GitHubHttp } from '../src/github-http.js';
import { NightStore, sixHours, validateWindow } from '../src/night-state.js';
import { schedule } from '../src/scheduler.js';
import { workspace } from './support.js';
import { observations, sha, start, transport, window } from './night-fixtures.js';

const monitor = { sources: observations(), transport, now: () => start };

test('window keys are order-independent but combined or extra budget keys are rejected', () => {
  const limits = { ...sixHours.limits };
  const reordered = Object.fromEntries(Object.entries(limits).reverse()) as typeof limits;
  assert.deepEqual(validateWindow({ ...sixHours, limits: reordered }), validateWindow(sixHours));
  const combined = { 'apiRequests,diagnoses': 0, incidents: 20, modelRequests: 0, repairs: 0 };
  assert.throws(() => validateWindow({ ...sixHours, limits: combined as unknown as typeof limits }), /Invalid run policy/);
  const extra = { ...sixHours, unexpected: true };
  assert.throws(() => validateWindow(extra), /Invalid run policy/);
});

test('explicit offset and zone, overnight rollover and half-open interval; dry-run never calls transport', async t => {
  const { namespace } = workspace(t);
  assert.equal(validateWindow(sixHours).end - start, 21_600_000);
  for (const change of [{ zone: 'UTC' }, { start: '2026-12-20T23:00:00' }, { intervalMs: 0 },
    { end: sixHours.start }, { limits: { ...sixHours.limits, apiRequests: -1 } }]) {
    assert.throws(() => validateWindow({ ...sixHours, ...change }));
  }
  const tick = (time: number) => schedule(sixHours, { namespace, now: () => time, transport: async () => assert.fail() });
  assert.equal((await tick(start - 1)).polls.length, 0);
  assert.equal((await tick(start)).polls.length, 1);
  assert.equal((await tick(start + 1)).polls.length, 1);
  assert.equal((await tick(start + sixHours.intervalMs)).polls.length, 2);
  const done = await tick(Date.parse(window.end));
  assert.equal(done.stop, 'window');
  assert.equal(done.used.apiRequests, 0);
});

test('one owner; deduplication, deadlines, cooldown and API budgets persist between scheduler instances', async t => {
  const { namespace } = workspace(t);
  const config = { ...window, limits: { ...window.limits, apiRequests: 4 } };
  const first = schedule(config, { ...monitor, namespace, transport: async () =>
    new Response(null, { status: 429, headers: { 'retry-after': '1800' } }) });
  await assert.rejects(schedule(config, { ...monitor, namespace }), /locked/);
  const snapshot = await first;
  assert.equal(snapshot.incidents.length, 2);
  assert.equal(snapshot.cooldown, start + 1_800_000);
  const tick = (offset: number) => schedule(config, { ...monitor, namespace, now: () => start + offset });
  assert.equal((await tick(900_000)).polls.length, 1);
  const second = await tick(1_800_000);
  assert.equal(second.duplicates, 2);
  assert.equal(second.used.apiRequests, 4);
  assert.equal((await tick(2_700_000)).stop, 'budget');
  await assert.rejects(schedule(window, { ...monitor, namespace }), /policy changed/);
});

test('GitHub quota exhaustion on a success or 304 blocks further GitHub calls on every drive without a false HTTP failure', async t => {
  for (const drive of ['tick', 'once', 'window'] as const) {
    for (const status of [200, 304]) {
      const { namespace } = workspace(t);
      let at = start, requests = 0;
      const run = await schedule({ ...window, maxRuntimeMs: 1000 }, { namespace, drive, now: () => at,
        async pause(ms) { at += ms; }, sources: { ...observations(), async head(send) {
          await send('https://api.github.com', { method: 'GET' });
          await send('https://api.github.com', { method: 'GET' });
          return sha;
        } }, transport: async () => {
          requests++;
          return new Response(null, { status, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(start / 1000 + 900) } });
        } });
      assert.equal(requests, 1);
      assert.equal(run.used.apiRequests, 1);
      assert.equal(run.cooldown, start + 900_000);
      assert.equal(run.events.filter(e => e.kind === 'api.cooldown').length, 1);
      assert.ok(!run.events.some(e => e.kind === 'api.http_failure'));
      assert.equal(run.polls[0]?.head, null);
    }
  }
});

test('body-only GitHub secondary limits on either head read survive a restart; a blocked recheck cannot attest results', async t => {
  for (const blocked of [1, 2]) {
    const { namespace } = workspace(t);
    let reads = 0;
    const config = { ...window, intervalMs: 60_000 };
    const run = await schedule(config, { ...monitor, namespace, sources: { ...observations(), async head(send) {
      if (++reads !== blocked) return sha;
      await new GitHubHttp(undefined, send, 8000, () => start).json('/branches/main');
      return sha;
    } }, transport: async () => reads === blocked
      ? Response.json({ message: 'You have exceeded a secondary rate limit. secret body' }, { status: 403 })
      : new Response(null, { status: 204 }) });
    assert.equal(run.cooldown, start + 60_000);
    assert.equal(run.events.filter(e => e.kind === 'api.cooldown').length, 1);
    assert.equal(run.events.filter(e => e.kind === 'api.http_failure').length, 1);
    assert.doesNotMatch(JSON.stringify(run), /secret body/);
    if (blocked === 1) assert.equal(run.polls[0]?.head, null);
    else {
      assert.equal(run.polls[0]?.ci?.reason, 'head_unconfirmed');
      assert.equal(run.polls[0]?.sonar?.status, 'unavailable');
    }
    const again = await schedule(config, { ...monitor, namespace, now: () => start + 59_999 });
    assert.equal(again.cooldown, start + 60_000);
    assert.equal(again.polls.length, 1);
  }
});

test('Sonar responses do not borrow GitHub quota reset semantics', async t => {
  const { namespace } = workspace(t);
  const run = await schedule(window, { ...monitor, namespace, transport: async url => {
    if (String(url) === 'https://sonarcloud.io') return new Response(null, { status: 429,
      headers: { 'retry-after': '120', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(start / 1000 + 900) } });
    return new Response(null, { status: 204 });
  } });
  assert.equal(run.cooldown, start + 120_000);
  assert.equal(run.events.find(e => e.kind === 'api.http_failure')?.ref, '429');
});

test('unavailable live runner records its blocker and never consumes model or repair budgets', async t => {
  const { namespace } = workspace(t);
  const config = { ...window, mode: 'live' as const, limits: { ...window.limits, incidents: 1, repairs: 1, diagnoses: 1, modelRequests: 6 } };
  const run = await schedule(config, { ...monitor, namespace, drive: 'once' });
  assert.ok(run.events.some(event => event.kind === 'repair.blocked'));
  assert.ok(run.events.some(event => event.kind === 'budget.incidents'));
  assert.equal(run.polls[0]?.completed, start);
  assert.equal(run.used.incidents, 1);
  assert.equal(run.used.modelRequests + run.used.diagnoses + run.used.repairs, 0);
  assert.deepEqual(await schedule(config, { ...monitor, namespace }), run);
});

test('graceful shutdown and runtime deadline prevent further work across restarts', async t => {
  const { namespace } = workspace(t);
  const signal = new AbortController();
  const stopped = await schedule(window, { ...monitor, namespace, drive: 'window', signal: signal.signal,
    progress(stage) { if (stage === 'hosted.saved') signal.abort(); } });
  assert.equal(stopped.stop, 'shutdown');
  assert.equal(stopped.used.apiRequests, 1);
  assert.deepEqual(await schedule(window, { ...monitor, namespace }), stopped);
  const limited = { ...window, id: 'short', maxRuntimeMs: 1000 };
  await schedule(limited, { ...monitor, namespace });
  assert.equal((await schedule(limited, { ...monitor, namespace, now: () => start + 1000 })).stop, 'runtime');
});

test('a superseding branch head between providers blocks both results and cannot trigger diagnosis', async t => {
  const { namespace } = workspace(t);
  let reads = 0;
  const sources = { ...observations(), async head() { return (++reads === 1 ? 'b' : 'c').repeat(40); } };
  const run = await schedule(window, { ...monitor, namespace, sources });
  assert.equal(run.polls[0]?.ci?.status, 'stale');
  assert.equal(run.polls[0]?.sonar?.status, 'stale');
  assert.ok(run.incidents.every(i => i.eligibility === 'stale'));
  assert.equal(run.used.diagnoses, 0);
});

test('six-hour UTC-offset window: 24 synthetic clock decisions, no unattended run or model calls', async t => {
  const { namespace } = workspace(t);
  for (let i = 0; i < 24; i++) {
    const now = () => start + i * sixHours.intervalMs;
    const run = await schedule(sixHours, { namespace, now });
    assert.equal(run.polls.length, i + 1);
    assert.equal(run.nextAt, now() + sixHours.intervalMs);
  }
  const terminal = await schedule(sixHours, { namespace, now: () => Date.parse(sixHours.end) });
  assert.equal(terminal.stop, 'window');
  assert.equal(terminal.polls.length, 24);
  assert.equal(terminal.used.apiRequests + terminal.used.modelRequests, 0);
  console.log(JSON.stringify({ simulatedClock: true, unattended: false, mode: sixHours.mode, zone: sixHours.zone,
    start: sixHours.start, end: sixHours.end, intervalMs: sixHours.intervalMs, stop: terminal.stop,
    polls: terminal.polls.map(p => p.epoch), checkpoints: terminal.events.filter(e => e.kind === 'omega.checkpoint').length,
    used: terminal.used }));
});

test('SIGKILL after a one-shot poll receipt does not start a second poll after its interval', async t => {
  const { namespace } = workspace(t);
  const child = fork(new URL('./night-child.js', import.meta.url), [namespace, 'poll.completed'], {
    env: {}, execArgv: [], timeout: 20_000,
  });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  const result = await schedule(window, { ...monitor, namespace, drive: 'once', now: () => start + 1_800_000 });
  assert.equal(result.polls.length, 1);
  assert.equal(result.stop, 'once');
  assert.equal(result.used.apiRequests, 2);
});

test('SIGKILL after a 429 preserves both the HTTP failure and provider cooldown, even across run IDs', async t => {
  const { namespace } = workspace(t);
  const child = fork(new URL('./night-child.js', import.meta.url), [namespace, 'during-get', 'throttle'], {
    env: {}, execArgv: [], timeout: 20_000,
  });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  const retryAt = start + 1_800_000;
  const held = { ...monitor, namespace, now: () => retryAt - 1, transport: async () => assert.fail() };
  const other = await schedule({ ...window, id: 'fresh' }, held);
  assert.equal(other.polls.length, 0);
  assert.equal(other.cooldown, retryAt);
  const pending = await schedule(window, held);
  assert.equal(pending.used.apiRequests, 1);
  assert.equal(pending.cooldown, retryAt);
  assert.equal(pending.polls[0]?.completed, null);
  assert.equal(pending.events.find(e => e.kind === 'api.http_failure')?.ref, '429');
  assert.equal(pending.events.find(e => e.kind === 'api.cooldown')?.ref, new Date(retryAt).toISOString());
  const recovered = await schedule(window, { ...monitor, namespace, drive: 'once', now: () => retryAt });
  assert.equal(recovered.polls.length, 1);
  assert.equal(recovered.stop, 'once');
  assert.equal(recovered.used.apiRequests, 3);
});

test('a non-integral saved Omega frontier is refused before another tool executes', async t => {
  const { namespace } = workspace(t);
  const child = fork(new URL('./night-child.js', import.meta.url), [namespace, 'hosted.saved'], {
    env: {}, execArgv: [], timeout: 20_000,
  });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  {
    using ledger = new NightStore(namespace);
    const interrupted = ledger.read(window.id)!;
    const poll = interrupted.polls[0]!;
    const checkpoint = poll.checkpoint!;
    poll.checkpoint = { ...checkpoint, superstep: checkpoint.superstep + 0.5 };
    ledger.save(interrupted, start, 'test.invalid_frontier');
  }
  await assert.rejects(schedule(window, { ...monitor, namespace, transport: async () => assert.fail() }), /Invalid night recovery frontier/);
  using ledger = new NightStore(namespace);
  assert.equal(ledger.read(window.id)?.used.apiRequests, 1);
});

for (const boundary of ['scheduled', 'during-get', 'hosted.saved', 'discover.saved']) {
  test(`SIGKILL night ${boundary}: restart preserves charged GETs, committed receipts and one epoch`, async t => {
    const { namespace } = workspace(t);
    const child = fork(new URL('./night-child.js', import.meta.url), [namespace, boundary], {
      env: {}, execArgv: [], timeout: 20_000,
    });
    assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
    {
      using ledger = new NightStore(namespace);
      const before = ledger.read(window.id)!;
      assert.equal(before.polls[0]?.completed, null);
      assert.equal(before.used.apiRequests, boundary === 'scheduled' ? 0 : boundary === 'discover.saved' ? 2 : 1);
    }
    const run = await schedule(window, { ...monitor, namespace, drive: 'once' });
    assert.equal(run.used.apiRequests, boundary === 'during-get' ? 3 : 2);
    assert.equal(run.polls.length, 1);
    assert.equal(run.incidents.length, 2);
    assert.equal(run.duplicates, 0);
    assert.equal(run.events.filter(e => e.kind === 'github.collected').length, 1);
    assert.equal(run.events.some(e => e.kind === 'omega.resume'), boundary !== 'scheduled');
    assert.deepEqual(await schedule(window, { ...monitor, namespace }), run);
    console.log(JSON.stringify({ synthetic: true, boundary, signal: child.signalCode, requests: run.used.apiRequests,
      recovered: run.events.find(e => e.kind === 'poll.recovered')?.ref }));
  });
}
