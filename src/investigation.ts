import { findings, safeLocation, type Detail, type Failure } from './evidence.js';
import { hash } from './fixture.js';
import { incidentKey } from './store.js';

// Closed set: an observed symptom, a discriminator and one competing explanation.
// None of these checks is an executable command or permission to obtain new data.
const leads = {
  logic_regression: ['A runtime exception may reflect changed logic.', 'Trace the first failing source frame against the previous input contract.', 'The caller may have supplied an invalid value.'],
  assertion_failure: ['Observed behavior may disagree with an expectation.', 'Compare the failing input and its boundary neighbors with the unchanged assertion.', 'The fixture or expectation may be stale.'],
  typescript_compilation: ['The compiler may have rejected a source type.', 'Compare the cited declaration and call site with the last passing types.', 'Dependency declarations or flags may have changed.'],
  syntax: ['The parser may have rejected a source construct.', 'Check delimiters and grammar around the cited source line.', 'The parser version may not support the syntax.'],
  build_configuration: ['Build setup may have prevented compilation.', 'Compare build configuration metadata with the passing revision.', 'A downstream compiler failure may be summarized here.'],
  dependency_incompatibility: ['A version constraint may not be satisfied.', 'Compare required engine and peer versions with the pinned versions.', 'The runner toolchain may have drifted.'],
  dependency_resolution: ['A required package may not have resolved.', 'Check the named dependency against the locked graph.', 'Registry availability may have changed.'],
  lint: ['A lint rule may have reported a violation.', 'Review the rule identifier against the unchanged lint policy.', 'A lint plugin may have changed.'],
  formatting: ['Formatting may differ from project style.', 'Compare the formatter version with the last passing check.', 'Line endings may differ on the runner.'],
  environment_configuration: ['A required setting may be unavailable.', 'Check required setting names and scope, never their values.', 'The job may have used an unexpected environment.'],
  missing_secret: ['A required secret binding may be missing.', 'Ask an authorized owner to verify binding presence only.', 'Branch policy may intentionally withhold the binding.'],
  authentication: ['Access may have been denied.', 'Ask an authorized owner to review permission metadata only.', 'A service policy may have changed.'],
  infrastructure: ['The runner may have been interrupted.', 'Review the runner lifecycle around the failed step.', 'The job may have been cancelled externally.'],
  network: ['A connection may have failed.', 'Compare connectivity events with adjacent runner failures.', 'The configured endpoint may be wrong.'],
  resource_exhaustion: ['A resource limit may have been reached.', 'Compare peak usage with the unchanged runner quota.', 'An unrelated process may have consumed capacity.'],
  timeout: ['A time budget may have expired.', 'Compare the failed step duration with its prior passing duration.', 'An upstream service may have stalled.'],
  potential_flaky_test: ['The symptom may be intermittent.', 'Compare outcomes on the same revision and environment before attributing flakiness.', 'An environment change may explain the retry.'],
  security_finding: ['A scanner may have reported a security issue.', 'Refer the exact scanner receipt to the security owner.', 'The finding may predate this revision.'],
  sonarqube_gate: ['A quality threshold may have failed.', 'Compare the analysis revision and failed condition with the intended gate.', 'The analysis may be stale or for a different branch.'],
  unknown: ['The observations do not isolate a cause.', 'Obtain bounded failed-job evidence for the exact revision.', 'An earlier step may have hidden the first failure.'],
} as const satisfies Record<Detail, readonly [string, string, string]>;

type Finding = ReturnType<typeof findings>[number];
export type Precedent = { incident: string; relation: 'same_revision' | 'similar_symptom'; signatures: string[] };

