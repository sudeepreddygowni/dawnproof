import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { continuousBriefing, exportNight, monitoringWindow } from '../src/continuous.js';
import { hash } from '../src/fixture.js';
import { report } from '../src/reporter.js';
import { schedule } from '../src/scheduler.js';
import { deliverSlack, matchesSlackPin, slackPayload, testSlack } from '../src/slack.js';
import { stateDirectory } from '../src/state-path.js';
import { observations, start, transport, window } from './night-fixtures.js';
import { workspace } from './support.js';

const url = ['https://hooks.slack.com/services', 'T00000000', 'B00000000', 'X'.repeat(24)].join('/');
const approved = (destination = url) => ({ DAWNPROOF_SLACK_APPROVED_RUN_ID: 'daybreak-test',
  DAWNPROOF_SLACK_DESTINATION_SHA256: hash(destination), DAWNPROOF_SLACK_WEBHOOK_URL: destination });

async function fixture(t: TestContext) {
  const { namespace } = workspace(t);
  const config = monitoringWindow(['daybreak-test', window.start, '2026-12-20T23:05:00+05:30', '5'], start);
  let wall = start;
  const night = await schedule(config, { namespace, drive: 'window', now: () => wall, monotonic: () => wall - start,
    async pause(ms) { wall += ms; }, sources: observations(), transport });
  const data = report(night);
  exportNight(data, namespace);
  const dir = join(stateDirectory(namespace), `report-${config.id}`);
  const receipts = `${dir}.slack`;
  const read = (name: string) => JSON.parse(readFileSync(join(receipts, `${name}.json`), 'utf8'));
  return { data, dir, receipts, read, send: () => deliverSlack(data, dir) };
}

// No real requests, even if the environment inherited a configured webhook.
test.beforeEach(() => {
  for (const key of Object.keys(approved())) delete process.env[key];
  delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
});

test('continuous CLI finalizes before notifying, keeps a failed delivery separate and replays without posting', async t => {
  const { namespace } = workspace(t);
  const dir = join(stateDirectory(namespace), 'report-daybreak-test');
  const args = ['daybreak-test', window.start, '2026-12-20T23:05:00+05:30', '5'];
  let wall = start;
  const run = () => continuousBriefing(args, { namespace, sources: observations(), transport,
    now: () => wall, monotonic: () => wall - start, async pause(ms) { wall += ms; } });
  Object.assign(process.env, approved());
  const post = t.mock.method(globalThis, 'fetch', async () => {
    assert.equal(readdirSync(dir).length, 5);
    return new Response('bad', { status: 403 });
  });
  const summary = await run();
  assert.equal(summary.slack, 'rejected');
  assert.equal(summary.run.status, 'review_required');
  assert.equal(summary.run.stoppedBy, 'window');
  assert.equal(summary.activity.completed, 1);
  assert.deepEqual(await run(), summary);
  assert.equal(post.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(summary), /hooks\.slack|XXXX/);
});

test('Daybreak is deterministic, accessible, bounded and projects facts instead of prose or untrusted links', async t => {
  const { data } = await fixture(t);
  const payload = slackPayload(data);
  assert.deepEqual(slackPayload(structuredClone(data)), payload);
  assert.equal(payload.text, payload.blocks.map(b => b.text.text).join('\n'));
  assert.match(payload.text, /Synthetic, mixed or unconfirmed/);
  assert.match(payload.text, /CI: unconfirmed. SonarQube: unconfirmed/);
  assert.match(payload.text, /Coverage: unknown/);
  assert.match(payload.text, /Read-only monitor .*elapsed 300000 ms/);
  assert.match(payload.text, /policy routes 1, model diagnoses 0/);
  assert.doesNotMatch(payload.text, /https:/);
  for (const word of ['Scorecard', 'Watchtower', 'Diagnostician', 'Tirion', 'Verifier', 'Reporter', 'Omega',
    'What went wrong', 'Morning priorities', '/incidents/']) assert.ok(payload.text.includes(word));
  const injected = '<!channel> @here <https://evil.invalid|click> ghp_notreal /Users/person';
  data.handover.claims[0]!.text = injected;
  data.handover.agents[0]!.summary = injected;
  data.queue[0]!.action = injected;
  Object.assign(data.incidents[0]!, { title: injected, action: injected, reference: injected });
  data.tirion.session = injected;
  data.repository = injected;
  data.queue = Array(100).fill(data.queue[0]);
  const crowded = slackPayload(data);
  assert.doesNotMatch(JSON.stringify(crowded), /channel|@here|evil|ghp_|Users/);
  assert.match(crowded.text, /97 more/);
  assert.ok(crowded.blocks.length <= 50 && crowded.text.length <= 4000);
  assert.ok(crowded.blocks.every(b => b.text.text.length <= 3000));
});

