// Opt-in, disposable integration only. Never connect to an inherited endpoint or a pre-existing cluster.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setDefaultCACertificates } from 'node:tls';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import postgres from 'postgres';
import { bootstrap } from './activate.mjs';
import { transaction } from '../lib/database.ts';
import { snapshot } from '../lib/store.ts';
import { act } from '../lib/actions.ts';
import { dispatch } from '../lib/transport.ts';
import { startGitHub, finishGitHub, identify } from '../lib/identity.ts';
import { download } from '../lib/reports.ts';
import { POST as webhook } from '../app/api/github/webhook/route.ts';
import { GET as installed } from '../app/api/auth/installed/route.ts';
import { GET as authStart } from '../app/api/auth/start/route.ts';
import { GET as callback } from '../app/api/auth/callback/route.ts';
import { GET as workspace, POST as control } from '../app/api/control/route.ts';
import { POST as runnerRequest } from '../app/api/runner/route.ts';
import { POST as logout } from '../app/api/logout/route.ts';

const origin = 'https://control.example.invalid';

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolveClose) => server.close(resolveClose));
  return port;
}

async function start(t) {
  const bin = resolve(process.env.PG_TEST_BIN);
  const env = { PATH: process.env.PATH, LC_ALL: 'C' };
  process.env = { ...env, NODE_ENV: 'test' };
  const folder = mkdtempSync(join(tmpdir(), 'dp-'));
  const data = join(folder, 'db');
  const port = await freePort();
  const password = randomBytes(32).toString('hex');
  const root = randomBytes(32).toString('hex');
  const key = join(folder, 'key');
  const cert = join(folder, 'cert');
  let child;
  let sql;
  t.after(async () => {
    await sql?.end({ timeout: 1 });
    if (child?.pid && child.exitCode === null && !child.signalCode) {
      const exit = once(child, 'exit');
      child.kill('SIGINT');
      await exit;
    }
    rmSync(folder, { recursive: true, force: true });
  });
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1,DNS:localhost',
    ],
    { env, stdio: 'ignore' },
  );
  setDefaultCACertificates([readFileSync(cert, 'utf8')]);
  execFileSync(
    join(bin, 'initdb'),
    [
      '-D',
      data,
      '--no-locale',
      '-E',
      'UTF8',
      '-U',
      'tester',
      '-A',
      'scram-sha-256',
      '--pwfile=/dev/stdin',
    ],
    { input: root + '\n', env },
  );
  child = spawn(
    join(bin, 'postgres'),
    [
      '-D',
      data,
      '-h',
      '127.0.0.1',
      '-k',
      '',
      '-p',
      String(port),
      '-c',
      'ssl=on',
      '-c',
      `ssl_cert_file=${cert}`,
      '-c',
      `ssl_key_file=${key}`,
      '-c',
      'shared_buffers=16MB',
      '-c',
      'max_connections=12',
    ],
    { env, stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let ready = false;
  child.stderr.setEncoding('utf8').on('data', (s) => {
    if (s.includes('ready to accept connections')) ready = true;
    if (!ready && /FATAL|PANIC/.test(s)) console.error(s);
  });
  for (let i = 0; i < 150 && !ready && child.exitCode === null; i++) await wait(100);
  assert.ok(ready, 'Private PostgreSQL failed to start');
  sql = postgres({
    host: '127.0.0.1',
    port,
    user: 'tester',
    password: root,
    database: 'postgres',
    max: 1,
    ssl: { rejectUnauthorized: true },
    prepare: false,
    onnotice: () => {},
  });
  const [row] =
    await sql`SELECT current_setting('server_version') AS version, ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()`;
  assert.match(row.version, /^18\./);
  assert.equal(row.ssl, true);
  t.diagnostic(`PostgreSQL ${row.version}, local TLS, authenticated loopback`);
  await assert.rejects(
    sql.unsafe(readFileSync('migrations/003-authorization.sql', 'utf8')).simple(),
    { code: '42P01' },
  );
  await sql`ROLLBACK`;
  await assert.rejects(
    sql.begin(async (tx) => {
      await bootstrap(tx);
      throw new Error('simulated cutover failure');
    }),
    /simulated cutover failure/,
  );
  const [state] =
    await sql`SELECT NOT EXISTS(SELECT FROM pg_roles WHERE rolname='dawnproof_app') AS absent,NOT EXISTS(SELECT FROM pg_tables WHERE schemaname='public') AS empty`;
  assert.ok(state.absent && state.empty);
  await sql.begin(bootstrap);
  await assert.rejects(sql.begin(bootstrap), /precondition/);
  // Reproduce the pre-redirect failure on a cold connection, not merely by
  // changing a role underneath an already authenticated pool. Loopback only.
  Object.assign(process.env, {
    DATABASE_URL: `postgresql://dawnproof_app:${password}@127.0.0.1:${port}/postgres?sslmode=require&channel_binding=require`,
    DAWNPROOF_ORIGIN: origin,
    DAWNPROOF_GITHUB_CLIENT_ID: 'fixture',
    DAWNPROOF_GITHUB_CLIENT_SECRET: 'fixture-only',
    DAWNPROOF_GITHUB_APP_ID: '101',
    DAWNPROOF_GITHUB_APP_SLUG: 'fixture',
    DAWNPROOF_ALLOW_PAIRING: '0',
    DAWNPROOF_ALLOW_MONITORING: '0',
  });
  const initial = randomBytes(32).toString('hex');
  await sql.unsafe(`ALTER ROLE dawnproof_app PASSWORD '${initial}'`);
  await sql.unsafe(`ALTER ROLE dawnproof_app PASSWORD '${password}'`);
  const request = new Request(`${origin}/api/auth/start`);
  const blocked = await authStart(request);
  assert.equal(blocked.status, 503);
  assert.equal(blocked.headers.has('location'), false);
  assert.equal(blocked.headers.has('set-cookie'), false);
  assert.equal((await sql`SELECT count(*)::int AS count FROM sessions`)[0].count, 0);
  await sql`ALTER ROLE dawnproof_app LOGIN`;
  const enabled = await authStart(request);
  assert.equal(enabled.status, 303);
  assert.equal(new URL(enabled.headers.get('location')).origin, 'https://github.com');
  assert.equal((await sql`SELECT count(*)::int AS count FROM sessions WHERE owner='oauth'`)[0].count, 1);
  await sql`DELETE FROM sessions WHERE owner='oauth'`;
  t.diagnostic('Cold OAuth start: 503 with NOLOGIN and no challenge; 303 and one challenge after LOGIN');
  return sql;
}

const query = (text) => transaction((db) => db(text));
test('disposable PostgreSQL 18: migrations, runtime grants, rollback and workspace serialization', async (t) => {
  const sql = await start(t);
  const files = [
    '../../runs/stage-08/schema.sql',
    'migrations/002-activation.sql',
    'migrations/003-authorization.sql',
    'migrations/permissions.sql',
  ];
  const scripts = files.map((file) => readFileSync(file, 'utf8'));
  const tables = async () =>
    Array.from(
      await sql`SELECT tablename FROM pg_tables WHERE schemaname='public'`,
      (r) => r.tablename,
    );
  assert.equal((await tables()).length, 13);
  for (let round = 0; round < 2; round++)
    for (const script of scripts) await sql.unsafe(script).simple();
  assert.equal((await tables()).length, 13);
  assert.deepEqual(
    Array.from(
      await query('SELECT version FROM schema_migrations ORDER BY version'),
      (r) => r.version,
    ),
    [1, 2, 3],
  );
  // Exercise drift on the existing pooled session, not just at initial login.
  // These changes are restricted to the disposable loopback cluster above.
  for (const [drift, restore] of [
    ['ALTER ROLE dawnproof_app INHERIT', 'ALTER ROLE dawnproof_app NOINHERIT'],
    ['ALTER ROLE dawnproof_app NOLOGIN', 'ALTER ROLE dawnproof_app LOGIN'],
    [
      'GRANT CREATE ON SCHEMA public TO dawnproof_app',
      'REVOKE CREATE ON SCHEMA public FROM dawnproof_app',
    ],
    [
      'GRANT SELECT ON candidate_reviews TO dawnproof_app',
      'REVOKE SELECT ON candidate_reviews FROM dawnproof_app',
    ],
    ['GRANT UPDATE ON reports TO dawnproof_app', 'REVOKE UPDATE ON reports FROM dawnproof_app'],
  ]) {
    await sql.unsafe(drift);
    await assert.rejects(
      transaction(async () => assert.fail('Privileged session reached application code')),
      /Unsupported control schema or runtime role/,
    );
    await sql.unsafe(restore);
  }
  const indexes = await sql`SELECT indexname FROM pg_indexes WHERE schemaname='public'`;
  for (const name of [
    'commands_history',
    'access_installation',
    'history_command',
    'sessions_expiry',
  ])
    assert.ok(indexes.some((r) => r.indexname === name));
  for (const statement of [
    'CREATE TABLE forbidden(id text)',
    'UPDATE reports SET body=body',
    'DELETE FROM audit_events',
    'SELECT * FROM candidate_reviews',
    'DELETE FROM schema_migrations',
  ])
    await assert.rejects(query(statement), { code: '42501' });
  await assert.rejects(
    transaction(async (db) => {
      await db("INSERT INTO workspaces VALUES('rollback','rollback','{}')");
      throw new Error('cancelled');
    }),
    /cancelled/,
  );
  assert.equal((await query('SELECT id FROM workspaces')).length, 0);
  await controlChecks(t, sql);
});

async function controlChecks(t, sql) {
  const secret = randomBytes(32).toString('hex');
  process.env.DAWNPROOF_GITHUB_WEBHOOK_SECRET = secret;
  const target = {
    repository: 'acme/widgets',
    repositoryId: 42,
    workflowId: 123,
    branch: 'main',
    project: 'acme_widgets',
    organization: 'acme',
  };
  const repo = {
    id: 42,
    full_name: target.repository,
    private: false,
    visibility: 'public',
    owner: { id: 7 },
    default_branch: 'main',
  };
  let user = { id: 7, login: 'alice' };
  let selected = true;
  t.mock.method(globalThis, 'fetch', async (input) => {
    switch (new URL(input).pathname) {
      case '/login/oauth/access_token':
        return Response.json({ access_token: 'fixture-token', token_type: 'bearer', scope: '' });
      case '/user':
        return Response.json(user);
      case '/user/installations':
        return Response.json({
          installations: selected
            ? [{ id: 12, app_id: 101, repository_selection: 'selected', suspended_at: null }]
            : [],
        });
      case '/user/installations/12/repositories':
        return Response.json({ repositories: [repo] });
      case '/repos/acme/widgets':
        return Response.json(repo);
      case '/repos/acme/widgets/branches/main':
        return Response.json({ name: 'main', commit: { sha: 'a'.repeat(40) } });
      case '/repos/acme/widgets/branches':
        return Response.json([{ name: 'main' }, { name: 'release' }]);
      case '/repos/acme/widgets/actions/workflows':
        return Response.json({ workflows: [{ id: 123, name: 'CI', state: 'active' }] });
      case '/repos/acme/widgets/actions/runs':
        return Response.json({ workflow_runs: [] });
      case '/repos/acme/widgets/actions/workflows/123':
        return Response.json({ id: 123, state: 'active' });
      case '/api/components/show':
        return Response.json({
          component: {
            key: target.project,
            organization: 'acme',
            visibility: 'public',
            qualifier: 'TRK',
          },
        });
      default:
        assert.fail('No external provider access');
    }
  });
  const cookie = (r) => r.headers.getSetCookie()[0].split(';')[0];
  async function login() {
    const first = await startGitHub(new Request(origin + '/api/auth/start'));
    const state = new URL(first.headers.get('location')).searchParams.get('state');
    const request = new Request(`${origin}/api/auth/callback?code=fixture&state=${state}`, {
      headers: { host: new URL(origin).host, cookie: cookie(first) },
    });
    const result = await finishGitHub(request);
    await assert.rejects(finishGitHub(request), { status: 403 });
    return identify(cookie(result));
  }
  const signIn = await authStart(new Request(`${origin}/api/auth/start`));
  const state = new URL(signIn.headers.get('location')).searchParams.get('state');
  const host = new URL(origin).host;
  const exchange = new Request(`${origin}/api/auth/callback?code=fixture&state=${state}`, {
    headers: { host, cookie: cookie(signIn) },
  });
  const session = await callback(exchange);
  assert.equal(session.headers.get('location'), `${origin}/console`);
  assert.equal((await callback(exchange)).headers.get('location'), '/login?error=auth');
  const headers = { host, origin, cookie: cookie(session), 'content-type': 'application/json' };
  const read = () => workspace(new Request(`${origin}/api/control`, { headers }));
  const post = (path, body) => new Request(origin + path, { method: 'POST', headers, body: JSON.stringify(body) });
  const submit = (body) => control(post('/api/control', body));
  const before = await (await read()).json();
  assert.equal(before.pairingEnabled, false);
  assert.equal(before.monitoringEnabled, false);
  assert.equal(before.access[0].repositoryId, target.repositoryId);
  const found = await submit({ action: 'discover', repositoryId: target.repositoryId, branch: 'main' });
  assert.equal(found.status, 200);
  const { discovery } = await found.json();
  assert.deepEqual(discovery.branches, ['main', 'release']);
  assert.equal(discovery.workflows[0].id, target.workflowId);
  assert.equal((await submit({ action: 'connect', target })).status, 200);
  const pairOnly = { action: 'pair', name: 'Pairing only' };
  assert.equal((await submit(pairOnly)).status, 403);
  process.env.DAWNPROOF_ALLOW_PAIRING = '1';
  const issued = await submit(pairOnly);
  assert.equal(issued.status, 200);
  const registration = { action: 'pair', synthetic: false, code: (await issued.json()).code };
  const message = (body, bearer) => runnerRequest(new Request(`${origin}/api/runner`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(bearer && { authorization: `Bearer ${bearer}` }) },
    body: JSON.stringify(body),
  }));
  const enrolled = await message(registration);
  assert.equal(enrolled.status, 200);
  const idle = await enrolled.json();
  assert.equal(idle.workspace, before.workspace);
  assert.equal((await message(registration)).status, 401);
  const beat = await message({
    action: 'heartbeat', active: null, version: '0.1.0', synthetic: false,
    capabilities: { monitoring: false, scheduling: false, omega: true, github: false,
      sonar: false, repair: false, tirion: false, containment: false },
  }, idle.credential);
  assert.equal(beat.status, 200);
  assert.deepEqual(await beat.json(), { command: null });
  const after = await (await read()).json();
  assert.equal(after.runners[0].id, idle.runner);
  assert.equal(after.runners[0].status, 'degraded');
  assert.equal(after.shifts.length, 0);
  assert.equal((await submit({ action: 'revoke', runner: idle.runner })).status, 200);
  assert.equal((await logout(post('/api/logout', {}))).status, 200);
  assert.equal((await read()).status, 401);
  const firstIdentity = await login();
  assert.deepEqual((await snapshot(firstIdentity)).repositories, [target]);
  t.diagnostic('Route handlers: mock OAuth, replay rejected, public selection persisted, idle pairing gated, logout invalidated');
  process.env.DAWNPROOF_ALLOW_MONITORING = '1';
  async function refresh(owner) {
    const current = await startGitHub(new Request(origin + '/api/auth/start'));
    const state = new URL(current.headers.get('location')).searchParams.get('state');
    const host = new URL(origin).host;
    const signed = await finishGitHub(
      new Request(`${origin}/api/auth/callback?code=fixture&state=${state}`, {
        headers: { host, cookie: cookie(current) },
      }),
    );
    const initial = cookie(signed);
    const redirect = await installed(
      new Request(`${origin}/api/auth/installed?installation_id=999&next=https://other.invalid`, {
        headers: { host, cookie: initial },
      }),
    );
    const next = new URL(redirect.headers.get('location')).searchParams.get('state');
    user = owner;
    const result = await finishGitHub(
      new Request(`${origin}/api/auth/callback?code=fixture&state=${next}`, {
        headers: { host, cookie: `${initial}; ${cookie(redirect)}` },
      }),
    );
    assert.equal(result.headers.get('location'), `${origin}/console#/connections`);
    return identify(cookie(result));
  }
  await assert.rejects(refresh({ id: 8, login: 'bob' }), { status: 403 });
  user = { id: 7, login: 'alice' };
  const alice = await refresh(user);
  assert.equal(alice.access[0].installation, 12);
  await assert.rejects(snapshot(firstIdentity), { status: 401 });
  user = { id: 8, login: 'bob' };
  const bob = await login();
  assert.equal(bob.access.length, 0);
  await assert.rejects(act(bob, { action: 'connect', target }), { status: 403 });
  // The route already saved this connection. A fresh sign-in must retain it
  // without forcing a second provider check inside the 15-second cooldown.
  assert.deepEqual((await snapshot(alice)).repositories, [target]);
  const { code } = await act(alice, { action: 'pair', name: 'DB test' });
  const pair = () => dispatch(null, { action: 'pair', code, synthetic: false });
  const pairs = await Promise.allSettled([pair(), pair()]);
  assert.equal(pairs.filter((r) => r.status === 'fulfilled').length, 1);
  const { runner, credential } = pairs.find((r) => r.status === 'fulfilled').value;
  const send = (body) => dispatch(`Bearer ${credential}`, body);
  const pulse = {
    action: 'heartbeat',
    active: null,
    version: '0.1.0',
    synthetic: false,
    capabilities: {
      monitoring: true,
      scheduling: true,
      omega: true,
      github: false,
      sonar: false,
      repair: false,
      tirion: false,
      containment: false,
    },
  };
  await send(pulse);
  const start = Date.now();
  const limits = { zone: 'UTC', apiRequests: 90, intervalMs: 60000, incidents: 10 };
  const action = {
    action: 'start',
    target,
    key: randomUUID(),
    runner,
    name: 'Test',
    repositoryId: 42,
    policy: 'monitor',
    start,
    end: start + 300000,
    limits,
  };
  const ids = await Promise.all(Array.from({ length: 8 }, () => act(alice, action)));
  const { id } = ids[0];
  assert.ok(ids.every((r) => r.id === id));
  const results = await Promise.all(Array.from({ length: 12 }, () => send(pulse)));
  const claims = results.map((r) => r.command).filter(Boolean);
  assert.equal(claims.length, 1);
  const [command] = claims;
  const { lease } = command;
  await send({ action: 'ack', id, lease });
  await assert.rejects(send({ action: 'ack', id, lease }), { status: 409 });
  // Isolated database test input only: adapt a recorded public schema fixture, never upload it.
  const report = JSON.parse(readFileSync('lib/snapshots/preflight.json', 'utf8'));
  const iso = (ms) => new Date(ms).toISOString();
  report.repository = target.repository;
  Object.assign(report.config, {
    zone: 'UTC',
    intervalMs: 60000,
    start: iso(command.start),
    end: iso(command.end),
  });
  report.config.limits.incidents = 10;
  Object.assign(report.run, {
    id,
    started: iso(command.start),
    finished: iso(command.start + 1),
    elapsedMs: 1,
  });
  for (const poll of report.observations) {
    if (poll.ci) poll.ci.workflow = 123;
    if (poll.sonar) poll.sonar.project = target.project;
  }
  const finish = () => send({ action: 'finish', id, lease, report });
  await Promise.all([finish(), finish()]);
  assert.equal((await sql`SELECT command FROM reports`).length, 1);
  assert.equal((await sql`SELECT command FROM incident_history`).length, 2);
  assert.equal((await snapshot(alice)).incidents.length, 2);
  assert.equal((await snapshot(bob)).shifts.length, 0);
  await assert.rejects(act(bob, { action: 'revoke', runner }), { status: 404 });
  for (const format of ['markdown', 'json']) {
    await assert.rejects(download(bob, id, format), { status: 404 });
    assert.ok((await (await download(alice, id, format)).text()).includes(id));
  }
  const grant = await sql`SELECT installation,revoked_at FROM repository_access`;
  assert.equal(grant.length, 1);
  assert.equal(Number(grant[0].installation), 12);
  assert.equal(grant[0].revoked_at, null);
  const scheduled = await act(alice, {
    ...action,
    action: 'schedule',
    start: action.end,
    end: action.end + 60000,
    key: randomUUID(),
  });
  selected = false;
  user = { id: 7, login: 'alice' };
  const refreshed = await login();
  assert.equal(refreshed.access.length, 0);
  assert.ok((await sql`SELECT revoked_at FROM repository_access`)[0].revoked_at);
  await assert.rejects(snapshot(alice), { status: 401 });
  const persisted = await snapshot(refreshed);
  assert.equal(persisted.shifts.find((s) => s.id === scheduled.id).state, 'cancelled');
  assert.equal(persisted.shifts.find((s) => s.id === id).report.run.id, id);
  await assert.rejects(act(refreshed, { ...action, key: randomUUID() }), { status: 403 });
  selected = true;
  const restored = await login();
  const run = await act(restored, { ...action, key: randomUUID() });
  const claimed = (await send(pulse)).command;
  assert.equal(claimed.id, run.id);
  await send({ action: 'ack', id: run.id, lease: claimed.lease });
  async function deliver(repositoryId, valid = true) {
    const body = JSON.stringify({
      action: 'removed',
      installation: { id: 12, app_id: 101 },
      repositories_removed: [{ id: repositoryId }],
    });
    const signature = createHmac('sha256', secret)
      .update(valid ? body : 'altered')
      .digest('hex');
    return webhook(
      new Request(origin + '/api/github/webhook', {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': `sha256=${signature}`,
          'x-github-event': 'installation_repositories',
        },
      }),
    );
  }
  assert.equal((await deliver(42, false)).status, 403);
  assert.equal((await deliver(43)).status, 200);
  assert.equal((await snapshot(restored)).shifts[0].state, 'running');
  assert.equal((await deliver(42)).status, 200);
  await assert.rejects(snapshot(restored), { status: 401 });
  assert.equal(
    (await send({ ...pulse, active: { id: run.id, lease: claimed.lease, stage: 'running' } })).stop,
    true,
  );
  const reconnected = await login();
  assert.equal((await deliver(42)).status, 200);
  assert.equal((await snapshot(reconnected)).shifts[0].state, 'stopping');
  assert.equal((await sql`SELECT id FROM audit_events WHERE kind='github_revocation'`).length, 1);
  assert.equal((await snapshot(bob)).shifts.length, 0);
  t.diagnostic(
    'Mock OAuth + real PG transactions: two identities, eight duplicate submits, twelve claims, one ACK, one report, two incidents',
  );
}
