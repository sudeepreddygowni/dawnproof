import assert from 'node:assert/strict';
import test from 'node:test';
import type { Target } from '../src/connected.js';
import { collectPublicCI, publicHead } from '../src/hosted-ci.js';
import { collectPublicSonar } from '../src/sonar.js';
import { monitorIncidents, qualityIncidents } from '../src/verification.js';

const target: Target = { repository: 'other/library', repositoryId: 51, branch: 'release/current', workflowId: 91,
  project: 'other_library', organization: 'other' };
const { branch, project, organization } = target;
const sha = 'b'.repeat(40), other = 'c'.repeat(40);
const repo = { full_name: target.repository, id: target.repositoryId, private: false };
const ref = { name: branch, commit: { sha } };
const run = { id: 5, run_number: 3, run_attempt: 2, event: 'push', head_branch: branch, head_sha: sha,
  workflow_id: target.workflowId, repository: repo, head_repository: repo, status: 'completed', conclusion: 'success' };
const listing = (row = run) => ({ total_count: 1, workflow_runs: [row] });
const job = { id: 38, run_id: 5, run_attempt: 2, head_sha: sha, head_branch: branch, status: 'completed', conclusion: 'success' };
const jobs = { total_count: 2, jobs: [job, { ...job, id: 39 }] };
const component = { key: project, organization, qualifier: 'TRK', visibility: 'public' };
const scan = { key: 'analysis-1', date: '2025-01-01T00:00:00Z', revision: sha, branch };
const analyses = (row = scan) => ({ paging: { pageIndex: 1, pageSize: 1, total: 1 }, analyses: [row] });
const gate = { analysisId: scan.key, projectStatus: { status: 'ERROR' } };
const metrics = { component: { ...component, measures: [{ metric: 'ncloc', value: '45' }] } };
const issues = { paging: { pageIndex: 1, pageSize: 50, total: 1 }, issues: [{ key: 'open-issue', project, organization,
  rule: 'typescript:S1481', component: `${project}:src/currency.ts`, severity: 'MINOR', type: 'CODE_SMELL',
  status: 'OPEN', message: 'untrusted description' }] };

function mock(...responses: unknown[]) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const send: typeof fetch = async (input, init) => {
    calls.push({ url: new URL(String(input)), ...(init && { init }) });
    return Response.json(responses.shift());
  };
  return { calls, send };
}

test('arbitrary public push workflow: anonymous fixed scope, exact attempt, jobs and supersession, no candidate pin', async () => {
  const { send, calls } = mock(repo, ref, listing(), jobs, run, listing(), ref);
  assert.equal(await publicHead(target, send), sha);
  const ci = await collectPublicCI(target, sha, send);
  assert.equal(ci.status, 'passed');
  assert.equal(ci.headSha, sha);
  assert.equal(ci.workflowPath, undefined);
  assert.equal(ci.seeded, undefined);
  assert.equal(calls.length, 7);
  assert.ok(calls.every(({ url, init }) => url.origin === 'https://api.github.com' &&
    url.pathname.startsWith('/repos/other/library') && init?.method === 'GET' && init.redirect === 'manual' &&
    !new Headers(init.headers).has('authorization')));
  assert.equal(calls[2]?.url.pathname, '/repos/other/library/actions/workflows/91/runs');
  assert.equal(calls[2]?.url.searchParams.get('branch'), branch);
  assert.equal(calls[2]?.url.searchParams.get('event'), 'push');
  assert.equal(calls[3]?.url.pathname, '/repos/other/library/actions/runs/5/attempts/2/jobs');
  for (const patch of [{ id: 52 }, { full_name: 'other/replaced' }, { private: true }, { visibility: 'internal' }]) {
    await assert.rejects(publicHead(target, mock({ ...repo, ...patch }, ref).send));
  }
  for (const patch of [{ head_sha: other }, { head_repository: { ...repo, id: 52 } }, { workflow_id: 93 },
    { head_branch: 'main' }, { event: 'pull_request' }]) {
    const result = await collectPublicCI(target, sha, mock(listing({ ...run, ...patch }), jobs, run, listing(), ref).send);
    assert.ok(['stale', 'unavailable'].includes(result.status));
  }
  for (const data of [
    [listing(), { total_count: 2, jobs: [job] }],
    [listing(), { total_count: 1, jobs: [{ ...job, run_attempt: 1 }] }],
    [listing(), jobs, { ...run, run_attempt: 3 }],
    [listing(), jobs, run, listing({ ...run, id: 6, run_number: 4 })],
    [listing(), jobs, run, listing(), { ...ref, commit: { sha: other } }],
  ]) assert.ok(['stale', 'unavailable'].includes((await collectPublicCI(target, sha, mock(...data).send)).status));
});

test('anonymous SonarCloud monitor requires the selected organization, exact analysis, revision and complete scoped issue set', async t => {
  const prior = process.env.SONAR_TOKEN;
  t.after(() => { if (prior === undefined) delete process.env.SONAR_TOKEN; else process.env.SONAR_TOKEN = prior; });
  process.env.SONAR_TOKEN = 'never-read-this';
  const { send, calls } = mock({ component }, analyses(), gate, metrics, issues, analyses());
  const result = await collectPublicSonar(target, sha, send);
  assert.equal(result.status, 'failed');
  assert.equal(result.gate, 'ERROR');
  assert.equal(result.projectKey, project);
  assert.equal(result.organization, organization);
  assert.doesNotMatch(JSON.stringify(result), /untrusted description|never-read-this/);
  assert.ok(calls.every(({ url, init }) => url.origin === 'https://sonarcloud.io' && init?.method === 'GET' &&
    init.redirect === 'error' && !new Headers(init.headers).has('authorization') &&
    (url.searchParams.get('analysisId') === scan.key || (url.searchParams.get('branch') === branch &&
      [...url.searchParams.values()].includes(project)))));
  assert.equal(calls[4]?.url.searchParams.get('organization'), organization);
  const items = monitorIncidents(target, sha, undefined, result);
  assert.equal(items.length, 1);
  assert.equal(items[0]?.repository, target.repository);
  assert.equal(items[0]?.eligibility, 'human_review');
  assert.deepEqual(qualityIncidents(result, sha), []); // Legacy project pin still applies.
  assert.deepEqual(monitorIncidents(target, other, undefined, result), []);
  for (const data of [
    [{ component: { ...component, organization: 'wrong' } }],
    [{ component: { ...component, visibility: 'private' } }],
    [{ component }, analyses({ ...scan, revision: other })],
    [{ component }, analyses({ ...scan, branch: 'main' })],
    [{ component }, analyses(), { ...gate, analysisId: 'wrong' }],
    [{ component }, analyses(), gate, metrics, { ...issues, project: 'wrong' }],
    [{ component }, analyses(), gate, metrics, issues, analyses({ ...scan, key: 'newer' })],
  ]) {
    const rejected = await collectPublicSonar(target, sha, mock(...data).send);
    assert.ok(['stale', 'unavailable'].includes(rejected.status));
    assert.deepEqual(monitorIncidents(target, sha, undefined, rejected), []);
  }
});
