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