// Signature is for similarity only, never deduplication or supersession. A job
// log is not a step log: retain all failed steps, not a fabricated assignment.
export function clusters(failure: Failure) {
  const groups = new Map<string, Finding[]>();
  for (const item of findings(failure)) {
    const key = hash(JSON.stringify([item.detail, item.code, item.exception, item.path, item.sourceLine,
      item.stack?.path, item.stack?.sourceLine, item.failedSteps, item.path || item.code || item.stack ? null : item.jobId]));
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return [...groups].map(([signature, group]) => ({ signature, detail: group[0]!.detail,
    refs: group.map(item => item.ref), jobs: [...new Set(group.map(item => item.jobId))],
    failedSteps: group[0]!.failedSteps, frame: group[0]!.path, sourceLine: group[0]!.sourceLine ?? null,
    stackFrames: group.flatMap(item => item.stack ? [{ jobId: item.jobId, ...item.stack }] : []) }));
}

export function watchSummary(failure: Failure) {
  const groups = clusters(failure);
  const details = [...new Set(groups.map(g => g.detail))];
  const detail: Detail = details.length === 1 ? details[0]! :
    details.length === 2 && details.includes('potential_flaky_test') && details.includes('assertion_failure')
      ? 'potential_flaky_test' : 'unknown';
  const privileged = details.some(d => ['security_finding', 'authentication', 'missing_secret'].includes(d));
  const severity = privileged ? 'high' : !groups.length ? 'unknown' :
    details.every(d => d === 'formatting' || d === 'lint') ? 'low' : 'medium';
  const incomplete = failure.truncated || failure.jobs.some(job => !job.log || job.log.truncated || !job.steps.length);
  const missing = [
    ...(!groups.length ? ['typed failure observation'] : []),
    ...(incomplete ? ['complete failed jobs, steps and logs'] : []),
    ...(!groups.some(g => g.frame) ? ['grounded source frame'] : []),
    'independent reproduction', 'source inspection',
  ];
  const nextInspection = incomplete || !groups.length ? leads.unknown[1] :
    detail === 'unknown' ? 'Separate the first failure in each cited job from downstream symptoms.' : leads[detail][1];
  return { incident: incidentKey(failure), workflow: failure.workflow, branch: failure.branch, incomplete, missing, nextInspection,
    repoId: failure.repoId, sha: failure.sha, runId: failure.runId, attempt: failure.attempt,
    detail, severity, groups, impact: { failedJobs: failure.jobs.length,
      failedSteps: failure.jobs.reduce((count, job) => count + job.steps.length, 0), productionImpact: 'not_observed' } };
}

export function protectedTarget(path: string) {
  return !safeLocation(path) || !path.startsWith('src/') ||
    /(?:^|[./_-])(?:tests?|specs?|fixtures?|config|env|workflows?|credentials?|auth|security|secrets?|sonar|ci)(?:[./_-]|$)/i.test(path);
}

export function investigate(failure: Failure, reasons: string[], history: Precedent[]) {
  const watch = watchSummary(failure);
  const findingsByKind = [...new Set(watch.groups.map(g => g.detail))];
  const hypotheses = findingsByKind.slice(0, 3).map(kind => {
    const [claim, inspection, alternative] = leads[kind];
    // A counterexample to one hypothesis can support its competitor. The
    // provider's own support/contradictions remain separate on the diagnosis.
    const support = watch.groups.filter(g => g.detail === kind).flatMap(g => g.refs);
    const counter = watch.groups.flatMap(g => g.refs).filter(ref => !support.includes(ref));
    return { kind, claim, support, contradictions: counter, alternative, inspection,
      uncertainty: counter.length ? 'competing_evidence' : 'not_reproduced' };
  });
  const nextInspection = history.length && !watch.incomplete && watch.detail !== 'unknown' && watch.severity !== 'high'
    ? 'Compare the recurring signature with the previous occurrence before attributing a new regression.'
    : watch.nextInspection;
  return { ...watch, history, hypotheses, nextInspection,
    actionability: reasons.length ? 'human_review' : 'isolated_investigation',
    confidenceBasis: reasons.length ? [...reasons] : ['Consistent cited jobs and one source location; no reproduction.'],
    causeConfirmed: false, alternative: leads[watch.detail][2] };
}
