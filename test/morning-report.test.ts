import assert from 'node:assert/strict';
import test from 'node:test';
import { GitHubError } from '../src/github-http.js';
import { morningReport, revisionChecks } from '../src/morning-report.js';
import { WatchStore } from '../src/watch-store.js';
import { discover } from '../src/watchtower.js';
import { failedRun, mockGitHub } from './github-fixtures.js';
import { workspace } from './support.js';

const sha = failedRun.head_sha;
const target = { sha, headSha: sha, branch: 'main', runId: failedRun.id, attempt: failedRun.run_attempt,
  workflowId: failedRun.workflow_id, analysisId: 'synthetic-analysis' };
const run = { ...failedRun, conclusion: 'success' };
const job = { name: 'check', run_id: run.id, head_sha: sha, run_attempt: run.run_attempt, status: 'completed',
  conclusion: 'success', steps: [{ name: 'Strict TypeScript build and offline tests', conclusion: 'success' }] };
const jobs = { total_count: 1, jobs: [job] };
const analysis = { analysisId: target.analysisId, revision: sha, projectKey: 'sudeepreddygowni_dawnproof', branch: 'main' };
const gate = { analysisId: target.analysisId, projectStatus: { status: 'OK' } };
const sample = { target, run, jobs, analysis, gate };

test('offline checks bind the hosted attempt and SonarQube gate independently to the current revision', () => {
  assert.deepEqual(revisionChecks(), { revision: null, ci: 'unverified', sonar: 'unverified' });
  assert.deepEqual(revisionChecks(sample), { revision: sha, ci: 'passed', sonar: 'passed' });
  for (const changes of [{ sha: 'short' }, { headSha: 'a'.repeat(40) }, { branch: '../main' }]) {
    assert.deepEqual(revisionChecks({ ...sample, target: { ...target, ...changes } }), revisionChecks());
  }
  const failed = revisionChecks({ ...sample, run: failedRun, gate: { ...gate, projectStatus: { status: 'ERROR' } } });
  assert.deepEqual(failed, { revision: sha, ci: 'failed', sonar: 'failed' });
});

test('a green workflow cannot mask stale, forked, skipped, incomplete or mismatched evidence', () => {
  for (const change of [{ head_repository: null }, { repository: { id: 42 } }, { head_branch: 'other' },
    { head_sha: 'a'.repeat(40) }, { workflow_id: 3 }, { id: 17 }, { run_attempt: 1 },
    { status: 'queued' }, { conclusion: 'neutral' }]) {
    assert.equal(revisionChecks({ ...sample, run: { ...run, ...change } }).ci, 'unverified');
  }
  for (const page of [null, {}, { ...jobs, total_count: 2 }, { jobs: [job, job], total_count: 2 },
    ...[{ name: 'other' }, { head_sha: 'c'.repeat(40) }, { run_attempt: 1 }, { run_id: 9 },
      { conclusion: 'skipped' }, { steps: [] }, { steps: [{ ...job.steps[0], conclusion: 'skipped' }] }]
      .map(change => ({ ...jobs, jobs: [{ ...job, ...change }] }))]) {
    assert.equal(revisionChecks({ ...sample, jobs: page }).ci, 'unverified');
  }
});

test('branch-only, absent, stale, neutral and unbound quality gates never count as passes', () => {
  for (const change of [{ analysis: null }, { analysis: { ...analysis, projectKey: 'other' } },
    { analysis: { ...analysis, branch: 'other' } }, { analysis: { ...analysis, revision: undefined } },
    { analysis: { ...analysis, analysisId: 'old' } }, { gate: { ...gate, analysisId: 'old' } },
    { gate: null }, { gate: { ...gate, projectStatus: { status: 'NONE' } } }]) {
    const checks = revisionChecks({ ...sample, ...change });
    assert.equal(checks.sonar, 'unverified');
    assert.equal(checks.ci, 'passed');
  }
});

test('Morning Report previews the durable Omega schedule without claiming, recovering or polling', async t => {
  const { namespace } = workspace(t);
  const now = Date.UTC(2026, 0, 1);
  const { github, requests } = mockGitHub();
  {
    using store = new WatchStore(() => now, namespace);
    const initial = store.inspect();
    assert.equal(morningReport(store).schedule.due, true);
    assert.deepEqual(store.inspect(), initial);
    store.schedule(); // Simulate a stopped poll with a durable claim.
  }
  using store = new WatchStore(() => now, namespace);
  const before = store.inspect();
  assert.equal(morningReport(store).schedule.reason, 'recover');
  assert.equal(requests.length, 0);
  assert.deepEqual(store.inspect(), before);
  await discover(store, github);
  const completed = store.inspect();
  const preview = morningReport(store, sample);
  assert.equal(preview.schedule.reason, 'not_due');
  assert.equal(preview.recent.completed, 1);
  assert.equal(preview.recent.incidents, 1);
  assert.equal(preview.remoteVerification, 'not_attested');
  assert.equal(preview.liveRepair, 'blocked');
  assert.doesNotMatch(JSON.stringify(preview), /TS2322|calculation|synthetic-analysis/);
  assert.deepEqual(store.inspect(), completed);
  store.rememberLimit(new GitHubError('rate_limited', now + 600_000));
  assert.equal(morningReport(store).schedule.reason, 'cooldown');
});
