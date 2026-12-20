import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { GET, POST } from '../app/api/control/route.ts';
import { GET as download } from '../app/api/report/[shift]/route.ts';
import { POST as runner } from '../app/api/runner/route.ts';
import { syntheticLogin } from '../lib/identity.ts';
import { transaction } from '../lib/database.ts';
import type { Snapshot } from '../lib/control.ts';

const origin = 'http://127.0.0.1:3123';
const target = {
  repository: 'acme/widgets',
  repositoryId: 42,
  workflowId: 123,
  branch: 'main',
  project: 'acme_widgets',
  organization: 'acme',
};
const limits = { zone: 'UTC', intervalMs: 60000, incidents: 10, apiRequests: 30 };
const pulse = {
  action: 'heartbeat',
  version: '0.1.0',
  synthetic: true,
  active: null,
  capabilities: {
    monitoring: true,
    omega: true,
    scheduling: true,
    sonar: false,
    github: false,
    tirion: false,
    repair: false,
    containment: false,
  },
};
const request = (cookie = '', data?: unknown, headers = {}) =>
  new Request(origin, {
    headers: {
      cookie,
      origin,
      host: new URL(origin).host,
      'content-type': 'application/json',
      ...headers,
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data), method: 'POST' }),
  });
const get = async (cookie: string): Promise<Snapshot> => (await GET(request(cookie))).json();
const send = (cookie: string, data: unknown) => POST(request(cookie, data));
const agent = (credential: string, data: unknown) =>
  runner(request('', data, { authorization: `Bearer ${credential}` }));
const pair = (code: string) => agent('', { action: 'pair', synthetic: true, code });
async function setup(t: TestContext) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'control-'));
  const env = process.env;
  process.env = {
    NODE_ENV: 'test',
    DAWNPROOF_SYNTHETIC: '1',
    DAWNPROOF_TEST_DB: join(dir, 'control.sqlite'),
    DAWNPROOF_ORIGIN: origin,
  };
  t.after(() => {
    process.env = env;
    rmSync(dir, { recursive: true, force: true });
  });
  const login = async (who: string) =>
    (await syntheticLogin(request(), who)).headers.get('set-cookie')!.split(';')[0];
  const alice = await login('alice'),
    bob = await login('bob');
  const { code } = await (await send(alice, { action: 'pair', name: 'Desk' })).json();
  assert.ok(code);
  return { alice, bob, code };
}
async function online(t: TestContext) {
  const { alice, bob, code } = await setup(t);
  const { runner, credential } = await (await pair(code)).json();
  const ping = (data: unknown) => agent(credential, data);
  assert.equal((await ping(pulse)).status, 200);
  assert.equal((await send(alice, { action: 'connect', target })).status, 200);
  const start = Date.now();
  const action = {
    action: 'start',
    target,
    start,
    end: start + 600000,
    runner,
    key: randomUUID(),
    policy: 'monitor',
    repositoryId: 42,
    name: 'Shift',
    limits,
  };
  return { alice, bob, runner, credential, ping, action };
}

test('tenant ownership, provider identity, Sonar project and origin are server-enforced', async (t) => {
  const { alice, bob, action, runner } = await online(t);
  assert.equal((await GET(request())).status, 401);
  assert.equal(
    (await POST(request(alice, action, { origin: 'https://other.invalid' }))).status,
    403,
  );
  for (const patch of [
    { repositoryId: 43 },
    { branch: 'other' },
    { workflowId: 2 },
    { project: 'unrelated' },
    { organization: 'wrong' },
    { project: 'https://other.invalid' },
  ]) {
    assert.ok(
      (await send(alice, { action: 'connect', target: { ...target, ...patch } })).status >= 400,
    );
  }
  assert.equal((await get(bob)).repositories.length, 0);
  assert.equal((await send(bob, { action: 'revoke', runner })).status, 404);
  assert.equal((await send(bob, { action: 'connect', target })).status, 200);
  assert.equal((await send(bob, action)).status, 404);
  for (const patch of [
    { policy: 'repair' },
    { command: 'ignored' },
    { limits: { ...limits, repairs: 1 } },
    { limits: { ...limits, zone: 'unknown' } },
    { limits: { ...limits, apiRequests: 361 } },
    { end: action.start + 22_000_000 },
  ])
    assert.equal((await send(alice, { ...action, ...patch })).status, 400);
  assert.equal((await get(alice)).shifts.length, 0);
});

