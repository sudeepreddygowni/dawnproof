import assert from 'node:assert/strict';
import test from 'node:test';
import { repository, repositoryId } from '../src/github-http.js';
import { collectCI } from '../src/hosted-ci.js';
import { seed } from '../src/seeded.js';

const repo = { id: repositoryId, full_name: repository };
const sha = 'b'.repeat(40);
const other = 'a'.repeat(40);
const run = { id: 100, run_number: 9, run_attempt: 3, workflow_id: 457728724, path: '.github/workflows/ci.yml',
  name: 'Dawnproof CI', event: 'push', repository: repo, head_repository: repo, head_branch: 'main', head_sha: sha,
  status: 'completed', conclusion: 'success' };
const checkout = 'Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
const node = 'Run actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce';
const steps = ['Set up job', checkout, node, 'Pin npm and check toolchain', 'Install locked dependencies',
  'Strict TypeScript build and offline tests', `Post ${node}`, `Post ${checkout}`, 'Complete job']
  .map((name, i) => ({ number: i + 1, name, status: 'completed', conclusion: 'success' }));
const job = { id: 501, run_id: run.id, run_attempt: run.run_attempt, head_sha: sha, head_branch: 'main',
  workflow_name: run.name, name: 'check', status: 'completed', conclusion: 'success', steps };
const newer = { ...run, id: 101, run_number: 10, status: 'queued', conclusion: null };

type Mock = {
  listing?: (pass: number, page: number) => unknown; detail?: object; target?: typeof run;
  jobs?: object; heads?: string[];
};
function github({ listing, detail, target = run, jobs, heads }: Mock = {}) {
  const calls: string[] = [];
  let pass = 0, head = 0;
  const send: typeof fetch = async (url, init) => {
    const path = String(url).slice(`https://api.github.com/repos/${repository}`.length);
    calls.push(path);
    assert.equal(String(url), `https://api.github.com/repos/${repository}${path}`);
    assert.equal(init?.method, 'GET');
    assert.equal(init.redirect, 'manual');
    assert.ok(init.signal);
    assert.equal(new Headers(init.headers).has('authorization'), false);
    if (path.startsWith(`/actions/runs?branch=${target.head_branch}&per_page=25&page=`)) {
      const page = Number(path.split('=').at(-1));
      if (page === 1) pass++;
      return Response.json(listing ? listing(pass, page) : { total_count: 1, workflow_runs: [target] });
    }
    if (path === `/actions/runs/${target.id}`) return Response.json(detail ?? target);
    if (path === `/branches/${target.head_branch}`) {
      return Response.json({ name: target.head_branch, commit: { sha: heads?.[head++] ?? target.head_sha } });
    }
    if (path === `/actions/runs/${target.id}/attempts/${target.run_attempt}/jobs?per_page=25&page=1`) {
      return Response.json(jobs ?? { total_count: 1, jobs: [job] });
    }
    throw new Error('unexpected request');
  };
  return { send, calls };
}
const collect = (mock: Mock, id?: number) => collectCI('main', sha, github(mock).send, id);

test('hosted CI binds a complete check to the current attempt and branch, ignoring unrelated workflows', async () => {
  const unrelated = { ...run, id: 205, workflow_id: 777, path: '.github/workflows/other.yml', run_number: 100 };
  const { send, calls } = github({ listing: (_, page) => ({ total_count: 2, workflow_runs: [page === 1 ? unrelated : run] }) });
  const result = await collectCI('main', sha, send);
  assert.equal(result.status, 'passed');
  assert.deepEqual([result.sha, result.headSha, result.attempt, result.workflowId, result.runId, result.job?.id],
    [sha, sha, 3, 457728724, 100, 501]);
  assert.equal(result.job?.steps[5]?.name, 'Strict TypeScript build and offline tests');
  assert.ok(Number.isFinite(Date.parse(result.collectedAt)));
  assert.equal(calls.length, 8);
  assert.equal(calls.filter(path => path === '/branches/main').length, 2);
  assert.equal(calls.filter(path => path.endsWith('page=2')).length, 2);
});

