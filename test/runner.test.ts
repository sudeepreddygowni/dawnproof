import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { monitorNamespace } from '../src/connected.js';
import { stateDirectory } from '../src/state-path.js';
import test from 'node:test';
import { authorizeCommand, serve } from '../src/runner.js';
import { validateWindow } from '../src/night-state.js';

const policy = { origin: 'http://127.0.0.1:3123', workspace: randomUUID(), synthetic: true,
  target: { repository: 'acme/widgets', repositoryId: 42, workflowId: 123, branch: 'main', project: 'acme_widgets', organization: 'acme' } };
const now = Date.parse('2026-11-01T05:30:00.123Z');
const command = { workspace: policy.workspace, runner: randomUUID(), target: policy.target, policy: 'monitor',
  id: `s-${'a'.repeat(32)}`, lease: 'a'.repeat(43), start: now, end: now + 3600000,
  limits: { zone: 'America/New_York', intervalMs: 60000, incidents: 2, apiRequests: 10 } };

test('runner preserves absolute deadline across the repeated DST hour and hard-disables model and repair budgets', () => {
  const { config } = authorizeCommand(command, policy, command.runner, now);
  assert.deepEqual(validateWindow(config), {start: now, end: command.end});
  assert.equal(config.start, '2026-11-01T01:30:00.123-04:00');
  assert.equal(config.end, '2026-11-01T01:30:00.123-05:00');
  assert.deepEqual(config.limits, { incidents: 2, apiRequests: 10, diagnoses: 0, repairs: 0, modelRequests: 0 });
});

test('protocol key matching ignores order but rejects same-count substitutions and inherited keys', () => {
  const reordered = Object.fromEntries(Object.entries(command).reverse());
  assert.deepEqual(authorizeCommand(reordered, policy, command.runner, now), authorizeCommand(command, policy, command.runner, now));
  const { lease, ...rest } = command;
  for (const bad of [{ ...rest, Lease: lease }, { ...rest, 'le\u0430se': lease }, Object.assign(Object.create({lease}),rest)]) {
    assert.throws(() => authorizeCommand(bad, policy, command.runner, now));
  }
});

test('remote policy, target, tenant, arbitrary fields and invalid or expired budgets are independently rejected', () => {
  for (const patch of [{policy: 'repair'}, {runner: randomUUID()}, {workspace: randomUUID()}, {shell: 'ignored'},
    {target: {...command.target, branch: 'other'}}, {target: {...command.target, url: 'file:///'}},
    {end: now}, {start: now + 1}, {end: now + 21_600_001}, {id: '../bad'},
    ...[{zone: 'missing'}, {intervalMs: 9999}, {apiRequests: 361}, {incidents: 51}, {repairs: 1}, {diagnoses: 1}]
      .map(limits => ({limits: {...command.limits, ...limits}}))]) {
    assert.throws(() => authorizeCommand({...command,...patch}, policy, command.runner, now));
  }
});

test('pairing fails before sending to insecure or non-local test origins, and rejects a different workspace', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(init.redirect,'error');
    calls++;
    return Response.json({runner:command.runner, workspace:randomUUID(), credential:'c'.repeat(43)});
  });
  const signal = new AbortController().signal;
  for (const origin of ['http://other.invalid','http://127.0.0.1:3123/x','https://example.invalid']) {
    await assert.rejects(serve({...policy, origin},'b'.repeat(43),signal));
  }
  assert.equal(calls,0);
  await assert.rejects(serve(policy,'b'.repeat(43),signal));
  assert.equal(calls,1);
});

