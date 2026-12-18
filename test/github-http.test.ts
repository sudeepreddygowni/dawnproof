import assert from 'node:assert/strict';
import test from 'node:test';
import { GitHubError, GitHubHttp, githubRetryAt } from '../src/github-http.js';

const now = Date.UTC(2026, 0, 2, 0, 0, 0, 750);
const reset = String(Math.floor(now / 1000) + 20);
const sha = 'a'.repeat(40);
const path = '/branches/main';
const tag = 'W/"private-validator"';
const zero = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset };
const deadline = (status: number, headers: HeadersInit) => githubRetryAt(new Response(null, { status, headers }), now);

test('quota seconds, HTTP-date, reset epoch and server clock use the later applicable deadline', () => {
  const date = new Date(now + 30_000).toUTCString();
  assert.equal(deadline(429, { 'Retry-After': '010' }), now + 10_000);
  assert.equal(deadline(403, zero), Number(reset) * 1000);
  assert.equal(deadline(403, { ...zero, date: new Date(now).toUTCString() }), Number(reset) * 1000);
  assert.equal(deadline(429, { ...zero, 'Retry-After': '3' }), Number(reset) * 1000);
  assert.equal(deadline(403, { ...zero, 'Retry-After': date }), Date.parse(date));
  assert.equal(deadline(503, { 'Retry-After': date, Date: new Date(now - 20_000).toUTCString() }), now + 50_000);
  assert.equal(deadline(403, { ...zero, 'x-ratelimit-remaining': '5', 'Retry-After': '3' }), now + 3000);
  for (const retry of ['', '0', '-9', '2.5', 'Jan 5', '1e6', 'Tue, 01 Jan 1990 01:02:03 GMT', '1, 2']) {
    assert.equal(deadline(429, { 'Retry-After': retry, 'X-RateLimit-Reset': '2e10' }), now + 60_000);
  }
  assert.equal(deadline(429, { 'retry-after': '9'.repeat(40) }), 8_640_000_000_000_000);
});

test('authorization failures are not throttles; inspect only bounded canonical 403 messages and never return them', async () => {
  const cases: [number, string, boolean][] = [
    [401, 'API rate limit exceeded for secret', false], [403, 'Resource not accessible by integration', false],
    [403, 'Access denied: see secondary rate limit docs', false], [403, 'API rate limit exceeded for secret', true],
    [403, 'You have exceeded a secondary rate limit. secret', true],
    [403, 'You have triggered an abuse detection mechanism. secret', true],
    [403, 'You have exceeded a secondary rate limit.' + 'x'.repeat(8192), false],
  ];
  for (const [status, message, throttled] of cases) {
    let calls = 0;
    const http = new GitHubHttp(undefined, async () => {
      calls++;
      return Response.json({ message, other: 'You have exceeded a secondary rate limit.' },
        { status, headers: { 'x-ratelimit-remaining': '12', 'x-ratelimit-reset': reset } });
    }, 1000, () => now);
    await assert.rejects(http.json(path), error => {
      assert.ok(error instanceof GitHubError);
      assert.equal(error.kind, throttled ? 'rate_limited' : 'denied');
      assert.equal(error.retryAt, throttled ? now + 60_000 : undefined);
      assert.doesNotMatch(JSON.stringify(error), /secret|secondary rate|integration/);
      return true;
    });
    assert.equal(calls, 1);
  }
});

test('a reset timestamp alone on a 403 is not proof; a confirmed primary limit does honor it', async () => {
  for (const limited of [true, false]) {
    const http = new GitHubHttp(undefined, async () => Response.json({ message: limited
      ? 'API rate limit exceeded for example' : 'Resource not accessible by integration' },
    { status: 403, headers: { 'x-ratelimit-reset': reset } }), 1000, () => now);
    await assert.rejects(http.json(path), limited ? { kind: 'rate_limited', retryAt: Number(reset) * 1000 }
      : { kind: 'denied', retryAt: undefined });
  }
});

