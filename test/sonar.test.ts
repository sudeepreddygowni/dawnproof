import assert from 'node:assert/strict';
import test from 'node:test';
import { collectPublicSonar, collectSonar } from '../src/sonar.js';

const project = 'sudeepreddygowni_dawnproof';
const organization = 'sudeepreddygowni';
const sha = 'a'.repeat(40);
const scan = { key: 'scan-1', revision: sha, date: '2026-01-01T12:12:12+0000' };
const finding = { key: 'issue-1', project, organization, rule: 'typescript:S123', status: 'OPEN',
  severity: 'MAJOR', type: 'BUG', component: `${project}:src/file.ts`, line: 10,
  message: 'arbitrary hostile text', author: 'personal@example.test' };
const component = { key: project, qualifier: 'TRK', measures: [
  { metric: 'ncloc', value: '123' }, { metric: 'coverage', value: '0.0' }] };
const analyses = (entry: unknown = scan) => ({ paging: { pageIndex: 1, pageSize: 1, total: entry ? 1 : 0 },
  analyses: entry ? [entry] : [] });
const page = (issues: unknown[], total = issues.length, pageIndex = 1) =>
  ({ paging: { pageIndex, pageSize: 50, total }, issues });
const gate = (status: string) => ({ projectStatus: { status } });
const task = (status: string, analysisId = scan.key) =>
  ({ task: { id: 'task-1', componentKey: project, type: 'REPORT', status, analysisId } });

// In-memory responses only. Record calls outside the collector, which intentionally
// suppresses transport errors (including assertion failures inside an injected fetch).
function mock(...values: unknown[]) {
  const calls: { url: URL; init: RequestInit | undefined }[] = [];
  const send: typeof fetch = async (input, init) => {
    calls.push({ url: new URL(String(input)), init });
    const value = values.shift();
    return value instanceof Response ? value : Response.json(value);
  };
  return { send, calls };
}
const collect = (...values: unknown[]) => collectSonar('main', sha, mock(...values).send);

test('an absent public mapping is unavailable without a request; partial mappings are invalid', async () => {
  const { send, calls } = mock();
  const unmapped = { branch: 'main', project: '', organization: '' };
  const result = await collectPublicSonar(unmapped, sha, send);
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'not_configured');
  assert.equal(result.analyzedAt, null);
  assert.deepEqual(result.metrics, {});
  assert.deepEqual(result.issues, []);
  for (const patch of [{ project }, { organization }, { project: '123', organization }, { branch: '../main' }]) {
    assert.equal((await collectPublicSonar({ ...unmapped, ...patch }, sha, send)).reason, 'invalid_target');
  }
  assert.equal(calls.length, 0);
});