test('a shift cannot silently switch the reviewed repository, workflow, branch or quality project', async (t) => {
  const { alice, action, ping } = await online(t);
  assert.equal((await send(alice, { ...action, target: undefined })).status, 400);
  for (const drift of [
    { repositoryId: 7 },
    { repository: 'acme/other' },
    { workflowId: 321 },
    { branch: 'changed' },
    { project: 'other' },
  ]) {
    const response = await send(alice, { ...action, target: { ...target, ...drift } });
    assert.equal(response.status, 409);
  }
  assert.equal((await get(alice)).shifts.length, 0);
  assert.equal((await (await ping(pulse)).json()).command, null);
  assert.equal((await send(alice, action)).status, 200);
});

test('pairing is single use, hash only, expiring; revoked bearer cannot report or acquire work', async (t) => {
  const { alice, code } = await setup(t);
  const [a, b] = await Promise.all([pair(code), pair(code)]);
  assert.deepEqual(
    [a.status, b.status].sort((left, right) => left - right),
    [200, 401],
  );
  const { credential, runner } = await (a.ok ? a : b).json();
  for (const data of [await get(alice), await transaction((db) => db('SELECT * FROM runners'))]) {
    assert.ok(!JSON.stringify(data).includes(code) && !JSON.stringify(data).includes(credential));
  }
  assert.equal(
    (await agent(credential, { ...pulse, capabilities: { ...pulse.capabilities, repair: true } }))
      .status,
    400,
  );
  assert.equal((await send(alice, { action: 'revoke', runner })).status, 200);
  assert.equal((await agent(credential, pulse)).status, 401);
  const expired = await (await send(alice, { action: 'pair', name: 'Expired' })).json();
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 300001);
  assert.equal((await pair(expired.code)).status, 401);
});

test('durable leases, replay limits, exact request key, owner-only cancellation and stale execution quarantine', async (t) => {
  const { alice, bob, ping, action } = await online(t);
  const { id } = await (await send(alice, action)).json();
  assert.equal((await (await send(alice, action)).json()).id, id);
  assert.equal((await send(alice, { ...action, name: 'changed' })).status, 409);
  assert.equal((await send(alice, { ...action, key: randomUUID() })).status, 409);
  assert.equal((await send(bob, { action: 'cancel', shift: id })).status, 404);
  const claim = async () => (await (await ping(pulse)).json()).command;
  const first = await claim();
  assert.equal(first.id, id);
  assert.equal(await claim(), null);
  const ack = (lease: string) => ping({ action: 'ack', id, lease });
  let now = Date.now() + 61000;
  t.mock.method(Date, 'now', () => now);
  assert.equal((await get(alice)).runners[0].status, 'stale');
  const second = await claim();
  assert.notEqual(first.lease, second.lease);
  assert.equal((await ack(first.lease)).status, 409);
  assert.equal((await ack(second.lease)).status, 200);
  assert.equal((await ack(second.lease)).status, 409);
  assert.equal((await ping({ action: 'finish', id, lease: second.lease, report: {} })).status, 422);
  assert.equal((await send(alice, { action: 'cancel', shift: id })).status, 200);
  assert.equal(
    (await (await ping({ ...pulse, active: { id, lease: second.lease, stage: 'running' } })).json())
      .stop,
    true,
  );
  now += 121000;
  const snapshot = await get(alice);
  assert.equal(snapshot.runners[0].status, 'offline');
  assert.equal(snapshot.shifts[0].state, 'interrupted');
  assert.equal(snapshot.shifts[0].report, null);
  assert.equal(await claim(), null);
  assert.equal(
    (await download(request(bob), { params: Promise.resolve({ shift: id }) })).status,
    404,
  );
});

test('simultaneous submissions, claims and acknowledgements have a single winner per workspace', async (t) => {
  const { alice, bob, action, ping } = await online(t);
  const entries = await Promise.all([
    send(alice, action),
    send(alice, { ...action, key: randomUUID() }),
  ]);
  assert.deepEqual(
    entries.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  );
  const grants = await Promise.all(
    [ping(pulse), ping(pulse)].map(async (r) => (await (await r).json()).command),
  );
  assert.equal(grants.filter(Boolean).length, 1);
  const { id, lease } = grants.find(Boolean);
  const ack = { action: 'ack', id, lease };
  const outcomes = await Promise.all([ping(ack), ping(ack)]);
  assert.deepEqual(
    outcomes.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  );
  assert.equal((await get(bob)).shifts.length, 0);
  const audit = await transaction((db) => db('SELECT kind FROM audit_events'));
  for (const kind of ['start', 'leased', 'ack'])
    assert.equal(audit.filter((r) => r.kind === kind).length, 1);
});