test('conditional listing and branch reads still require provider confirmation and fresh evidence every pass', async () => {
  for (const outcome of ['confirmed', 'changed', 'throttled', 'denied', 'missing', 'outage']) {
    const { send } = github();
    const validators: (string | null)[] = [];
    const transport: typeof fetch = async (url, init) => {
      const tag = new Headers(init?.headers).get('if-none-match');
      validators.push(tag);
      if (!tag) {
        const response = await send(url, init);
        response.headers.set('etag', String(url).includes('runs?') ? '"private-list"' : 'W/"private-head"');
        return response;
      }
      if (tag === '"private-list"') return new Response(null, { status: 304 });
      if (outcome === 'changed') return Response.json({ name: 'main', commit: { sha: other } });
      if (outcome === 'throttled') return new Response('private', { status: 403, headers: { 'retry-after': '15' } });
      if (outcome === 'denied') return new Response('private', { status: 403 });
      if (outcome === 'missing') return new Response('private', { status: 404 });
      if (outcome === 'outage') throw new Error('private');
      return new Response(null, { status: 304, headers: { etag: tag } });
    };
    const result = await collectCI('main', sha, transport);
    assert.deepEqual(validators, [null, null, null, null, '"private-list"', 'W/"private-head"']);
    assert.equal(result.status, outcome === 'confirmed' ? 'passed' : outcome === 'changed' ? 'stale' : 'unavailable');
    if (outcome === 'denied') assert.equal(result.reason, 'denied');
    if (outcome === 'throttled') assert.equal(result.reason, 'rate_limited');
    assert.doesNotMatch(JSON.stringify(result), /private/);
    validators.length = 0;
    assert.equal((await collectCI('main', other, transport)).status, 'stale');
    assert.deepEqual(validators, [null]);
  }
});

test('a green PR job is not proof that checkout ran the exact head rather than a merge', async () => {
  const target = { ...run, event: 'pull_request', head_branch: 'candidate' };
  const { send } = github({ target, jobs: { total_count: 1, jobs: [{ ...job, head_branch: target.head_branch }] } });
  const result = await collectCI(target.head_branch, sha, send);
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'pr_checkout_not_attested');
});

test('failures need corroborating failed steps; pending and inconclusive runs are not passes', async () => {
  const failed = { ...run, conclusion: 'failure' };
  const failedJob = { ...job, conclusion: 'failure', steps: steps.map(step => step.number === 6
    ? { ...step, conclusion: 'failure' } : step) };
  assert.equal((await collect({ target: failed, jobs: { total_count: 1, jobs: [failedJob] } })).status, 'failed');
  assert.equal((await collect({ target: failed })).status, 'unavailable');
  for (const conclusion of ['cancelled', 'skipped', 'timed_out', 'neutral']) {
    assert.equal((await collect({ target: { ...run, conclusion } })).status, 'unavailable');
  }
  for (const status of ['queued', 'in_progress', 'waiting']) {
    const pending = { ...run, status, conclusion: null };
    assert.equal((await collect({ listing: () => ({ total_count: 1, workflow_runs: [pending] }), detail: pending })).status, 'pending');
  }
});

test('wrong revision, rerun and newer run on the same SHA cannot reuse an older success', async () => {
  const mismatch = await collectCI('main', other, github().send);
  assert.equal(mismatch.status, 'stale');
  assert.equal(mismatch.sha, sha);
  for (const heads of [[sha, other], [other, sha]]) assert.equal((await collect({ heads })).status, 'stale');
  assert.equal((await collect({ detail: { ...run, run_attempt: 4 } })).status, 'stale');
  const superseded = await collect({ listing: pass => pass === 1 ? { total_count: 1, workflow_runs: [run] }
    : { total_count: 2, workflow_runs: [run, newer] } });
  assert.equal(superseded.reason, 'superseded');
  const listing = () => ({ total_count: 2, workflow_runs: [run, newer] });
  const historical = await collect({ listing }, run.id);
  assert.equal(historical.status, 'stale');
  assert.equal(historical.job?.conclusion, 'success');
  assert.equal((await collect({ listing, target: { ...run, id: newer.id }, detail: newer })).status, 'pending');
});

test('invalid identities, incomplete listings and contradictory metadata fail closed', async () => {
  for (const change of [{ repository: { ...repo, id: 5 } }, { head_repository: { ...repo, full_name: 'fork/repo' } },
    { head_repository: null }, { head_branch: 'feature' }, { event: 'workflow_dispatch' }, { workflow_id: 20 },
    { path: '.github/workflows/untrusted.yml' }, { name: 'not CI' }, { head_sha: 'bad' }, { run_attempt: 0 },
    { run_number: 1.5 }, { conclusion: null }, { status: 'queued' }]) {
    const result = await collect({ listing: () => ({ total_count: 1, workflow_runs: [{ ...run, ...change }] }) });
    assert.equal(result.status, 'unavailable');
    assert.equal((await collect({ detail: { ...run, ...change } })).status, 'unavailable');
  }
  for (const batch of [{}, { total_count: 0, workflow_runs: [] }, { total_count: 1, workflow_runs: [] },
    { total_count: 0, workflow_runs: [run] }, { total_count: 2, workflow_runs: [run, run] },
    { total_count: 2, workflow_runs: [run, { ...run, id: 99 }] }]) {
    assert.equal((await collect({ listing: () => batch })).status, 'unavailable');
  }
  assert.equal((await collect({ listing: (_, page) => ({ total_count: 4,
    workflow_runs: [{ ...run, run_number: page, id: page }] }) })).reason, 'budget');
  assert.equal((await collect({}, 9999)).reason, 'run_missing');
});

