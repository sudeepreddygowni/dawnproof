import assert from 'node:assert/strict';
import test from 'node:test';
import { collectSonar } from '../src/sonar.js';
import { failedWorkflow, qualityIncidents, verify, type Hosted, type Local, type Quality } from '../src/verification.js';

const at = Date.UTC(2026, 11, 20, 19);
const sha = 'a'.repeat(40);
const base = { branch: 'main', sha, collectedAt: new Date(at).toISOString(), status: 'passed' } as const;
const ci: Hosted = { ...base, source: 'github', reason: 'required_checks_passed', runId: 102, workflowId: 457728724, attempt: 1, seeded: false,
  headSha: sha, workflowPath: '.github/workflows/ci.yml' };
const sonar: Quality = { ...base, source: 'sonar', reason: 'gate_ok', projectKey: 'sudeepreddygowni_dawnproof', organization: 'sudeepreddygowni',
  analysisId: 'example', analyzedAt: new Date(at - 86_400_000).toISOString(), gate: 'OK', metrics: { ncloc: 10 }, issues: [] };
const local: Local = { candidateId: '1'.repeat(64), candidateRevision: sha, sourceRevision: 'b'.repeat(40),
  status: 'passed', simulated: false, digest: 'd'.repeat(64), sourceHash: 'e'.repeat(64), testBlob: 'c'.repeat(40),
  originalPassed: true, protectedPathsIntact: true, compiled: true };

test('guardian requires three independent successes at the correct publication identity', () => {
  const result = verify(local, 'main', at, ci, sonar);
  assert.deepEqual(result.phases, ['not_started', 'local_pending', 'local_passed', 'ci_pending', 'ci_passed',
    'sonar_pending', 'sonar_passed', 'verified']);
  assert.equal(verify(null, 'main', at, ci, sonar).state, 'not_started');
  for (const changes of [{ protectedPathsIntact: false }, { compiled: false }, { originalPassed: false }, { digest: null }]) {
    assert.equal(verify({ ...local, ...changes }, 'main', at, ci, sonar).state, 'local_failed');
  }
  for (const changes of [{ simulated: true }, { candidateRevision: null }]) {
    assert.equal(verify({ ...local, ...changes }, 'main', at, ci, sonar).state, 'human_review');
  }
  assert.equal(verify(local, 'main', at, ci).state, 'remote_unavailable');
  assert.equal(verify(local, 'main', at + 300_001, ci, sonar).state, 'remote_stale');
  assert.equal(verify(local, 'main', at, { ...ci, workflowId: 99 }, sonar).state, 'remote_unavailable');
  assert.equal(verify(local, 'main', at, { ...ci, seeded: true }, sonar).state, 'remote_unavailable');
  assert.equal(verify(local, 'main', at, ci, { ...sonar, gate: 'NONE' }).state, 'remote_unavailable');
  assert.equal(verify(local, 'main', at, ci, { ...sonar, sha: local.sourceRevision }).state, 'remote_stale');
  assert.equal(verify(local, 'main', at, { ...ci, status: 'pending' }, sonar).state, 'ci_pending');
  assert.equal(verify(local, 'main', at, ci, { ...sonar, status: 'failed', gate: 'ERROR' }).state, 'sonar_failed');
  assert.equal(verify(local, 'main', at, { ...ci, status: 'failed' }, sonar).state, 'ci_failed');
});

test('a success label cannot override contradictory checkout or collector reasons', () => {
  for (const change of [{ checkoutSha: local.sourceRevision }, { reason: 'required_checks_failed' }, { reason: 'unknown' }]) {
    assert.equal(verify(local, 'main', at, { ...ci, ...change }, sonar).state, 'remote_unavailable');
  }
  for (const reason of ['gate_error', 'neutral_gate', 'unknown']) {
    assert.equal(verify(local, 'main', at, ci, { ...sonar, reason }).state, 'remote_unavailable');
  }
});

test('candidate verification needs explicit branch opt-in and exact checkout, not just a matching PR head', () => {
  const branch = `dawnproof/candidate-${'a'.repeat(24)}`;
  const checks = { ...ci, branch, checkoutSha: sha };
  const gate = { ...sonar, branch };
  assert.equal(verify(local, branch, at, checks, gate).state, 'human_review');
  assert.equal(verify(local, branch, at, checks, gate, branch).state, 'verified');
  assert.equal(verify(local, branch, at, checks, sonar, branch).state, 'remote_stale');
  for (const receipt of [{ ...ci, branch }, { ...checks, checkoutSha: 'c'.repeat(40) }, { ...checks, seeded: true }]) {
    assert.equal(verify(local, branch, at, receipt, gate, branch).state, 'remote_unavailable');
  }
});

test('guardian consumes the typed collector directly and never verifies a superseded green analysis', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: at });
  const latest = (key: string) => ({ paging: { pageIndex: 1, pageSize: 1, total: 2 },
    analyses: [{ key, revision: sha, date: sonar.analyzedAt }] });
  for (const [gate, last, expected] of [['OK', 'first', 'verified'], ['OK', 'second', 'remote_stale'],
    ['ERROR', 'first', 'sonar_failed'], ['NONE', 'first', 'remote_unavailable']] as const) {
    const replies = [latest('first'), { projectStatus: { status: gate } }, { component: { key: sonar.projectKey,
      qualifier: 'TRK', measures: [{ metric: 'ncloc', value: '42' }] } },
      { paging: { pageIndex: 1, pageSize: 50, total: 0 }, issues: [] }, latest(last)];
    const receipt = await collectSonar('main', sha, async () => Response.json(replies.shift()));
    assert.equal(replies.length, 0);
    assert.equal(verify(local, 'main', at, ci, receipt).state, expected);
  }
});

