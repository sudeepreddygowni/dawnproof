import type { Target } from './connected.js';
import { hash } from './fixture.js';
import { repository, repositoryId } from './github-http.js';
import type { CiEvidence } from './hosted-ci.js';
import { seed } from './seeded.js';
import { issueLimit, organization, projectKey, receiptTime, validConditions, validMeasures, type GateCondition } from './sonar.js';

export type Status = 'passed' | 'failed' | 'pending' | 'stale' | 'unavailable';
type Observation = {
  branch: string; sha: string | null; collectedAt: string; status: Status; reason: string;
  retryAt?: number | undefined;
};
export type Hosted = Observation & {
  source: 'github'; runId: number | null; workflowId: number | null; attempt: number | null;
  seeded?: boolean; headSha?: string; workflowPath?: string; checkoutSha?: string;
};
export type Finding = { key: string; rule: string; path: string | null; severity: string; type: string; line?: number };
export type Quality = Observation & {
  source: 'sonar'; analysisId: string | null; gate: string | null; metrics: Record<string, number>;
  projectKey?: string; organization?: string; analyzedAt?: string | null;
  issues: readonly Finding[]; conditions?: readonly GateCondition[];
};
export type Local = {
  candidateId: string; sourceRevision: string; candidateRevision: string | null;
  simulated: boolean; status: 'pending' | 'failed' | 'passed';
  digest: string | null; sourceHash: string | null; testBlob: string | null;
  compiled: boolean; originalPassed: boolean; protectedPathsIntact: boolean;
};
export const revision = (sha: unknown): sha is string => typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha);
export const digest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const id = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
export const analysisKey = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,128}$/.test(value) &&
  !/^(?:gh[pousr]_|github_pat_|gsk_|sk-|AKIA|squ_|sqp_|sqa_)/i.test(value);

export type Phase = 'not_started' | 'local_pending' | 'local_failed' | 'local_passed' | 'ci_pending' | 'ci_failed' |
  'ci_passed' | 'sonar_pending' | 'sonar_failed' | 'sonar_passed' | 'remote_unavailable' | 'remote_stale' |
  'verified' | 'human_review';

function qualityProject(check: Quality): boolean {
  return check.source === 'sonar' && check.projectKey === projectKey && check.organization === organization;
}

export function distinctFindings(issues: readonly Finding[]): boolean {
  if (!Array.isArray(issues) || issues.length > issueLimit) return false;
  const keys = new Set<string>();
  for (const issue of issues) {
    if (!analysisKey(issue?.key) || keys.has(issue.key)) return false;
    keys.add(issue.key);
  }
  return true;
}

// Analysis time can predate a fresh observation of an unchanged branch. It cannot
// postdate the receipt, and a failed gate needs the same identity as a passing one.
function qualityPhase(check: Quality, collectedAt: number): Phase {
  if (!qualityProject(check)) return 'remote_unavailable';
  if (check.status === 'pending') return 'sonar_pending';
  if (!check.sha || !analysisKey(check.analysisId) || !check.analyzedAt || !validMeasures(check.metrics) ||
      !validConditions(check.gate, check.conditions) || !distinctFindings(check.issues)) return 'remote_unavailable';
  const analyzedAt = receiptTime(check.analyzedAt);
  if (!Number.isFinite(analyzedAt) || analyzedAt > collectedAt) return 'remote_stale';
  if (check.status === 'failed' && check.gate === 'ERROR') return 'sonar_failed';
  if (check.status === 'passed' && check.reason === 'gate_ok' && check.gate === 'OK' && id(check.metrics.ncloc)) return 'sonar_passed';
  return 'remote_unavailable';
}

// Older collector receipts have no job detail. When supplied, it cannot contradict
// the verdict or omit/skip the required validation while still reporting green.
export function consistentJob(check: Hosted & Pick<CiEvidence, 'job' | 'runNumber'>) {
  if (check.runNumber !== undefined && !id(check.runNumber)) return false;
  const { job } = check;
  if (job === undefined) return true;
  if (!job || !id(job.id) || job.name !== 'check' || !Array.isArray(job.steps) || job.steps.length !== 9 ||
      job.steps[3]?.name !== 'Pin npm and check toolchain' || job.steps[4]?.name !== 'Install locked dependencies' ||
      job.steps[5]?.name !== 'Strict TypeScript build and offline tests') return false;
  let previous = 0;
  for (const [i, step] of job.steps.entries()) {
    if (!id(step?.number) || step.number <= previous || (i !== 6 && step.number !== previous + 1) ||
        !['failure', 'success', 'skipped'].includes(step.conclusion)) return false;
    previous = step.number;
  }
  return check.status === 'passed' ? job.conclusion === 'success' && job.steps.every(step => step.conclusion === 'success')
    : check.reason === 'required_checks_failed' && job.conclusion === 'failure' && job.steps.some(step => step.conclusion === 'failure');
}

