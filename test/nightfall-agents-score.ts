import assert from 'node:assert/strict';
import { prompt, validateDiagnosis } from '../src/diagnosis.js';
import { references, sampleLog, type Failure } from '../src/evidence.js';
import { incidentKey } from '../src/store.js';
import { inputs } from './nightfall-agents-cases.js';
import { expected } from './nightfall-agents-truth.js';

// Give the legacy coarse vocabulary credit for the nearest single label.
const nearest: Record<string, string> = { application: 'logic_regression', test: 'assertion_failure',
  typescript: 'typescript_compilation', build: 'build_configuration', dependency: 'dependency_resolution',
  infrastructure: 'infrastructure', permission: 'authentication', ambiguous: 'unknown', unsupported: 'unknown' };

function predict(logs: (string | null)[]) {
  const failure: Failure = { repoId: 12, workflow: 7, number: 14, branch: 'main', runId: 153,
    attempt: 1, sha: 'd'.repeat(40), failed: true, truncated: false,
    jobs: logs.map((log, index) => ({ id: index + 10, steps: [3], log: log === null ? null : sampleLog(log, false) })) };
  const refs = references(failure);
  const classification = refs[0]?.signal ?? 'unsupported';
  // Same intentionally naive, high-confidence proposal on both revisions.
  const proposal = { incident: incidentKey(failure), classification, confidence: 'high', contradictions: [],
    support: refs.filter(r => r.signal === classification).map(r => r.ref) };
  const result = validateDiagnosis(failure, JSON.stringify(proposal));
  assert.throws(() => validateDiagnosis(failure, JSON.stringify({ ...proposal, support: ['job:99:line:1:0'] })));
  if (proposal.support.length) assert.throws(() => validateDiagnosis(failure, JSON.stringify({ ...proposal,
    classification: classification === 'test' ? 'application' : 'test' })));
  assert.ok(logs.every(log => !log || !prompt(failure).includes(log)));
  const assessment = result.assessment;
  const detail = 'detail' in assessment ? assessment.detail : nearest[result.classification];
  return { coarse: result.classification, detail, review: result.status === 'needs_human', target: assessment.plan?.inspect ?? null,
    grounded: result.support.every(ref => refs.some(r => r.ref === ref)) && (!assessment.plan ||
      (!assessment.plan.authorized && refs.some(r => result.support.includes(r.ref) && r.path === assessment.plan?.inspect))) };
}

export function score() {
  assert.deepEqual(Object.keys(inputs), Object.keys(expected));
  const rows = Object.entries(inputs).map(([id, logs]) => {
    const prediction = predict(logs);
    const [coarse, detail, target] = expected[id]!;
    return { id, prediction, coarse: prediction.coarse === coarse, detail: prediction.detail === detail,
      route: prediction.review === (target === null), plan: prediction.target === target && prediction.grounded };
  });
  const metrics = ['coarse', 'detail', 'route', 'plan'] as const;
  const totals = Object.fromEntries(metrics.map(k => [k, rows.filter(row => row[k]).length]));
  return { count: rows.length, totals, misses: rows.filter(row => metrics.some(k => !row[k])) };
}