test('production pairing is not an execution grant, and explicit local bounds are enforced', async t => {
  const env = process.env;
  process.env = { DAWNPROOF_ALLOW_PAIRING: '1' };
  t.after(() => { process.env = env; });
  const hosted = { ...policy, origin: 'https://example.invalid', synthetic: false };
  const check = () => authorizeCommand(command, hosted, command.runner, now);
  const stop = new AbortController();
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push(body.action);
    if (body.action === 'pair') return Response.json({workspace: policy.workspace, runner: command.runner, credential: 'c'.repeat(43)});
    assert.deepEqual(body.capabilities, { github: false, sonar: false, omega: true, monitoring: false,
      scheduling: false, repair: false, tirion: false, containment: false });
    stop.abort();
    return Response.json({command:null});
  });
  await serve(hosted, 'b'.repeat(43), stop.signal);
  assert.deepEqual(calls, ['pair','heartbeat']);
  assert.throws(check);
  process.env.DAWNPROOF_ALLOW_MONITORING = '1';
  assert.throws(check);
  for (const patch of [{start:now+1}, {end:command.end-1}, {apiRequests:9}, {repair:true}, {}]) {
    process.env.DAWNPROOF_WINDOW = JSON.stringify({start:now, end:command.end, apiRequests:10, ...patch});
    if (Object.keys(patch).length) assert.throws(check);
    else assert.equal(check().config.mode, 'monitor');
  }
});

test('a hosted pilot cannot exceed the local incident, API or time ceiling', t => {
  const env = process.env;
  process.env = { DAWNPROOF_ALLOW_PAIRING: '1', DAWNPROOF_ALLOW_MONITORING: '1' };
  t.after(() => { process.env = env; });
  const hosted = { ...policy, origin: 'https://example.invalid', synthetic: false };
  const grant = { start: now, end: now + 300_000, apiRequests: 15 };
  const check = (incidents: number, apiRequests = 15, end = grant.end) => authorizeCommand({
    ...command, end, limits: { zone: 'UTC', intervalMs: 300_000, incidents, apiRequests },
  }, hosted, command.runner, now);
  process.env.DAWNPROOF_WINDOW = JSON.stringify(grant);
  assert.equal(check(10).config.limits.incidents, 10);
  assert.throws(() => check(11), /policy denied/);
  assert.throws(() => check(10, 16), /policy denied/);
  assert.throws(() => check(10, 15, grant.end + 1), /policy denied/);
  for (const incidents of [null, '10', 0, 1.5, 51]) {
    process.env.DAWNPROOF_WINDOW = JSON.stringify({ ...grant, incidents });
    assert.throws(() => check(1), /policy denied/);
  }
  process.env.DAWNPROOF_WINDOW = JSON.stringify({ ...grant, incidents: 3 });
  assert.equal(check(3).config.limits.incidents, 3);
  assert.throws(() => check(4), /policy denied/);
});

test('idle restart pins the existing runner, uses only its rotated code and never advertises work', async t => {
  const credentials = ['c'.repeat(43), 'd'.repeat(43)];
  const codes = ['b'.repeat(43), 'e'.repeat(43)];
  let stop = new AbortController();
  let generation = 0;
  const actions: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, `${policy.origin}/api/runner`);
    assert.equal(init.redirect, 'error');
    const body = JSON.parse(String(init.body));
    const auth = new Headers(init.headers).get('Authorization');
    actions.push(body.action);
    if (body.action === 'pair') {
      assert.equal(auth, null);
      assert.deepEqual(body, { action: 'pair', synthetic: true, code: codes[generation] });
      return Response.json({ workspace: policy.workspace, runner: command.runner, credential: credentials[generation] });
    }
    assert.equal(auth, `Bearer ${credentials[generation]}`);
    assert.equal(body.active, null);
    assert.equal(body.capabilities.monitoring, generation === 0);
    assert.equal(body.capabilities.scheduling, generation === 0);
    assert.equal(body.capabilities.repair, false);
    stop.abort();
    return Response.json({ command: null });
  });
  await serve(policy, codes[0]!, stop.signal);
  generation++;
  stop = new AbortController();
  await serve(policy, codes[1]!, stop.signal, { restartIdle: command.runner });
  assert.deepEqual(actions, ['pair', 'heartbeat', 'pair', 'heartbeat']);
});