// Do not echo unknown fields or malformed identifiers into stored verification results.
function candidateEvidence(local: Local | null): Local | null {
  if (!local || !digest(local.candidateId) || !revision(local.sourceRevision) ||
      !(local.candidateRevision === null || revision(local.candidateRevision)) ||
      !(local.digest === null || digest(local.digest)) || !(local.sourceHash === null || digest(local.sourceHash)) ||
      !(local.testBlob === null || revision(local.testBlob)) || !['pending', 'passed', 'failed'].includes(local.status) ||
      ![local.simulated, local.compiled, local.originalPassed, local.protectedPathsIntact].every(v => typeof v === 'boolean')) return null;
  const { candidateId, sourceRevision, candidateRevision, simulated, status, digest: patch, sourceHash, testBlob,
    compiled, originalPassed, protectedPathsIntact } = local;
  return { candidateId, sourceRevision, candidateRevision, simulated, status, digest: patch, sourceHash, testBlob,
    compiled, originalPassed, protectedPathsIntact };
}

// Inputs are independent receipts from the verifier and trusted collectors, never
// worker output. Only the publication boundary may bind a local digest to a SHA.
export function verify(local: Local | null, branch: string, at: number, ci?: Hosted, sonar?: Quality, candidateBranch?: string) {
  if (!Number.isSafeInteger(at) || !Number.isFinite(new Date(at).getTime())) throw new Error('Invalid verification clock');
  const phases: Phase[] = ['not_started'];
  function finish(state: Phase) {
    if (phases.at(-1) !== state) phases.push(state);
    return { state, phases, verifiedAt: new Date(at).toISOString(), candidate: candidateEvidence(local),
      ciRun: id(ci?.runId) ? ci.runId : null, analysis: analysisKey(sonar?.analysisId) ? sonar.analysisId : null };
  }
  if (!local) return finish('not_started');
  phases.push('local_pending');
  if (local.status === 'pending') return finish('local_pending');
  if (local.status !== 'passed' || !revision(local.sourceRevision) || !digest(local.candidateId) ||
      !digest(local.digest) || !digest(local.sourceHash) || !revision(local.testBlob) ||
      local.compiled !== true || local.originalPassed !== true || local.protectedPathsIntact !== true) return finish('local_failed');
  phases.push('local_passed');
  const candidate = candidateBranch !== undefined;
  const supported = candidate ? branch === candidateBranch && /^dawnproof\/candidate-[0-9a-f]{24}$/.test(branch) : branch === 'main';
  if (local.simulated !== false || !local.candidateRevision || !supported) return finish('human_review');
  if (!revision(local.candidateRevision) || local.sourceRevision === local.candidateRevision ||
      local.candidateRevision === seed.sha) return finish('remote_stale');
  for (const source of ['github', 'sonar'] as const) {
    const check = source === 'github' ? ci : sonar;
    const pending = source === 'github' ? 'ci_pending' : 'sonar_pending';
    phases.push(pending);
    if (!check || check.status === 'unavailable' || check.retryAt !== undefined) return finish('remote_unavailable');
    const time = receiptTime(check.collectedAt);
    if (check.source !== source || check.status === 'stale' || check.branch !== branch ||
        (check.sha !== null && check.sha !== local.candidateRevision) || !Number.isFinite(time) || time > at ||
        at - time > 300_000) {
      return finish('remote_stale');
    }
    if (check.source === 'sonar') {
      const phase = qualityPhase(check, time);
      if (phase !== 'sonar_passed') return finish(phase);
      phases.push(phase);
      continue;
    }
    if (check.status === 'pending') return finish(pending);
    // Bind failures as strictly as passes. A PR head alone is not a checkout.
    if (!check.sha || !id(check.runId) || !id(check.attempt) || check.runId === seed.runId || check.seeded !== false ||
        check.headSha !== local.candidateRevision || ((candidate || check.checkoutSha !== undefined) && check.checkoutSha !== check.sha) ||
        check.workflowId !== 457728724 || check.workflowPath !== '.github/workflows/ci.yml' || !consistentJob(check)) {
      return finish('remote_unavailable');
    }
    if (check.status === 'failed') return finish('ci_failed');
    if (check.status !== 'passed' || check.reason !== 'required_checks_passed') return finish('remote_unavailable');
    phases.push('ci_passed');
  }
  return finish('verified');
}