test('credential rotation requires the owner and an idle runner; old secrets stop working immediately', async (t) => {
  const { alice, bob, runner, credential, action, ping } = await online(t);
  const rotate = { action: 'rotate', runner };
  assert.equal((await send(bob, rotate)).status, 404);
  const { id } = await (await send(alice, action)).json();
  assert.equal((await send(alice, rotate)).status, 409);
  await send(alice, { action: 'cancel', shift: id });
  const { code } = await (await send(alice, rotate)).json();
  assert.equal((await ping(pulse)).status, 401);
  assert.equal((await get(alice)).runners[0].status, 'connecting');
  const replacement = await (await pair(code)).json();
  assert.equal(replacement.runner, runner);
  assert.notEqual(replacement.credential, credential);
  assert.equal((await pair(code)).status, 401);
  assert.equal((await agent(replacement.credential, pulse)).status, 200);
  const audit = JSON.stringify(await transaction((db) => db('SELECT * FROM audit_events')));
  assert.ok(audit.includes('rotate'));
  for (const value of [code, credential, replacement.credential]) assert.ok(!audit.includes(value));
});

test('lost finish response: exact retries survive reopening, without rewriting incidents, reports or audit', async (t) => {
  const { alice, bob, action, ping } = await online(t);
  const { id } = await (
    await send(alice, { ...action, limits: { ...limits, apiRequests: 90 } })
  ).json();
  const { command } = await (await ping(pulse)).json();
  const { lease } = command;
  assert.equal((await ping({ action: 'ack', id, lease })).status, 200);
  // A schema-compatible test input only, not a hosted provider observation.
  const report = JSON.parse(readFileSync('lib/snapshots/preflight.json', 'utf8'));
  const iso = (ms: number) => new Date(ms).toISOString();
  report.repository = target.repository;
  Object.assign(report.config, {
    zone: 'UTC',
    intervalMs: 60000,
    start: iso(command.start),
    end: iso(command.end),
  });
  report.config.limits.incidents = limits.incidents;
  Object.assign(report.run, {
    id,
    provenance: 'synthetic_monitoring',
    started: iso(command.start),
    finished: iso(command.start + 1),
    elapsedMs: 1,
  });
  for (const poll of report.observations) {
    if (poll.ci) poll.ci.workflow = target.workflowId;
    if (poll.sonar) poll.sonar.project = target.project;
  }
  const delivery = { action: 'finish', id, lease, report };
  const results = await Promise.all([ping(delivery), ping(delivery)]);
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 200],
  );
  const { incidents } = await get(alice);
  assert.equal(incidents.length, 2);
  assert.equal(
    (await send(alice, { action: 'acknowledge', incident: incidents[0].id })).status,
    200,
  );
  assert.equal((await ping(delivery)).status, 200);
  assert.ok((await get(alice)).incidents.find((i) => i.id === incidents[0].id)?.acknowledged);
  assert.equal((await ping({ ...delivery, report: { ...report, extra: true } })).status, 409);
  assert.equal((await ping({ ...delivery, lease: 'x'.repeat(43) })).status, 409);
  assert.equal((await get(bob)).incidents.length, 0);
  assert.equal((await transaction((db) => db('SELECT command FROM reports'))).length, 1);
  assert.equal(
    (await transaction((db) => db("SELECT kind FROM audit_events WHERE kind='finish'"))).length,
    1,
  );
  const [row] = await transaction((db) => db('SELECT * FROM delivery_receipts'));
  assert.ok(!JSON.stringify(row).includes(lease));
});

test('a pairing-only heartbeat never claims work, and a scheduled claim waits for its start', async (t) => {
  const { alice, ping, action } = await online(t);
  const start = action.start + 300000;
  const scheduled = { ...action, action: 'schedule', start };
  const { id } = await (await send(alice, scheduled)).json();
  assert.ok(id);
  assert.equal((await (await ping(pulse)).json()).command, null);
  t.mock.method(Date, 'now', () => start);
  const idle = {
    ...pulse,
    capabilities: { ...pulse.capabilities, monitoring: false, scheduling: false },
  };
  assert.equal((await (await ping(idle)).json()).command, null);
  const view = await get(alice);
  assert.equal(view.runners[0].status, 'degraded');
  assert.equal(view.shifts[0].state, 'queued');
  assert.equal((await (await ping(pulse)).json()).command.id, id);
  assert.equal((await (await ping(pulse)).json()).command, null);
});