test('configuration test has a distinct consent scope and one durable claim, never a shift report', async t => {
  const dir = stateDirectory(workspace(t).namespace);
  const post = t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    assert.match(String(init?.body), /Configuration test only/);
    assert.doesNotMatch(String(init?.body), /hooks\.slack|XXXX|incidents/);
    return new Response('ok');
  });
  assert.equal(matchesSlackPin(), false);
  Object.assign(process.env, approved());
  assert.equal(matchesSlackPin(), true);
  process.env.DAWNPROOF_SLACK_DESTINATION_SHA256 = hash('unrelated');
  assert.equal(matchesSlackPin(), false);
  Object.assign(process.env, approved());
  assert.equal((await testSlack(dir)).state, 'blocked');
  assert.deepEqual(readdirSync(dir), []);
  assert.equal(post.mock.callCount(), 0);
  process.env.DAWNPROOF_SLACK_APPROVED_RUN_ID = 'final-dawn-slack-test';
  assert.equal((await testSlack(dir)).state, 'delivered');
  assert.equal((await testSlack(dir)).state, 'delivered');
  assert.equal(post.mock.callCount(), 1);
});

test('only public evidence on the known target gets links; latest failed binding stays visible', async t => {
  const { data } = await fixture(t);
  // Synthetic rendering exercise, not an exported or posted observation.
  data.run.provenance = 'read_only_monitoring';
  data.handover.evidence = 'public observations · no unattended attestation';
  const latest = data.observations.at(-1)!;
  Object.assign(latest.binding, { ci: 'failed', sonar: 'failed' });
  const linked = slackPayload(data);
  assert.match(linked.text, /CI failed; quality gate failed/);
  assert.match(linked.text, /https:\/\/github.com\/sudeepreddygowni\/dawnproof\/actions\/runs\/91\/attempts\/1/);
  assert.match(linked.text, /https:\/\/sonarcloud.io\/dashboard\?id=sudeepreddygowni_dawnproof/);
  assert.equal(linked.blocks.at(-1)?.text.type, 'mrkdwn');
  data.repository = 'other/project';
  assert.doesNotMatch(JSON.stringify(slackPayload(data)), /https:/);
});

test('no request or reservation without exact opt-in, endpoint, private directory and intact final bytes', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', transport);
  const { dir, data, send } = await fixture(t);
  assert.deepEqual(await send(), { state: 'disabled' });
  const blocked = async () => assert.deepEqual(await send(), { state: 'blocked' });
  process.env.DAWNPROOF_SLACK_WEBHOOK_URL = url;
  await blocked();
  Object.assign(process.env, approved(), { DAWNPROOF_SLACK_APPROVED_RUN_ID: 'another' });
  await blocked();
  Object.assign(process.env, approved(), { DAWNPROOF_SLACK_DESTINATION_SHA256: hash('other') });
  await blocked();
  for (const invalid of [url.replace('https:', 'http:'), url.replace('.com', '.com.evil.invalid'),
    url.replace('.com', '.com:443'), url.replace('hooks', 'user@hooks'), `${url}?q=1`, `${url}#x`, `${url}\n`,
    url.replace('/services/', '/evil/../services/'), url.replace('T00000000', '%5400000000')]) {
    Object.assign(process.env, approved(invalid));
    await blocked();
  }
  Object.assign(process.env, approved());
  chmodSync(dir, 0o755);
  await blocked();
  chmodSync(dir, 0o700);
  data.activity.completed++;
  await blocked();
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(statSync(`${dir}.slack`, { throwIfNoEntry: false }), undefined);
});