test('last allowed response is usable; cooldown blocks the next read until the exact reset', async () => {
  let clock = now, calls = 0;
  const http = new GitHubHttp(undefined, async () => Response.json({ number: ++calls }, { headers: zero }), 1000, () => clock);
  assert.deepEqual(await http.json(path), { number: 1 });
  clock = Number(reset) * 1000 - 1;
  await assert.rejects(http.json(path), { kind: 'rate_limited', retryAt: clock + 1 });
  assert.equal(calls, 1);
  clock++;
  assert.deepEqual(await http.json(path), { number: 2 });
});

test('no transient retry or log redirect follows provider backoff; the deadline is not refunded', async () => {
  for (const status of [403, 429, 502, 503, 504]) {
    let calls = 0;
    const http = new GitHubHttp(undefined, async () => {
      calls++;
      return new Response('private', { status, headers: { 'Retry-After': '75' } });
    }, 1000, () => now);
    await assert.rejects(http.get('/actions/jobs/77/logs', true), { kind: 'rate_limited', retryAt: now + 75_000 });
    await assert.rejects(http.json(path), /rate_limited/);
    assert.equal(calls, 1);
  }
});

test('redirect and transient retry both consume budget and signed logs never carry validators or credentials', async () => {
  const log = '/actions/jobs/77/logs';
  const seen: Headers[] = [];
  const http = new GitHubHttp('mock-authorization', async (_, init) => {
    seen.push(new Headers(init?.headers));
    if (seen.length === 1) return new Response(null, { status: 502 });
    if (seen.length === 2) return Response.redirect('https://logs.blob.core.windows.net/job?sig=private');
    return Response.json({}, { headers: { etag: tag } });
  });
  await http.get(log, true);
  assert.equal(seen.length, 3);
  assert.equal(seen[2]?.has('authorization'), false);
  assert.equal(seen[2]?.has('if-none-match'), false);
  for (let i = 3; i < 40; i++) await http.json(path);
  await assert.rejects(http.get(log, true), /budget/);
  assert.equal(seen.length, 40);
});

test('only a matching JSON revision and exact request can revalidate; 304s consume all 40 reservations', async () => {
  const seen: (string | null)[] = [];
  const http = new GitHubHttp(undefined, async (_, init) => {
    const validator = new Headers(init?.headers).get('If-None-Match');
    seen.push(validator);
    return validator ? new Response(null, { status: 304, headers: { etag: tag } })
      : Response.json({ name: 'main' }, { headers: { etag: tag } });
  });
  const mutable = await http.json(path, sha) as { name: string };
  mutable.name = 'not-main';
  assert.deepEqual(await http.json(path, sha), { name: 'main' });
  await http.json(path, 'b'.repeat(40));
  await http.json('/branches/other', sha);
  await http.json(path);
  assert.deepEqual(seen, [null, tag, null, null, null]);
  for (let i = 5; i < 40; i++) await http.json(path, sha);
  await assert.rejects(http.json(path, sha), /budget/);
  assert.equal(seen.length, 40);
});

test('invalid/no-store validators, unsolicited or contradictory 304s and partial bodies cannot be used', async () => {
  const cases: HeadersInit[] = [{ etag: '*' }, { etag: 'garbage' }, { etag: '"one", "two"' },
    { etag: tag, 'cache-control': 'private, no-store' }, { etag: tag, vary: '*' }];
  for (const headers of cases) {
    let calls = 0;
    const http = new GitHubHttp(undefined, async () => ++calls === 1 ? Response.json({}, { headers })
      : new Response(null, { status: 304 }));
    await http.json(path, sha);
    await assert.rejects(http.json(path, sha), /invalid/);
  }
  for (const bad of [new Response(null, { status: 304, headers: { etag: '"different"' } }),
    Response.json({}, { status: 206 }), Response.json({}, { status: 403 }), new Response('bad JSON')]) {
    const replies = [Response.json({}, { headers: { etag: tag } }), bad, new Response(null, { status: 304 })];
    const http = new GitHubHttp(undefined, async () => replies.shift()!);
    await http.json(path, sha);
    await assert.rejects(http.json(path, sha), GitHubError);
    await assert.rejects(http.json(path, sha), /invalid/);
  }
});