test('Sonar uses a fixed origin, exact analysis ID, explicit branch and complete pages with no free text', async t => {
  const old = process.env.SONAR_TOKEN;
  t.after(() => { if (old === undefined) delete process.env.SONAR_TOKEN; else process.env.SONAR_TOKEN = old; });
  process.env.SONAR_TOKEN = 'mock-token-only';
  const { send, calls } = mock(analyses(), gate('OK'), { component }, page([finding]), analyses());
  const result = await collectSonar('feature/test', sha, send);
  assert.equal(result.status, 'passed');
  assert.equal(result.sha, sha);
  assert.equal(result.analysisId, scan.key);
  assert.equal(result.analyzedAt, '2026-01-01T12:12:12.000Z');
  assert.deepEqual(result.metrics, { ncloc: 123, coverage: 0 });
  assert.deepEqual(result.issues, [{ key: 'issue-1', rule: 'typescript:S123', severity: 'MAJOR', type: 'BUG',
    line: 10, path: 'src/file.ts' }]);
  assert.doesNotMatch(JSON.stringify(result), /hostile|personal|mock-token/);
  assert.deepEqual(calls.map(({ url }) => url.pathname), ['/api/project_analyses/search', '/api/qualitygates/project_status',
    '/api/measures/component', '/api/issues/search', '/api/project_analyses/search']);
  for (const { url, init } of calls) {
    assert.equal(url.origin, 'https://sonarcloud.io');
    assert.doesNotMatch(url.href, /mock-token|pullRequest/);
    assert.equal(init?.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer mock-token-only');
    assert.ok(init.signal);
    if (url.pathname.includes('qualitygates')) {
      assert.deepEqual([...url.searchParams], [['analysisId', scan.key]]);
    } else {
      assert.equal(url.searchParams.get('branch'), 'feature/test');
      assert.ok([...url.searchParams.values()].includes(project));
    }
  }
  assert.equal(calls[3]?.url.searchParams.get('resolved'), 'false');
  const reflected = await collect(analyses({ ...scan, key: 'mock-token-only' }));
  assert.doesNotMatch(JSON.stringify(reflected), /mock-token/);
  assert.equal(reflected.status, 'unavailable');
  delete process.env.SONAR_TOKEN;
  const anonymous = mock(Response.redirect('https://example.test/private'));
  assert.equal((await collectSonar('main', sha, anonymous.send)).status, 'unavailable');
  assert.equal(anonymous.calls.length, 1);
  assert.equal(new Headers(anonymous.calls[0]?.init?.headers).has('authorization'), false);
});

test('Sonar only accepts a usable positive gate; missing coverage remains unknown, not zero', async () => {
  for (const [status, expected] of [['ERROR', 'failed'], ['NONE', 'unavailable'], ['WARN', 'unavailable']] as const) {
    const result = await collect(analyses(), gate(status), { component: { ...component,
      measures: [{ metric: 'ncloc', value: '52' }] } }, page([]), analyses());
    assert.equal(result.status, expected);
    assert.equal(result.gate, status);
    assert.equal(result.metrics.coverage, undefined);
  }
  for (const measures of [[], [{ metric: 'ncloc', value: '0' }], [{ metric: 'coverage', value: '101' }],
    [{ metric: 'ncloc', value: '-5' }], [...component.measures, ...component.measures]]) {
    const result = await collect(analyses(), gate('OK'), { component: { ...component, measures } }, page([]), analyses());
    assert.equal(result.status, 'unavailable');
  }
  for (const value of [null, {}, gate('UNKNOWN'), { ...gate('OK'), analysisId: 'wrong' },
    { projectStatus: { status: 'OK', conditions: [{ status: 'ERROR' }] } }, { ...gate('OK'), branch: 'wrong' }]) {
    assert.equal((await collect(analyses(), value)).status, 'unavailable');
  }
});

test('analysis conditions retain only bounded numeric evidence and reject inconsistent green gates', async () => {
  const condition = { status: 'OK', metricKey: 'new_security_rating', actualValue: '1.0', comparator: 'GT', errorThreshold: '1' };
  const read = (conditions: unknown[], status = 'OK') => collect(analyses(), { projectStatus: { status, conditions } },
    { component: { ...component, measures: [...component.measures, { metric: 'security_rating', value: '1.0' }] } }, page([]), analyses());
  const green = await read([{ ...condition, message: 'untrusted' }, { ...condition, metricKey: 'custom' }]);
  assert.deepEqual(green.conditions, [condition]);
  assert.equal(green.metrics.security_rating, 1);
  for (const bad of [[condition, condition], [{ ...condition, actualValue: '2' }], [{ ...condition, actualValue: '1e9' }],
    [{ ...condition, analysisId: 'other' }], [{ ...condition, comparator: 'EQ' }]]) {
    assert.equal((await read(bad)).status, 'unavailable');
  }
  const failed = { ...condition, status: 'ERROR', actualValue: '3' };
  assert.deepEqual((await read([failed], 'ERROR')).conditions, [failed]);
});

test('Sonar rejects stale or ambiguous revisions, task confusion and supersession even on identical SHA', async () => {
  const { calls, send } = mock();
  for (const branch of ['../main', 'a//b', 'main?pullRequest=4', '.hidden', 'main/', 'x/.refs', 'x.lock/y',
    'feature/ghp_example', 'feature/github_pat_example', `x/${'a'.repeat(32)}`]) {
    assert.equal((await collectSonar(branch, sha, send)).reason, 'invalid_target');
  }
  assert.equal((await collectSonar('main', 'short', send)).reason, 'invalid_target');
  assert.equal(calls.length, 0);
  assert.equal((await collect(analyses(null))).status, 'pending');
  const old = await collect(analyses({ ...scan, revision: 'b'.repeat(40) }));
  assert.equal(old.status, 'stale');
  assert.equal(old.sha, 'b'.repeat(40));
  for (const changes of [{ revision: undefined }, { projectKey: 'wrong' }, { branch: 'other' }, { pullRequest: '5' },
    { revision: 'malformed' }, { date: 'tomorrow' }, { key: '../branch' }]) {
    assert.equal((await collect(analyses({ ...scan, ...changes }))).status, 'unavailable');
  }
  for (const final of [null, { ...scan, key: 'scan-2' }, { ...scan, revision: 'c'.repeat(40) },
    { ...scan, date: '2026-01-01T12:12:13Z' }, { ...scan, revision: null }]) {
    const result = await collect(analyses(), gate('OK'), { component }, page([finding]), analyses(final));
    assert.equal(result.reason, 'analysis_changed');
    assert.equal(result.status, 'stale');
    assert.equal(result.gate, null);
    assert.deepEqual(result.metrics, {});
    assert.deepEqual(result.issues, []);
  }
  assert.equal((await collect(analyses(), gate('OK'), { component: { ...component, key: 'other' } })).reason, 'identity_mismatch');
});

test('candidate branches require explicit scope on both scans and any successful compute task', async () => {
  const branch = `dawnproof/candidate-${'1'.repeat(24)}`;
  const scoped = analyses({ ...scan, branch });
  const replies = [scoped, gate('OK'), { component }, page([]), scoped];
  const { send, calls } = mock(...replies);
  const result = await collectSonar(branch, sha, send);
  assert.equal(result.status, 'passed');
  assert.equal(result.branch, branch);
  assert.equal(calls[1]?.url.searchParams.get('analysisId'), scan.key);
  assert.ok(calls.filter((_, i) => i !== 1).every(c => c.url.searchParams.get('branch') === branch));
  for (const index of [0, 4]) {
    for (const replacement of [analyses(), analyses({ ...scan, branch: 'main' }), analyses({ ...scan, branch, pullRequest: '1' })]) {
      const rejected = await collectSonar(branch, sha, mock(...replies.with(index, replacement)).send);
      assert.equal(rejected.status, 'unavailable');
      assert.equal(rejected.gate, null);
    }
  }
  const unscoped = await collectSonar(branch, sha, mock(task('SUCCESS'), ...replies).send, 'task-1');
  assert.equal(unscoped.reason, 'candidate_branch_unconfirmed');
});

test('Sonar checks conflicting identity echoes throughout an otherwise complete green snapshot', async () => {
  const identity = { projectKey: project, organization, branch: 'main', analysisId: scan.key, revision: sha };
  const payloads = [analyses(), gate('OK'), { component }, page([finding]), analyses()];
  const full = await collect(...payloads.map(value => ({ ...value, ...identity })));
  assert.equal(full.status, 'passed');
  for (const change of [{ analysisId: 'other' }, { revision: 'b'.repeat(40) }, { sha: 'b'.repeat(40) },
    { projectKey: 'elsewhere' }, { organization: 'other' }, { branch: 'other' }, { branchType: 'PULL_REQUEST' },
    { pullRequest: '123' }, { pullRequestKey: '123' }]) {
    // The scan's revision is authoritative, not an echo. A wrong revision is tested as stale above.
    const variants = ['revision' in change ? null : analyses({ ...scan, ...change }), { projectStatus: { status: 'OK', ...change } },
      { component: { ...component, ...change } }, page([{ ...finding, ...change }])];
    for (const [index, payload] of payloads.entries()) {
      for (const replacement of [{ ...payload, ...change }, variants[index]]) {
        if (!replacement) continue;
        const result = await collect(...payloads.with(index, replacement));
        assert.equal(result.reason, 'identity_mismatch', `${index}: ${JSON.stringify(change)}`);
        assert.equal(result.status, 'unavailable');
        assert.deepEqual(result.issues, []);
        assert.deepEqual(result.metrics, {});
        assert.equal(result.gate, null);
      }
    }
  }
});

test('Sonar validates real instants without silently normalizing dates or inventing scan recency', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-03-01T01:00:00Z') });
  const reading = (date: string) => collect(analyses({ ...scan, date }), gate('OK'), { component }, page([]),
    analyses({ ...scan, date: '2026-03-01T01:00:00Z' }));
  for (const date of ['2026-02-29T01:00:00Z', '2026-02-28T24:00:00Z', '2026-03-01T01:00:00.001Z',
    '2026-03-01T01:00:00', '2026-03-01T01:00:00+2500']) {
    assert.equal((await reading(date)).reason, 'invalid_response');
  }
  const same = await reading('2026-03-01T06:30:00+0530');
  assert.equal(same.status, 'passed');
  assert.equal(same.analyzedAt, '2026-03-01T01:00:00.000Z');
});