test('every required step and job must be complete and bound to this run', async () => {
  for (const change of [{ id: 0 }, { run_id: 99 }, { run_attempt: 2 }, { run_attempt: undefined }, { head_sha: other },
    { head_branch: 'other' }, { name: 'lint' }, { workflow_name: 'untrusted' }, { status: 'queued' },
    { conclusion: 'cancelled' }, { steps: [] }, { steps: steps.slice(0, -1) }, { steps: steps.slice(1) },
    ...[{ name: 'untrusted step' }, { status: 'queued' }, { conclusion: 'skipped' }, { conclusion: 'failure' },
      { number: 5 }].map(item => ({ steps: steps.map(step => step.number === 6 ? { ...step, ...item } : step) }))]) {
    const result = await collect({ jobs: { total_count: 1, jobs: [{ ...job, ...change }] } });
    assert.equal(result.status, 'unavailable');
    assert.doesNotMatch(JSON.stringify(result), /untrusted/);
  }
  for (const jobs of [{ total_count: 2, jobs: [job] }, { total_count: 1, jobs: [] }, { total_count: 2, jobs: [job, job] }]) {
    assert.equal((await collect({ jobs })).status, 'unavailable');
  }
});

test('reviewed workflow numbering permits GitHub’s post-action gap but not shifted build steps', async () => {
  for (const shift of [5, 6]) {
    const numbered = steps.map((step, index) => index < shift ? step : { ...step, number: step.number + 4 });
    const result = await collect({ jobs: { total_count: 1, jobs: [{ ...job, steps: numbered }] } });
    assert.equal(result.status, shift === 6 ? 'passed' : 'unavailable');
  }
});

test('only the explicitly pinned isolated demonstration can record a seeded failure, never a pass', async () => {
  const target = { ...run, id: seed.runId, run_attempt: seed.attempt, head_sha: seed.sha, head_branch: seed.branch,
    workflow_id: seed.workflow, path: '.github/workflows/seeded.yml', name: 'Seeded demonstration defect', conclusion: 'failure' };
  const seededJob = { ...job, id: seed.job, run_id: target.id, run_attempt: seed.attempt, head_sha: seed.sha,
    head_branch: seed.branch, workflow_name: target.name, name: 'reproduce', conclusion: 'failure',
    steps: [...steps.slice(0, 3), { ...steps[3], name: 'Reproduce seeded currency defect', conclusion: 'failure' }, ...steps.slice(-3)] };
  const { send, calls } = github({ target, jobs: { total_count: 1, jobs: [seededJob] } });
  assert.equal((await collectCI(seed.branch, seed.sha, send)).status, 'unavailable');
  assert.equal((await collectCI('main', sha, send, seed.runId)).status, 'unavailable');
  assert.equal(calls.length, 0);
  const evidence = await collectCI(seed.branch, seed.sha, send, seed.runId);
  assert.equal(evidence.seeded, true);
  assert.equal(evidence.status, 'failed');
  const green = github({ target: { ...target, conclusion: 'success' }, jobs: { total_count: 1, jobs: [
    { ...seededJob, conclusion: 'success', steps: seededJob.steps.map(step => ({ ...step, conclusion: 'success' })) }] } });
  assert.equal((await collectCI(seed.branch, seed.sha, green.send, seed.runId)).status, 'unavailable');
});

test('no unsafe request, transport errors or rate limits can manufacture evidence or reveal raw text', async () => {
  const { send, calls } = github();
  for (const branch of ['../escape', 'main?x=y', 'x#frag', 'ghp_unsafe']) {
    const result = await collectCI(branch, sha, send);
    assert.equal(result.status, 'unavailable');
    assert.equal(result.branch, '');
  }
  assert.equal((await collectCI('main', 'bad', send)).sha, null);
  assert.equal(calls.length, 0);
  const start = Date.now();
  const limited = await collectCI('main', sha, async () => new Response('private', { status: 429, headers: { 'retry-after': '30' } }));
  assert.equal(limited.status, 'unavailable');
  assert.equal(limited.reason, 'rate_limited');
  assert.ok(limited.retryAt && limited.retryAt >= start + 30_000);
  for (const transport of [async () => new Response('private'), async () => new Response('private', { status: 403 }),
    async () => { throw new Error('private'); }, async () => new Response(' '.repeat(2_000_001))]) {
    const result = await collectCI('main', sha, transport);
    assert.equal(result.status, 'unavailable');
    assert.equal(result.sha, null);
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
});