export type Incident = {
  key: string; repository: string; source: 'github' | 'sonar'; revision: string; discoveredAt: string;
  reference: string; category: string; severity: string | null; scope: string[];
  location?: string | null; impact?: string;
  resolution?: { reference: string; at: string };
  eligibility: 'diagnosis' | 'human_review' | 'unsupported' | 'stale' | 'fixture_only' | 'seed_review';
  state: 'blocked' | 'review' | 'stale' | 'local_passed' | 'rejected' | 'quarantined';
};

export function failedWorkflow(ci: Hosted, head: string): Incident[] {
  return workflowIncidents(ci, head);
}

function workflowIncidents(ci: Hosted, head: string, target?: Target): Incident[] {
  if (target && (ci.branch !== target.branch || ci.workflowId !== target.workflowId || ci.headSha !== ci.sha ||
      ci.reason !== 'workflow_failed' || ci.sha !== head)) return [];
  if (ci.status !== 'failed' || !revision(ci.sha) || !id(ci.workflowId) || !id(ci.runId) || !id(ci.attempt)) return [];
  const reference = `workflow:${ci.workflowId}:run:${ci.runId}:attempt:${ci.attempt}`;
  const current = ci.sha === head;
  return [{ key: hash(`${target?.repositoryId ?? repositoryId}:${reference}:${ci.sha}`), repository: target?.repository ?? repository,
    source: 'github', revision: ci.sha, discoveredAt: ci.collectedAt, reference, category: 'workflow_failure', severity: null, scope: [],
    eligibility: target ? 'human_review' : current ? 'diagnosis' : 'stale', state: target ? 'review' : current ? 'blocked' : 'stale' }];
}

// Never persist descriptions or general paths. Even an eligible issue is
// diagnosis-only: no autonomous edit scope has been approved for SonarQube.
export function qualityIncidents(report: Quality, head: string): Incident[] {
  if (!qualityProject(report) || report.branch !== 'main') return [];
  return findings(report, head);
}

export function monitorIncidents(target: Target, head: string, ci?: Hosted, sonar?: Quality): Incident[] {
  const result = ci ? workflowIncidents(ci, head, target) : [];
  if (sonar && sonar.source === 'sonar' && sonar.branch === target.branch && sonar.projectKey === target.project &&
      sonar.organization === target.organization && sonar.sha === head && sonar.status !== 'stale') {
    result.push(...findings(sonar, head, target));
  }
  return result;
}

function findings(report: Quality, head: string, target?: Target): Incident[] {
  const sha = report.sha;
  if (!revision(sha) || !analysisKey(report.analysisId)) return [];
  const seen = new Set<string>();
  const result: Incident[] = [];
  for (const issue of report.issues) {
    if (!analysisKey(issue.key)) continue;
    const key = hash(`${target?.repositoryId ?? repositoryId}:sonar:${sha}:${issue.key}`);
    if (seen.has(key)) continue;
    seen.add(key);
    const rule = /^typescript:S\d{1,6}$/.test(issue.rule) ? issue.rule : 'unsupported';
    const severity = ['INFO', 'MINOR', 'MAJOR', 'CRITICAL', 'BLOCKER', 'LOW', 'MEDIUM', 'HIGH'].includes(issue.severity)
      ? issue.severity : null;
    const narrow = ['typescript:S1128', 'typescript:S1481'].includes(rule) && issue.type === 'CODE_SMELL';
    const safe = ['src/currency.ts', 'src/calculation.ts'].includes(issue.path ?? '') &&
      ['INFO', 'MINOR', 'LOW'].includes(severity ?? '');
    const stale = head !== sha || report.status === 'stale';
    const boundGate = (report.status === 'passed' && report.gate === 'OK') ||
      (report.status === 'failed' && report.gate === 'ERROR');
    const eligibility = stale ? 'stale' : target ? 'human_review' : !narrow ? 'unsupported' :
      safe && boundGate ? 'diagnosis' : 'human_review';
    result.push({ key, repository: target?.repository ?? repository, source: 'sonar', revision: sha, discoveredAt: report.collectedAt,
      reference: `analysis:${report.analysisId}:issue:${hash(issue.key)}`, category: rule, severity,
      impact: ['CODE_SMELL', 'BUG', 'VULNERABILITY'].includes(issue.type) ? issue.type : 'unknown',
      location: issue.path && ['src/github.ts', 'src/evidence.ts', 'src/currency.ts', 'src/calculation.ts'].includes(issue.path)
        ? issue.path + (id(issue.line) ? `:${issue.line}` : '') : null,
      scope: [], eligibility, state: stale ? 'stale' : eligibility === 'diagnosis' ? 'blocked' : 'review' });
  }
  return result;
}