test('Sonar distinguishes measured zeros, missing values and contradictory counts', async () => {
  const read = (values: Record<string, string>) => collect(analyses(), gate('OK'),
    { component: { ...component, measures: Object.entries(values).map(([metric, value]) => ({ metric, value })) } },
    page([]), analyses());
  const metrics = { ncloc: 12, coverage: 0, lines_to_cover: 4, uncovered_lines: 4, bugs: 0,
    vulnerabilities: 0, code_smells: 0, violations: 0, security_hotspots: 0, duplicated_lines_density: 2.5 };
  const all = await read(Object.fromEntries(Object.entries(metrics).map(([key, value]) => [key, String(value)])));
  assert.deepEqual(all.metrics, metrics);
  assert.equal(all.status, 'passed');
  assert.deepEqual((await read({ ncloc: '12' })).metrics, { ncloc: 12 });
  for (const change of [{ lines_to_cover: '4', uncovered_lines: '5' }, { bugs: '0.1' }, { vulnerabilities: '-1' },
    { ncloc: '999999999999999.01' }, { coverage: '1e1' }, { duplicated_lines_density: '100.1' }, { other: '0' }]) {
    const bad = await read({ ncloc: '12', ...change });
    assert.equal(bad.reason, 'invalid_response');
    assert.deepEqual(bad.metrics, {});
  }
});