test('reservation and attempt precede the single POST; active, delivered and destination-changed replays do not post', async t => {
  const { dir, data, receipts, read, send } = await fixture(t);
  const before = readdirSync(dir).map(name => hash(readFileSync(join(dir, name), 'utf8')));
  Object.assign(process.env, approved());
  let prior: string[] = [];
  const post = t.mock.method(globalThis, 'fetch', async () => {
    prior = readdirSync(receipts).sort();
    return new Response('ok\n');
  });
  const pending = send();
  assert.deepEqual(await send(), { state: 'ambiguous' });
  assert.deepEqual(await pending, { state: 'delivered' });
  assert.deepEqual(prior, ['attempt.json', 'reservation.json']);
  const [destination, init] = post.mock.calls[0]!.arguments;
  assert.equal(destination, url);
  assert.equal(init?.method, 'POST');
  assert.equal(init?.redirect, 'manual');
  assert.equal(init?.credentials, 'omit');
  assert.ok(init?.signal instanceof AbortSignal);
  assert.equal(init?.body, JSON.stringify(slackPayload(data)));
  assert.equal(read('reservation').destinationSha256, hash(url));
  assert.equal(read('attempt').payloadSha256, hash(String(init?.body)));
  assert.equal(read('result').reportId, data.handover.id);
  assert.equal(read('result').status, 200);
  assert.ok(Number.isFinite(Date.parse(read('result').responseAt)));
  assert.equal(statSync(receipts).mode & 0o777, 0o700);
  for (const name of readdirSync(receipts)) {
    assert.equal(statSync(join(receipts, name)).mode & 0o777, 0o600);
    assert.doesNotMatch(readFileSync(join(receipts, name), 'utf8'), /hooks\.slack|XXXX|Daybreak/);
  }
  assert.deepEqual(await send(), { state: 'delivered' });
  Object.assign(process.env, approved(url.replaceAll('X', 'Z')));
  assert.deepEqual(await send(), { state: 'ambiguous' });
  Object.assign(process.env, approved());
  writeFileSync(join(receipts, 'result.json'), '{');
  assert.deepEqual(await send(), { state: 'ambiguous' });
  assert.equal(post.mock.callCount(), 1);
  assert.deepEqual(readdirSync(dir).map(name => hash(readFileSync(join(dir, name), 'utf8'))), before);
});

test('HTTP errors, redirects, invalid acknowledgements and lost responses are redacted and never retried', async t => {
  Object.assign(process.env, approved());
  const statuses = [403, 429, 302, 503, 200, null];
  const post = t.mock.method(globalThis, 'fetch', async () => {
    const status = statuses.shift();
    if (!status) throw new Error(`private ${url}`);
    return new Response(`private ${url}`, { status, headers: { location: 'https://evil.invalid/' } });
  });
  for (const status of [...statuses]) {
    const { send, read, dir } = await fixture(t);
    const state = status === 403 || status === 429 ? 'rejected' : 'ambiguous';
    assert.deepEqual(await send(), { state });
    assert.deepEqual(await send(), { state });
    const result = read('result');
    assert.equal(result.state, state);
    assert.equal(result.status, status);
    assert.equal(result.responseAt === null, status === null);
    assert.doesNotMatch(JSON.stringify(result), /private|evil|hooks\.slack/);
    assert.equal(readdirSync(dir).length, 5);
  }
  assert.equal(post.mock.callCount(), 6);
});

test('unsafe sidecar or empty exclusive claim cannot authorize a request', async t => {
  const post = t.mock.method(globalThis, 'fetch', transport);
  Object.assign(process.env, approved());
  const linked = await fixture(t);
  symlinkSync(linked.dir, linked.receipts);
  assert.deepEqual(await linked.send(), { state: 'ambiguous' });
  const { receipts, send } = await fixture(t);
  mkdirSync(receipts, { mode: 0o700 });
  assert.deepEqual(await send(), { state: 'ambiguous' });
  assert.equal(post.mock.callCount(), 0);
});

test('SIGKILL inside synthetic transport leaves durable intent; replay cannot send again or lose report', async t => {
  const { dir, receipts, send, data } = await fixture(t);
  const child = fork(new URL('./slack-child.js', import.meta.url), [dir], { env: approved(), execArgv: [], timeout: 20_000 });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
  assert.deepEqual(readdirSync(receipts).sort(), ['attempt.json', 'reservation.json']);
  const post = t.mock.method(globalThis, 'fetch', transport);
  Object.assign(process.env, approved());
  assert.deepEqual(await send(), { state: 'ambiguous' });
  assert.equal(post.mock.callCount(), 0);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'morning-report.json'), 'utf8')), data);
});
