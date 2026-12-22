import { isDeepStrictEqual } from 'node:util';
import type { Diagnosis } from '../diagnosis.js';
import type { Failure } from '../evidence.js';
import { hash } from '../fixture.js';
import { repository, repositoryId } from '../github-http.js';
import { seed } from '../seeded.js';
import { incidentKey } from '../store.js';

export const source = 'src/currency.ts';
export const assertion = 'test/currency.test.mjs';
export const workflow = '.github/workflows/seeded.yml';
export const blobs = {
  [source]: 'b8d2e971e8a4f0436372e96d6034ad64d1db3093',
  [assertion]: '98179a3663bc2871147bc824d5da29e5ee54b550',
  [workflow]: '28ffc725a24f623b799105567ea664f7868e75a1',
};
// Reviewed pins are independent of Git object IDs and the replay files.
export const reviewedSha256 = Object.freeze({
  [source]: 'fa2c6f013281139716e0050e701d2ec990d33e1e9b4a3b7de20b0be402304642',
  [assertion]: 'dc045545a16179b2f437ba61542535322c16547306a15fa6640e0663c30de50d',
  [workflow]: '9b2b91933697653ceb74ee5a68ea940a94cfd651d89ba54caa9cf44360d84d55',
} satisfies Record<keyof typeof blobs, string>);
export const limits = Object.freeze({ maxRequests: 6, timeoutMs: 180_000, promptSeconds: 165 });
export type Evidence = { failure: Failure; diagnosis: Omit<Diagnosis, 'assessment'> };
export type Mode = 'fixture' | 'live';
export type RepairTask = ReturnType<typeof buildTask>;

export function attemptIdentity(mode: Mode) {
  const incident = incidentKey({ repoId: repositoryId, ...seed });
  return { incident, attemptId: hash(`${mode}:${incident}:1`) };
}

// Reconstruct the whole reviewed historical observation, including absent
// paths, codes and truncation. Never use a caller's log or summary as a prompt.
function historicalEvidence(mode: Mode, confidence: unknown): Evidence {
  const failure: Failure = {
    repoId: repositoryId, runId: seed.runId, attempt: seed.attempt, sha: seed.sha, branch: hash(seed.branch),
    workflow: seed.workflow, number: 1, failed: true, truncated: false,
    jobs: [{ id: seed.job, steps: [4], log: { truncated: false, redactedLines: 15,
      observations: [170, 179].map(line => ({ line, signal: 'test', code: null, path: null })) } }],
  };
  // Preserve the reviewed v1 receipt and its digest. New triage output is not
  // interchangeable with this historical authorization input.
  const diagnosis: Evidence['diagnosis'] = {
    incident: incidentKey(failure), classification: 'test',
    hypothesis: 'A test expectation may disagree with the observed behavior.',
    support: [`job:${seed.job}:line:170:0`, `job:${seed.job}:line:179:1`], contradictions: [],
    confidence: mode === 'fixture' && confidence === 'high' ? 'high' : 'medium',
    uncertainty: 'Pattern matches only. No reproduction or source inspection was performed.',
    reproduction: [`Use an isolated checkout at ${failure.sha}.`,
      `Review workflow ${failure.workflow}, attempt ${failure.attempt}; reproduce the cited failed steps without credentials.`],
    paths: [], nextAction: 'reproduce_in_isolation', status: 'diagnosed', reasons: [],
  };
  return { failure, diagnosis };
}

export function buildTask(evidence: Evidence, mode: Mode) {
  if (mode !== 'fixture' && mode !== 'live') throw new Error('Unauthorized mode');
  const expected = historicalEvidence(mode, evidence?.diagnosis?.confidence);
  if (!isDeepStrictEqual(evidence, expected)) throw new Error('Unauthorized incident or diagnosis');
  const { diagnosis, failure } = expected;
  const { incident, attemptId } = attemptIdentity(mode);
  return {
    version: 2, mode, seeded: true, repository, repositoryId, incident, ...seed,
    failureId: hash(JSON.stringify(failure)), sourceSnapshot: reviewedSha256,
    diagnosisId: hash(JSON.stringify(diagnosis)), evidence: diagnosis.support, hypothesis: diagnosis.hypothesis,
    confidence: diagnosis.confidence, uncertainty: diagnosis.uncertainty,
    attemptId, repairAttempt: 1, maxAttempts: 1, allowed: [source],
    protected: ['.github/', '.git/', '.omega/', 'AGENTS.md', 'test/', '.env*', 'package*.json',
      '*lock*', 'tsconfig*', 'sonar*', 'auth*', 'security*', 'all other files'],
    maxFiles: 1, maxLines: 2, ...limits, publication: 'never',
    reproduce: 'currency-assertions', verify: ['strict-compile', 'currency-assertions', 'currency-boundaries'],
    output: 'tirion-result-json-v1',
  };
}

export function validateTask(input: unknown, evidence: Evidence, mode: Mode): RepairTask {
  const expected = buildTask(evidence, mode);
  if (!isDeepStrictEqual(input, expected)) throw new Error('Invalid repair contract');
  return expected;
}

// Restore and low-level launch must not need to trust a mutable WatchStore.
export function canonicalTask(input: RepairTask, mode: Mode): RepairTask {
  return validateTask(input, historicalEvidence(mode, input?.confidence), mode);
}

export function taskDigest(task: RepairTask): string {
  return hash(JSON.stringify(canonicalTask(task, task.mode)));
}