test('Sonar refuses partial, excessive, duplicate or foreign issue results and follows a bounded next page', async () => {
  const first = Array.from({ length: 50 }, (_, index) => ({ ...finding, key: `id-${index}` }));
  const issues = (...pages: unknown[]) => collect(analyses(), gate('OK'), { component }, ...pages, analyses());
  const result = await issues(page(first, 51), page([finding], 51, 2));
  assert.equal(result.status, 'passed');
  assert.equal(result.issues.length, 51);
  assert.equal((await issues(page(first, 201))).reason, 'issue_limit');
  for (const pages of [[page([], 1)], [{ ...page([]), total: 1 }], [{ ...page([finding]), ps: 1 }],
    [page(first, 51), { ...page([finding], 51, 2), analysisId: 'other' }], [page(first, 51), page([finding], 51)],
    [page(first, 51), page([first[0]], 51, 2)], [page(first, 51), page([finding], 52, 2)]]) {
    assert.equal((await issues(...pages)).status, 'unavailable');
  }
  for (const changes of [{ project: 'other' }, { organization: 'other' }, { component: 'elsewhere:src/file.ts' },
    { component: `${project}:../secret` }, { status: 'CLOSED' }, { resolved: true }, { resolution: 'FIXED' },
    { rule: 'arbitrary hostile text' }]) {
    const invalid = await issues(page([{ ...finding, ...changes }]));
    assert.equal(invalid.status, 'unavailable');
    assert.deepEqual(invalid.issues, []);
  }
});