test('restart rejects the wrong identity, unexpected claims and ambiguous pairing without retrying', async t => {
  const actions: string[] = [];
  const paired = { workspace: policy.workspace, runner: command.runner, credential: 'c'.repeat(43) };
  let response: object | undefined;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    actions.push(action);
    if (!response) throw new TypeError('lost pairing response');
    return Response.json(action === 'pair' ? response : { command: {
      ...command, start: Date.now() - 10, end: Date.now() + 60_000,
    } });
  });
  const restart = (restartIdle: string = command.runner) => serve(policy, 'b'.repeat(43), new AbortController().signal, { restartIdle });
  await assert.rejects(restart('invalid'), /policy denied/);
  await serve(policy, 'b'.repeat(43), AbortSignal.abort(), { restartIdle: command.runner });
  assert.deepEqual(actions, []);
  await assert.rejects(restart(), /lost pairing response/);
  for (const patch of [{ runner: randomUUID() }, { workspace: randomUUID() }, { lease: command.lease }]) {
    response = { ...paired, ...patch };
    await assert.rejects(restart(), /policy denied/);
  }
  response = paired;
  await assert.rejects(restart(), /policy denied/);
  assert.deepEqual(actions, ['pair', 'pair', 'pair', 'pair', 'pair', 'heartbeat']);
});

test('hosted idle restart cannot inherit a pilot or be upgraded by a late grant', async t => {
  const env = process.env;
  process.env = { DAWNPROOF_ALLOW_PAIRING: '1', DAWNPROOF_ALLOW_MONITORING: '1' };
  t.after(() => { process.env = env; });
  const hosted = { ...policy, origin: 'https://example.invalid', synthetic: false };
  const restart = () => serve(hosted, 'b'.repeat(43), new AbortController().signal, { restartIdle: command.runner });
  const actions: string[] = [];
  const window = JSON.stringify({ start: Date.now(), end: Date.now() + 300_000, apiRequests: 15 });
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    actions.push(JSON.parse(String(init.body)).action);
    process.env.DAWNPROOF_ALLOW_MONITORING = '1';
    process.env.DAWNPROOF_WINDOW = window;
    return Response.json({ workspace: policy.workspace, runner: command.runner, credential: 'c'.repeat(43) });
  });
  process.env.DAWNPROOF_WINDOW = window;
  await assert.rejects(restart(), /policy denied/);
  process.env.DAWNPROOF_WINDOW = JSON.stringify({ start: 1, end: 2, apiRequests: 1 });
  await assert.rejects(serve(hosted, 'b'.repeat(43), new AbortController().signal), /policy denied/);
  assert.deepEqual(actions, []);
  delete process.env.DAWNPROOF_ALLOW_MONITORING;
  delete process.env.DAWNPROOF_WINDOW;
  await assert.rejects(restart(), /policy denied/);
  assert.deepEqual(actions, ['pair']);
});

test('transient heartbeat and lost finish retry the identical receipt, not the Omega execution', async t => {
  const local = {...policy, workspace:randomUUID()};
  const namespace = monitorNamespace(local.workspace, local.target, true);
  t.after(() => rmSync(stateDirectory(namespace), { recursive:true, force:true }));
  const actions: string[] = [];
  let delivery = '';
  t.mock.method(globalThis, 'fetch', async (url:string, init: RequestInit) => {
    assert.equal(url,`${local.origin}/api/runner`);
    const raw = String(init.body);
    const body = JSON.parse(raw);
    actions.push(body.action);
    if (body.action === 'pair') return Response.json({workspace:local.workspace,runner:command.runner,credential:'c'.repeat(43)});
    if (actions.length === 2) return new Response(null,{status:503});
    if (body.action === 'heartbeat') return Response.json({command:{...command,workspace:local.workspace,
      start:Date.now()-1,end:Date.now()+60000,limits:{...command.limits,apiRequests:30}}});
    if (body.action === 'finish') {
      if (!delivery) {
        delivery=raw;
        throw new TypeError('Response lost');
      }
      assert.equal(raw,delivery);
    }
    return Response.json({ok:true});
  });
  const result = await serve(local,'b'.repeat(43),new AbortController().signal,true);
  assert.equal(result?.activity.completed,1);
  assert.equal(result?.activity.apiReservations,15);
  assert.deepEqual(actions,['pair','heartbeat','heartbeat','ack','finish','finish']);
});

