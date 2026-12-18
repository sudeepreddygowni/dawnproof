import { isDeepStrictEqual } from 'node:util';
import { readDiagnosis, type Diagnosis } from '../diagnosis.js';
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
export type Evidence = { failure: Failure; diagnosis: Diagnosis };
export type Mode = 'fixture' | 'live';
export type RepairTask = ReturnType<typeof buildTask>;

export function attemptIdentity(mode: Mode) {
  const incident = incidentKey({ repoId: repositoryId, ...seed });
  return { incident, attemptId: hash(`${mode}:${incident}:1`) };
}

// Reconstruct from the approved incident rather than accepting caller-selected
// paths, executables, budgets or model text. This policy only supports one seed.
export function buildTask({ failure, diagnosis }: Evidence, mode: Mode) {
  if (!['fixture', 'live'].includes(mode) || failure.repoId !== repositoryId || !failure.failed ||
      failure.runId !== seed.runId || failure.sha !== seed.sha || failure.attempt !== seed.attempt ||
      failure.workflow !== seed.workflow || failure.branch !== hash(seed.branch) || failure.number !== 1 ||
      failure.jobs.length !== 1 || failure.jobs[0]?.id !== seed.job || !isDeepStrictEqual(failure.jobs[0].steps, [4])) {
    throw new Error('Unauthorized incident');
  }
  const validated = readDiagnosis(failure, JSON.stringify(diagnosis));
  if (validated.status !== 'diagnosed' || validated.classification !== 'test' ||
      !isDeepStrictEqual(validated, diagnosis) || !validated.support.every(ref =>
        [`job:${seed.job}:line:170:0`, `job:${seed.job}:line:179:1`].includes(ref))) {
    throw new Error('Unsupported diagnosis');
  }
  const { incident, attemptId } = attemptIdentity(mode);
  return {
    version: 1, mode, seeded: true, repository, repositoryId, incident, ...seed,
    diagnosisId: hash(JSON.stringify(validated)), evidence: validated.support, hypothesis: validated.hypothesis,
    attemptId, allowed: [source],
    protected: ['.github/', '.git/', '.omega/', 'AGENTS.md', 'test/', '.env*', 'package*.json',
      '*lock*', 'tsconfig*', 'sonar*', 'auth*', 'security*', 'all other files'],
    maxFiles: 1, maxLines: 2, timeoutMs: 300_000, maxRequests: 12, publication: 'never',
    reproduce: 'currency-assertions', verify: ['strict-compile', 'currency-assertions'],
    output: 'tirion-result-json-v1',
  };
}

export function validateTask(input: unknown, evidence: Evidence, mode: Mode): RepairTask {
  const expected = buildTask(evidence, mode);
  if (!isDeepStrictEqual(input, expected)) throw new Error('Invalid repair contract');
  return expected;
}
