import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
