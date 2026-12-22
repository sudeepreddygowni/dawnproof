import type { Outcome } from './ledger.js';
import { assertion, canonicalTask, source, taskDigest, type RepairTask } from './task.js';
import type { Workspace } from './workspace.js';

// A projection of the pinned v2 contract, never an alternative task or grant.
// Keep the reviewed observation distinct from the explanation to investigate.
export function planRepair(input: RepairTask) {
  const task = canonicalTask(input, input.mode);
  return {
    version: 1, taskDigest: taskDigest(task), incident: task.incident, revision: task.sha,
    diagnosis: task.diagnosisId, evidence: task.evidence,
    observation: 'The unchanged assertion for three dollars expected 300 cents but received 30.',
    hypothesis: task.hypothesis, confidence: task.confidence, uncertainty: task.uncertainty,
    investigation: 'Compare the exported behavior with every assertion. Distinguish an implementation defect from a conflicting requirement.',
    stop: ['conflicting_requirements', 'insufficient_evidence', 'scope_exceeded', 'unauthorized_access'],
    read: [source, assertion], write: task.allowed, protected: task.protected,
    budget: { attempt: task.repairAttempt, attempts: task.maxAttempts, files: task.maxFiles, lines: task.maxLines,
      requests: task.maxRequests, promptSeconds: task.promptSeconds, timeoutMs: task.timeoutMs },
    reproduce: task.reproduce, checks: task.verify, publication: task.publication,
  } as const;
}

// Derive feedback from the same committed decision on replay. No second effect,
// free-form worker output, repair instructions or implicit retry authorization.
type EvidenceEvent = { seq: number; kind: string; detail: unknown };
export function repairFeedback(outcome: Outcome | 'pending', events: readonly EvidenceEvent[]) {
  const last = (kind: string) => events.findLast(event => event.kind === kind);
  const evidence = ['task', 'before', 'launch.claimed', 'worker.started', 'receipt', 'patch', 'after', 'terminal']
    .flatMap(kind => {
      const event = last(kind);
      return event ? [{ kind, seq: event.seq }] : [];
    });
  const decision = (action: 'abstain' | 'reassess' | 'escalate' | 'human_review', reason: string,
    next: string, failedChecks: string[] = []) => ({ action, reason, next, failedChecks, evidence, retry: false });
  switch (outcome) {
    case 'candidate_local_pass_remote_unverified':
      return decision('human_review', 'local_only', 'review_candidate_without_publication');
    case 'stale': return decision('abstain', 'superseded_or_missing', 'obtain_current_failure_evidence');
    case 'reproduction_failed': return decision('abstain', 'not_reproduced', 'confirm_original_failure_in_isolation');
    case 'verification_failed': {
      const checks = last('after')?.detail as ReturnType<Workspace['check']> | undefined;
      const patch = last('patch')?.detail as { sourceHash?: unknown } | undefined;
      const incomplete = () => decision('escalate', 'incomplete_verification', 'inspect_verifier_and_input_integrity');
      if (!checks?.sourceHash || checks.sourceHash !== patch?.sourceHash || checks.regression?.cases !== 6) return incomplete();
      const failures: string[] = [];
      for (const [check, name] of [[checks.compile, 'strict-compile'], [checks.test, 'currency-assertions'],
        [checks.regression, 'currency-boundaries']] as const) {
        if (check?.command !== name || check.exit === null || check.passed !== (check.exit === 0)) return incomplete();
        if (!check.passed) failures.push(name);
      }
      if (!failures.length) return incomplete();
      if (!checks.compile.passed) return decision('reassess', 'compile_failed', 'review_compiler_failure_without_relaxing_checks', failures);
      return checks.test.passed ? decision('reassess', 'boundary_regression', 'review_unseen_input_behavior', failures)
        : decision('reassess', 'original_assertions_failed', 'compare_failure_with_original_and_revisit_hypothesis', failures);
    }
    case 'repair_failed': {
      const result = last('receipt')?.detail as { status?: unknown; permissionDenied?: unknown } | undefined;
      if (result?.permissionDenied === true) return decision('escalate', 'permission_denied', 'review_isolation_and_scope');
      if (result?.status === 'blocked') return decision('abstain', 'worker_abstained', 'review_evidence_and_scope');
      return decision('escalate', 'unconfirmed_worker_result', 'inspect_execution_receipt');
    }
    case 'quarantined': return decision('escalate', 'ambiguous_writer', 'reconcile_private_ledger');
    case 'policy_rejected': return decision('escalate', 'integrity_or_policy_mismatch', 'inspect_patch_and_protected_inputs');
    case 'blocked': return decision('abstain', 'execution_blocked', 'review_admission_and_cancellation');
    case 'pending': return decision('abstain', 'unfinished', 'reconcile_private_ledger');
    default: return decision('escalate', 'unresolved', 'request_operator_review');
  }
}
