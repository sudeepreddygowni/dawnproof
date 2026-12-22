import assert from 'node:assert/strict';
import test from 'node:test';
import type { CiEvidence } from '../src/hosted-ci.js';
import { seed } from '../src/seeded.js';
import { organization, projectKey } from '../src/sonar.js';
import { verify, type Quality } from '../src/verification.js';
import { sample } from './publication-child.js';

// Explicitly synthetic publication-shaped evidence. No collector or transport.
const at = Date.UTC(2026, 11, 20);
const branch = `dawnproof/candidate-${'a'.repeat(24)}`;
const sha = 'b'.repeat(40);
const local = { ...sample().local, candidateRevision: sha };
const base = { branch, sha, collectedAt: new Date(at).toISOString(), status: 'passed' } as const;
const checkout = 'Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
const node = 'Run actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce';
const job: NonNullable<CiEvidence['job']> = { id: 1, name: 'check', conclusion: 'success', steps:
  ['Set up job', checkout, node, 'Pin npm and check toolchain', 'Install locked dependencies',
    'Strict TypeScript build and offline tests', `Post ${node}`, `Post ${checkout}`, 'Complete job']
    .map((name, i) => ({ name, number: i + 1, conclusion: 'success' })) };
const ci: CiEvidence = { ...base, source: 'github', reason: 'required_checks_passed', runId: 10, attempt: 1,
  workflowId: 457728724, workflowPath: '.github/workflows/ci.yml', headSha: sha, checkoutSha: sha, seeded: false, job };
const sonar: Quality = { ...base, source: 'sonar', reason: 'gate_ok', projectKey, organization, analysisId: 'scan-1',
  analyzedAt: base.collectedAt, gate: 'OK', metrics: { ncloc: 10 }, issues: [] };
const state = (change: Partial<CiEvidence>) => verify(local, branch, at, { ...ci, ...change }, sonar, branch).state;

test('candidate state mapping separates local, stale, missing, failing and independently passing evidence', () => {
  assert.equal(verify(null, branch, at).state, 'not_started');
  assert.equal(verify({ ...local, status: 'pending' }, branch, at).state, 'local_pending');
  assert.equal(verify({ ...local, originalPassed: false }, branch, at).state, 'local_failed');
  for (const change of [{ simulated: true }, { candidateRevision: null }]) {
    assert.equal(verify({ ...local, ...change }, branch, at, ci, sonar, branch).state, 'human_review');
  }
  assert.equal(state({ checkoutSha: local.sourceRevision }), 'remote_unavailable');
  assert.equal(state({ collectedAt: new Date(at - 300001).toISOString() }), 'remote_stale');
  assert.equal(state({ status: 'pending' }), 'ci_pending');
  const failed = structuredClone(job);
  failed.conclusion = 'failure';
  failed.steps[5]!.conclusion = 'failure';
  assert.equal(state({ status: 'failed', reason: 'required_checks_failed', job: failed }), 'ci_failed');
  assert.equal(state({ status: 'failed', reason: 'required_checks_failed', job: failed, seeded: true }), 'remote_unavailable');
  assert.equal(state({ status: 'failed', reason: 'required_checks_passed', job: failed }), 'remote_unavailable');
  assert.equal(verify(local, branch, at, ci, { ...sonar, status: 'failed', gate: 'ERROR' }, branch).state, 'sonar_failed');
  assert.equal(state({}), 'verified');
});

test('a pass cannot contradict supplied validation steps, the seed identity, or collector cooldown', () => {
  for (const change of [{ conclusion: 'skipped' }, { conclusion: 'failure' }, { name: 'skip tests' }, { number: 5 }]) {
    const modified = structuredClone(job);
    Object.assign(modified.steps[5]!, change);
    assert.equal(state({ job: modified }), 'remote_unavailable');
  }
  for (const change of [{ runId: seed.runId }, { retryAt: at + 1000 }, { runNumber: 0 },
    { job: { ...job, steps: job.steps.slice(0, -1) } }]) assert.equal(state(change), 'remote_unavailable');
  assert.equal(verify(local, branch, at, ci, { ...sonar, retryAt: at + 1000 }, branch).state, 'remote_unavailable');
});

test('do not echo stray worker or credential-shaped fields into verification receipts', () => {
  const injected = { ...local, comment: 'ghp_synthetic_only' };
  const result = verify(injected, branch, at, ci, { ...sonar, analysisId: 'ghp_synthetic_only' }, branch);
  assert.equal(result.state, 'remote_unavailable');
  assert.equal(result.analysis, null);
  assert.deepEqual(result.candidate, local);
  assert.doesNotMatch(JSON.stringify(result), /synthetic_only/);
  const invalid = verify({ ...local, digest: injected.comment }, branch, at);
  assert.equal(invalid.state, 'local_failed');
  assert.equal(invalid.candidate, null);
});