test('guardian binds failed and passed Sonar receipts equally, without inferring an absent analysis or gate', () => {
  const state = (change: Partial<Quality>) => verify(local, 'main', at, ci, { ...sonar, ...change }).state;
  const failed = { status: 'failed', gate: 'ERROR' } as const;
  for (const outcome of [{}, failed]) {
    for (const change of [{ projectKey: 'other' }, { organization: 'other' }, { analysisId: null },
      { analysisId: 'bad/id' }, { analyzedAt: null }, { sha: null }, { gate: null }, { gate: 'NONE' }]) {
      assert.equal(state({ ...outcome, ...change }), 'remote_unavailable');
    }
    for (const change of [{ branch: 'feature' }, { sha: local.sourceRevision }, { status: 'stale' } as const]) {
      assert.equal(state({ ...outcome, ...change }), 'remote_stale');
    }
  }
  assert.equal(state({ status: 'failed' }), 'remote_unavailable');
  assert.equal(state({ gate: 'ERROR' }), 'remote_unavailable');
  assert.equal(state({ status: 'pending', analysisId: null, analyzedAt: null, gate: null, sha: null }), 'sonar_pending');
  assert.equal(state({ status: 'pending', projectKey: 'other' }), 'remote_unavailable');
  assert.equal(state({ ...failed, metrics: {} }), 'sonar_failed');
});

test('guardian bounds independent observation age, not the age of an unchanged latest analysis', () => {
  const state = (change: Partial<Quality>) => verify(local, 'main', at, ci, { ...sonar, ...change }).state;
  const iso = (delta: number) => new Date(at + delta).toISOString();
  assert.equal(state({ collectedAt: iso(-300_000) }), 'verified');
  assert.equal(state({ collectedAt: iso(-300_001) }), 'remote_stale');
  assert.equal(state({ collectedAt: iso(1) }), 'remote_stale');
  assert.equal(state({ collectedAt: iso(-10), analyzedAt: iso(-9) }), 'remote_stale');
  assert.equal(state({ analyzedAt: iso(1) }), 'remote_stale');
  for (const date of ['2026-02-29T10:00:00Z', '2026-12-20T19:00:00', '2026-12-20 19:00 UTC']) {
    assert.equal(state({ analyzedAt: date }), 'remote_stale');
    assert.equal(state({ collectedAt: date }), 'remote_stale');
  }
});

test('guardian requires actual positive integer LOC and rejects corrupt measures without inventing coverage', () => {
  for (const metrics of [{}, { ncloc: 0 }, { ncloc: 1.25 }, { ncloc: Infinity }, { ncloc: '1' }, null,
    { ncloc: 12, coverage: NaN }, { ncloc: 12, coverage: 101 }, { ncloc: 12, bugs: -1 },
    { ncloc: 12, lines_to_cover: 4, uncovered_lines: 5 }]) {
    const malformed = { ...sonar, metrics } as Quality;
    assert.equal(verify(local, 'main', at, ci, malformed).state, 'remote_unavailable');
  }
  for (const metrics of [{ ncloc: 1 }, { ncloc: 1, coverage: 0 }, { ncloc: 1, coverage: 100 }]) {
    assert.equal(verify(local, 'main', at, ci, { ...sonar, metrics }).state, 'verified');
  }
});

test('issue identities are stable per revision and authorization does not follow from diagnosis eligibility', () => {
  const issue = { key: 'one', path: 'src/currency.ts', severity: 'MINOR', type: 'CODE_SMELL', rule: 'typescript:S1128' };
  const scan = { ...sonar, issues: [issue, issue, { ...issue, key: 'two', path: 'src/auth.ts' },
    { ...issue, key: 'three', type: 'VULNERABILITY' }, { ...issue, key: 'four', rule: 'secrets:S1' }] };
  const entries = qualityIncidents(scan, sha);
  assert.equal(verify(local, 'main', at, ci, scan).state, 'remote_unavailable');
  assert.equal(verify(local, 'main', at, ci, { ...scan, issues: [issue] }).state, 'verified');
  assert.equal(qualityIncidents({ ...scan, gate: 'NONE' }, sha)[0]?.eligibility, 'human_review');
  assert.deepEqual(entries.map(entry => entry.eligibility), ['diagnosis', 'human_review', 'unsupported', 'unsupported']);
  assert.ok(entries.every(item => item.scope.length === 0));
  assert.equal(qualityIncidents({ ...scan, analysisId: 'changed' }, sha)[0]?.key, entries[0]?.key);
  assert.equal(qualityIncidents(scan, local.sourceRevision)[0]?.state, 'stale');
  assert.notEqual(qualityIncidents({ ...scan, sha: local.sourceRevision }, local.sourceRevision)[0]?.key, entries[0]?.key);
  assert.deepEqual(qualityIncidents({ ...scan, projectKey: 'wrong' }, sha), []);
  const failure = failedWorkflow({ ...ci, status: 'failed' }, sha)[0];
  assert.equal(failure?.source, 'github');
  assert.notEqual(failure?.key, entries[0]?.key);
  assert.doesNotMatch(JSON.stringify(entries), /auth.ts|secrets:S1/);
});
