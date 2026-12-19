import { hash } from './fixture.js';
import { collectCI, type CiEvidence } from './hosted-ci.js';
import type { PublicationPlan } from './publication.js';
import { collectSonar, receiptTime, type SonarEvidence } from './sonar.js';
import { verify, type Local } from './verification.js';

// Both capabilities are read-only and independent of the publication writer.
// No run ID filter: it would hide a later run on the same candidate SHA.
export type CandidateReaders = {
  ci: (branch: string, sha: string) => Promise<CiEvidence>;
  sonar: (branch: string, sha: string) => Promise<SonarEvidence>;
};
export function candidateReaders(github: typeof fetch, sonar: typeof fetch, taskId?: string): CandidateReaders {
  return {
    ci: (branch, sha) => collectCI(branch, sha, github),
    sonar: (branch, sha) => collectSonar(branch, sha, sonar, taskId),
  };
}

// Called after independent ref/commit reconciliation, not on worker reports.
// Each collector already re-reads its own latest result. Cross-check both again
// before promoting success, since either service may change during the other read.
export async function collectCandidate(plan: PublicationPlan, local: Local, readers: CandidateReaders) {
  const { fingerprint, ...scope } = plan;
  const { branch, sha } = plan;
  if (hash(JSON.stringify(scope)) !== fingerprint || local.candidateRevision !== null || local.simulated !== false ||
      local.digest !== plan.patch || local.sourceHash !== plan.code || local.candidateId !== plan.candidateId ||
      local.sourceRevision !== plan.parent || local.testBlob !== plan.testBlob) throw new Error('Unbound candidate');
  const bound = { ...local, candidateRevision: sha };
  const read = async () => {
    const ci = structuredClone(await readers.ci(branch, sha));
    const sonar = structuredClone(await readers.sonar(branch, sha));
    if (sonar.analyzedAt && receiptTime(sonar.analyzedAt) < receiptTime(plan.commitDate)) {
      sonar.status = 'stale';
      sonar.reason = 'analysis_before_commit';
    }
    return { ci, sonar };
  };
  const first = await read();
  const evaluate = ({ ci, sonar }: typeof first) => ({ ...verify(bound, branch, Date.now(), ci, sonar, branch), ci, sonar });
  const preliminary = evaluate(first);
  if (preliminary.state !== 'verified') return preliminary;
  const current = await read();
  const { ci, sonar } = current;
  if (ci.runId !== first.ci.runId || ci.attempt !== first.ci.attempt || ci.runNumber !== first.ci.runNumber ||
      ci.job?.id !== first.ci.job?.id) {
    ci.status = 'stale';
    ci.reason = 'superseded';
  }
  if (sonar.analysisId !== first.sonar.analysisId || sonar.analyzedAt !== first.sonar.analyzedAt) {
    sonar.status = 'stale';
    sonar.reason = 'superseded';
  }
  return evaluate(current);
}