test('only an explicit report rejection sends fail; an ambiguous receipt is left for reconciliation', async t => {
  for (const rejected of [true, false]) {
    const local = { ...policy, workspace: randomUUID() };
    const namespace = monitorNamespace(local.workspace, local.target, true);
    t.after(() => rmSync(stateDirectory(namespace), { recursive: true, force: true }));
    const actions: string[] = [];
    const request = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      const { action, reason } = JSON.parse(String(init.body));
      actions.push(reason ?? action);
      if (action === 'pair') return Response.json({ workspace: local.workspace, runner: command.runner, credential: 'c'.repeat(43) });
      if (action === 'heartbeat') return Response.json({ command: { ...command, workspace: local.workspace,
        start: Date.now() - 1, end: Date.now() + 60_000, limits: { ...command.limits, apiRequests: 30 } } });
      if (action === 'finish') return rejected ? new Response(null, { status: 422 }) : Response.json({ ok: true, extra: true });
      return Response.json({ ok: true });
    });
    await assert.rejects(serve(local, 'b'.repeat(43), new AbortController().signal, true),
      rejected ? /Report rejected/ : /policy denied/);
    assert.deepEqual(actions, ['pair', 'heartbeat', 'ack', 'finish', ...(rejected ? ['report_rejected'] : [])]);
    request.mock.restore();
  }
});

test('idle shutdown aborts in-flight heartbeat without retries or dispatch', async t => {
  const stop = new AbortController();
  const actions: string[] = [];
  let aborted = false;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    actions.push(action);
    if (action === 'pair') return Response.json({ workspace: policy.workspace, runner: command.runner, credential: 'c'.repeat(43) });
    stop.abort();
    aborted = init.signal?.aborted === true;
    throw new TypeError('connection dropped');
  });
  await serve(policy, 'b'.repeat(43), stop.signal, { restartIdle: command.runner });
  assert.equal(aborted, true);
  assert.deepEqual(actions, ['pair', 'heartbeat']);
});

test('a stop concurrent with ACK interrupts the claim without starting Omega or delivering a report', async t => {
  const stop = new AbortController();
  const actions: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { action, reason } = JSON.parse(String(init.body));
    actions.push(reason ?? action);
    if (action === 'pair') return Response.json({ workspace: policy.workspace, runner: command.runner, credential: 'c'.repeat(43) });
    if (action === 'heartbeat') return Response.json({ command: { ...command, start: Date.now(), end: Date.now() + 60_000 } });
    if (action === 'ack') stop.abort();
    return Response.json({ ok: true });
  });
  await assert.rejects(serve(policy, 'b'.repeat(43), stop.signal, true), { name: 'AbortError' });
  assert.deepEqual(actions, ['pair', 'heartbeat', 'ack', 'engine_interrupted']);
});

test('uncertain ACK is not retried and cannot dispatch a provider call', async t => {
  const actions: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, `${policy.origin}/api/runner`);
    const { action } = JSON.parse(String(init.body));
    actions.push(action);
    if (action === 'pair') return Response.json({ workspace: policy.workspace, runner: command.runner, credential: 'c'.repeat(43) });
    if (action === 'heartbeat') return Response.json({ command: { ...command, start: Date.now(), end: Date.now() + 60_000 } });
    throw new Error('Response lost');
  });
  await assert.rejects(serve(policy, 'b'.repeat(43), new AbortController().signal, true), /Response lost/);
  assert.deepEqual(actions, ['pair', 'heartbeat', 'ack']);
});