test('discovery is tenant-bound and pending capacity preserves exact retries', async (t) => {
  const { alice, bob, action } = await online(t);
  const discovery = { action: 'discover', repositoryId: 42, branch: 'main' };
  assert.equal((await send(alice, discovery)).status, 200);
  assert.equal((await send(bob, { ...discovery, repositoryId: 41 })).status, 403);
  assert.equal((await send(alice, { ...discovery, workspace: 'other' })).status, 400);
  for (const blank of ['organization', 'project'])
    assert.equal(
      (await send(alice, { action: 'connect', target: { ...target, [blank]: '' } })).status,
      400,
    );
  const queue = Array.from({ length: 11 }, (_, i) => ({
    ...action,
    action: 'schedule',
    key: randomUUID(),
    start: action.end + i * 60000,
    end: action.end + (i + 1) * 60000,
  }));
  const responses = await Promise.all(queue.map((item) => send(alice, item)));
  assert.equal(responses.filter((r) => r.status === 200).length, 10);
  assert.equal(responses.filter((r) => r.status === 409).length, 1);
  const index = responses.findIndex((r) => r.status === 200);
  assert.deepEqual(await (await send(alice, queue[index])).json(), await responses[index].json());
  assert.equal((await get(alice)).shifts.length, 10);
  assert.equal((await get(bob)).shifts.length, 0);
});

test('scheduled cancellation and expiry never dispatch', async (t) => {
  const { alice, ping, action } = await online(t);
  const planned = { ...action, action: 'schedule', start: Date.now() + 60000 };
  const { id } = await (await send(alice, planned)).json();
  assert.equal((await (await ping(pulse)).json()).command, null);
  assert.equal((await send(alice, { action: 'cancel', shift: id })).status, 200);
  assert.equal((await send(alice, { ...planned, key: randomUUID() })).status, 200);
  t.mock.method(Date, 'now', () => planned.end);
  assert.equal((await (await ping(pulse)).json()).command, null);
  assert.deepEqual(
    (await get(alice)).shifts
      .map((s) => s.state)
      .sort((left, right) => left.localeCompare(right, 'en')),
    ['cancelled', 'expired'],
  );
});

test('incident pages are bounded and tenant-local with global review counts', async (t) => {
  const { alice, bob } = await setup(t);
  const { workspace } = await get(alice);
  await transaction(async (db) => {
    for (let i = 0; i < 51; i++) {
      const id = String(i).padStart(64, '0');
      await db('INSERT INTO incidents(workspace,id,body) VALUES($1,$2,$3)', [
        workspace,
        id,
        JSON.stringify({ id, acknowledged: i === 0 ? 1 : null }),
      ]);
    }
  });
  const first = await get(alice);
  assert.equal(first.incidents.length, 50);
  assert.equal(first.pendingIncidents, 50);
  assert.equal(first.reviewPreview.length, 4);
  const load = (cookie: string, page: string) =>
    GET(new Request(`${origin}/api/control?incidentPage=${page}`, { headers: { cookie } }));
  const second = await (await load(alice, '2')).json();
  assert.equal(second.incidentPage, 2);
  assert.equal(second.incidents.length, 1);
  assert.ok(!first.incidents.some((i) => i.id === second.incidents[0].id));
  assert.equal((await (await load(bob, '2')).json()).pendingIncidents, 0);
  for (const bad of ['0', '301', '-1', '2&incidentPage=1', '1.5'])
    assert.equal((await load(alice, bad)).status, 400);
});

test('abrupt exit rolls back partial report writes but preserves committed execution intent', async (t) => {
  const { alice, ping, action } = await online(t);
  const { id } = await (await send(alice, action)).json();
  const { command } = await (await ping(pulse)).json();
  assert.equal((await ping({ action: 'ack', id, lease: command.lease })).status, 200);
  const child = spawnSync(process.execPath, ['tests/crash-control.ts'], { env: process.env });
  assert.equal(child.status, 73, child.stderr.toString());
  const [shift] = (await get(alice)).shifts;
  assert.equal(shift.state, 'running');
  assert.equal(shift.report, null);
  assert.equal((await (await ping(pulse)).json()).command, null);
});
