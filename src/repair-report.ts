import { hash } from './fixture.js';
import type { Poll } from './night-state.js';
import { attemptIdentity, source } from './repair/task.js';
import { digest, revision, type Local } from './verification.js';

const count = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
const date = (s?: string | null) => s && Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : null;
const classification = new Set(['success', 'failure', 'permission_fail', 'cancelled', 'budget_cap', 'incomplete',
  'connection_lost', 'structured_output_invalid', 'timeout', 'launch_failed', 'unconfirmed_session', 'nonzero', 'invalid']);

export function tirionReport(live: boolean, polls: Poll[]) {
  const reservation = live ? polls.find(p => p.reservation?.attempt === attemptIdentity('live').attemptId &&
    digest(p.reservation.authorizationRef)) : undefined;
  const repair = reservation?.repair;
  const launched = repair?.simulated === false && repair.incident === reservation?.reservation?.attempt && repair.workerStarted;
  const worker = launched ? repair.worker : undefined;
  const session = worker?.session;
  const ambiguous = !!reservation && (!repair || repair.outcome === 'quarantined');
  const outcome = worker && classification.has(worker.classification) ? worker.classification : 'unconfirmed';
  return { enabled: !!reservation, runtimeAttempts: launched ? 1 : 0,
    outcome: ambiguous ? 'ambiguous' : launched ? outcome : 'not_launched',
    session: session && /^sess_[a-f0-9]{16}$/.test(session) ? session : null,
    model: worker?.model === 'gpt-6.3-astra' ? worker.model : null,
    provider: worker?.provider === 'openai_codex' ? worker.provider : null,
    started: date(worker?.started), ended: date(worker?.ended), exit: count(worker?.exit),
    durationMs: launched ? count(repair.durationMs) : null, modelSteps: count(worker?.modelSteps),
    modelRequests: count(worker?.requests), inputTokens: count(worker?.inputTokens),
    outputTokens: count(worker?.outputTokens), cost: count(worker?.estimatedUsdMicros),
    costUnit: 'estimated_USD_micros', subscriptionCoveredUsdMicros: count(worker?.subscriptionCoveredUsdMicros),
    permittedTools: ['read_slice', 'apply_patch'],
    blocker: ambiguous ? 'Ambiguous execution. Reconcile the private ledger; do not relaunch.' : reservation
      ? 'One reservation consumed. No automatic retry or publication.' : 'No attested live grant. Live repair and publication disabled.' };
}

// Project only the reviewed diff, not arbitrary strings even with a matching ledger hash.
export function candidateReport(p: Poll, candidate: Local) {
  const patch = p.repair?.patch;
  const feedback = p.repair?.feedback;
  const label = (v: string) => /^[a-z_]{1,64}$/.test(v) && !/secret|token|password|bearer|gh[pours]_/i.test(v) ? v : null;
  return { candidateId: digest(candidate.candidateId) ? candidate.candidateId : null, simulated: candidate.simulated,
    sourceRevision: revision(candidate.sourceRevision) ? candidate.sourceRevision : null,
    candidateRevision: revision(candidate.candidateRevision) ? candidate.candidateRevision : null, status: candidate.status,
    digest: digest(candidate.digest) ? candidate.digest : null, sourceHash: digest(candidate.sourceHash) ? candidate.sourceHash : null,
    testBlob: revision(candidate.testBlob) ? candidate.testBlob : null,
    compiled: candidate.compiled, originalPassed: candidate.originalPassed, protectedPathsIntact: candidate.protectedPathsIntact,
    reproduced: p.repair?.reproduced ?? null, regression: p.repair?.regression ?? null, cases: count(p.repair?.cases),
    files: digest(candidate.digest) ? [source] : [], publication: candidate.simulated ? 'prohibited' : 'not_authorized_in_shift',
    patch: candidate.status === 'passed' && patch && patch.length <= 2048 && hash(patch) === candidate.digest &&
      candidate.digest === '120cfea84d79b236dfa385205bcf1f6e9321da87044cdf0a116e1e2dca65a1b4' ? patch : null,
    durationMs: count(p.repair?.durationMs), checkMs: count(p.repair?.checkMs),
    planDigest: digest(p.repair?.planDigest) ? p.repair.planDigest : null,
    feedback: feedback ? { action: label(feedback.action), reason: label(feedback.reason), next: label(feedback.next),
      retry: false, failedChecks: feedback.failedChecks.filter(c => ['strict-compile','currency-assertions','currency-boundaries'].includes(c)),
      events: feedback.evidence.map(e => count(e.seq)) } : null };
}