test('Sonar distinguishes denial, missing, rate limiting and malformed or oversized responses without exposing errors', async () => {
  for (const [status, reason] of [[401, 'denied'], [403, 'denied'], [404, 'not_found'], [500, 'http_error']] as const) {
    const result = await collect(new Response('private message', { status }));
    assert.equal(result.reason, reason);
    assert.doesNotMatch(JSON.stringify(result), /private message/);
  }
  const before = Date.now();
  const limited = await collect(new Response(null, { status: 429, headers: { 'retry-after': '120' } }));
  assert.equal(limited.reason, 'rate_limited');
  assert.ok(limited.retryAt && limited.retryAt >= before + 120_000 && limited.retryAt <= Date.now() + 120_000);
  const future = new Date(Date.now() + 600_000).toUTCString();
  assert.equal((await collect(new Response(null, { status: 503, headers: { 'retry-after': future } }))).retryAt, Date.parse(future));
  assert.equal((await collect(new Response('not json'))).reason, 'invalid_response');
  assert.equal((await collect(new Response('a'.repeat(1_000_001)))).reason, 'response_limit');
  const failure = await collectSonar('main', sha, async () => { throw new Error('private details'); });
  assert.equal(failure.reason, 'transport_error');
  assert.doesNotMatch(JSON.stringify(failure), /private details/);
});

test('Sonar deadline bounds an unresponsive transport and an unending response body', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const body of [false, true]) {
    let signal: AbortSignal | null | undefined;
    const reading = collectSonar('main', sha, async (_, init) => {
      signal = init?.signal;
      return body ? new Response(new ReadableStream()) : new Promise<Response>(() => {});
    });
    await Promise.resolve();
    t.mock.timers.tick(8_000);
    assert.equal((await reading).reason, 'timeout');
    assert.equal(signal?.aborted, true);
  }
});

test('Sonar CE polling is optional, bounded, and never substitutes task success for a bound gate', async () => {
  const pending = mock(task('PENDING'), task('IN_PROGRESS'), task('IN_PROGRESS'));
  assert.equal((await collectSonar('main', sha, pending.send, 'task-1')).status, 'pending');
  assert.equal(pending.calls.length, 3);
  assert.ok(pending.calls.every(({ url }) => url.pathname === '/api/ce/task' && url.search === '?id=task-1'));
  for (const response of [task('FAILED'), task('CANCELED'), { task: { ...task('SUCCESS').task, id: 'different' } }]) {
    assert.equal((await collectSonar('main', sha, mock(response).send, 'task-1')).status, 'unavailable');
  }
  for (const value of [{ ...task('SUCCESS'), branch: 'other' }, { ...task('SUCCESS'), analysisId: 'other' },
    { task: { ...task('SUCCESS').task, pullRequest: '4' } }, { task: { ...task('SUCCESS').task, revision: 'b'.repeat(40) } }]) {
    const other = mock(value, analyses(), gate('OK'), { component }, page([]), analyses());
    assert.equal((await collectSonar('main', sha, other.send, 'task-1')).reason, 'identity_mismatch');
    assert.equal(other.calls.length, 1);
  }
  const wrong = mock(task('SUCCESS', 'old'), analyses());
  assert.equal((await collectSonar('main', sha, wrong.send, 'task-1')).status, 'stale');
  const done = mock(task('SUCCESS'), analyses(), gate('ERROR'), { component }, page([]), analyses());
  assert.equal((await collectSonar('main', sha, done.send, 'task-1')).status, 'failed');
});
