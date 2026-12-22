import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectCandidate, type CandidateReaders } from '../src/candidate.js';
import type { CiEvidence } from '../src/hosted-ci.js';
import { planPublication } from '../src/publication.js';
import { organization, projectKey, type SonarEvidence } from '../src/sonar.js';
import { sample } from './publication-child.js';

const review = sample();
const plan = planPublication(review);
const { sha, branch } = plan;
function receipts() {
  const collectedAt = new Date().toISOString();
  const ci: CiEvidence = { source: 'github', status: 'passed', reason: 'required_checks_passed', collectedAt,
    branch, sha, headSha: sha, checkoutSha: sha, runId: 10, attempt: 2, runNumber: 3,
    workflowId: 457728724, workflowPath: '.github/workflows/ci.yml', seeded: false };
  const sonar: SonarEvidence = { source: 'sonar', status: 'passed', reason: 'gate_ok', collectedAt,
    analyzedAt: collectedAt, projectKey, organization, analysisId: 'abc', gate: 'OK',
    branch, sha, metrics: { ncloc: 4 }, issues: [] };
  return { ci, sonar };
}
function readers(initial: ReturnType<typeof receipts>, next = initial): CandidateReaders {
  let builds = 0, scans = 0;
  return {
    async ci(...args) { assert.deepEqual(args, [branch, sha]); return (builds++ ? next : initial).ci; },
    async sonar(...args) { assert.deepEqual(args, [branch, sha]); return (scans++ ? next : initial).sonar; },
  };
}
const collect = (first: ReturnType<typeof receipts>, next = first) => collectCandidate(plan, review.local, readers(first, next));

test('synthetic exact candidate, run, checkout, analysis and gate; a detached patch cannot be bound', async () => {
  const evidence = await collect(receipts());
  assert.equal(evidence.state, 'verified');
  assert.equal(evidence.candidate?.candidateRevision, sha);
  assert.equal(review.local.candidateRevision, null);
  await assert.rejects(collectCandidate(plan, { ...review.local, simulated: true }, readers(receipts())));
  await assert.rejects(collectCandidate(plan, { ...review.local, sourceHash: null }, readers(receipts())));
  await assert.rejects(collectCandidate({ ...plan, sha: plan.parent }, review.local, readers(receipts())));
});

test('PR merge checkout, stale SHA, seed, missing or neutral analysis, wrong project and old receipts fail closed', async () => {
  const { ci, sonar } = receipts();
  for (const change of [{ checkoutSha: plan.parent }, { seeded: true }, { headSha: plan.parent }, { branch: 'main' },
    { attempt: null }, { sha: plan.parent }, { collectedAt: new Date(Date.now() - 310_000).toISOString() }]) {
    assert.notEqual((await collect({ ci: { ...ci, ...change }, sonar })).state, 'verified');
  }
  for (const change of [{ sha: plan.parent }, { branch: 'main' }, { gate: 'NONE' }, { analysisId: null },
    { projectKey: 'elsewhere' }, { analyzedAt: '2026-12-15T00:00:00Z' }, { analyzedAt: '2099-12-12T00:00:00Z' }]) {
    assert.notEqual((await collect({ ci, sonar: { ...sonar, ...change } })).state, 'verified');
  }
  assert.equal((await collect({ ci, sonar: { ...sonar, status: 'failed', gate: 'ERROR' } })).state, 'sonar_failed');
  assert.equal((await collect({ ci, sonar: { ...sonar, status: 'pending', sha: null } })).state, 'sonar_pending');
});

test('newer passing rerun or scan supersedes apparent pass even without a SHA change', async () => {
  const first = receipts();
  for (const change of [{ runId: 11 }, { attempt: 3 }, { runNumber: 4 }]) {
    const second = { ...first, ci: { ...first.ci, ...change } };
    assert.equal((await collect(first, second)).state, 'remote_stale');
  }
  const second = { ...first, sonar: { ...first.sonar, analysisId: 'later' } };
  assert.equal((await collect(first, second)).state, 'remote_stale');
});
