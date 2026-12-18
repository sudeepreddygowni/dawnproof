import { repository, repositoryId } from './github-http.js';
import type { WatchStore } from './watch-store.js';

// An offline join, not an attestation. A future trusted collector must supply
// the current head, latest required workflow attempt and analysis independently
// of the two responses being evaluated. Branch scope only; no PR fallback.
export type RevisionTarget = {
  sha: string; branch: string; headSha: string;
  workflowId: number; runId: number; attempt: number; analysisId: string;
};
export type Observations = {
  target: RevisionTarget;
  run: unknown;
  jobs: unknown;
  analysis: unknown;
  // Bind the gate response to the analysisId used in the request, not just a branch.
  gate: unknown;
};

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
function sameRepository(value: unknown) {
  const repo = record(value);
  return repo.id === repositoryId && repo.full_name === repository;
}

type Check = 'passed' | 'failed' | 'unverified';
function hostedChecks({ target, run, jobs }: Observations): Check {
  const row = record(run);
  if (![target.workflowId, target.runId, target.attempt].every(positive) ||
      !sameRepository(row.repository) || !sameRepository(row.head_repository) ||
      row.head_sha !== target.sha || row.head_branch !== target.branch || row.workflow_id !== target.workflowId ||
      row.id !== target.runId || row.run_attempt !== target.attempt || row.status !== 'completed') return 'unverified';
  if (row.conclusion === 'failure') return 'failed';
  const page = record(jobs);
  if (row.conclusion !== 'success' || !Array.isArray(page.jobs) || page.total_count !== page.jobs.length ||
      !page.jobs.length || page.jobs.length > 75) return 'unverified';
  // The required job comes from .github/workflows/ci.yml. A skipped job
  // can accompany a green workflow; never accept it as a test pass.
  const rows = page.jobs.map(record);
  if (rows.filter(job => job.name === 'check').length !== 1 || rows.some(job =>
    job.run_id !== target.runId || job.run_attempt !== target.attempt || job.head_sha !== target.sha ||
    job.status !== 'completed' || job.conclusion !== 'success')) return 'unverified';
  const steps = rows.find(job => job.name === 'check')?.steps;
  if (!Array.isArray(steps) || !steps.some(step => record(step).name === 'Strict TypeScript build and offline tests' &&
      record(step).conclusion === 'success')) return 'unverified';
  return 'passed';
}

function qualityGate({ target, analysis, gate }: Observations): Check {
  const scan = record(analysis);
  const response = record(gate);
  if (typeof target.analysisId !== 'string' || !/^[\w-]{1,128}$/.test(target.analysisId) ||
      scan.projectKey !== 'sudeepreddygowni_dawnproof' || scan.branch !== target.branch ||
      scan.revision !== target.sha || scan.analysisId !== target.analysisId ||
      response.analysisId !== target.analysisId) return 'unverified';
  const status = record(response.projectStatus).status;
  return status === 'OK' ? 'passed' : status === 'ERROR' ? 'failed' : 'unverified';
}

export function revisionChecks(input?: Observations) {
  const target = input?.target;
  if (!input || !target || typeof target.sha !== 'string' || !/^[0-9a-f]{40}$/.test(target.sha) ||
      target.sha !== target.headSha || typeof target.branch !== 'string' || !/^[\w.-][\w./-]{0,99}$/.test(target.branch) ||
      /\.\.|\/\//.test(target.branch)) {
    return { revision: null, ci: 'unverified', sonar: 'unverified' } as const;
  }
  return { revision: target.sha, ci: hostedChecks(input), sonar: qualityGate(input) };
}

// Only counts from the bounded inspection window, never logs, branch labels,
// model text, session data, or a publication/launch decision.
export function morningReport(store: WatchStore, input?: Observations) {
  const { incidents, polls } = store.inspect();
  const { due, reason } = store.previewSchedule();
  const checks = revisionChecks(input);
  return {
    kind: 'offline_preview', at: new Date(store.now()).toISOString(), repository,
    schedule: { due, reason, unattended: false },
    recent: {
      polls: polls.length, completed: polls.filter(poll => poll.state === 'completed').length,
      incidents: incidents.length, diagnosed: incidents.filter(item => item.state === 'diagnosed').length,
      review: incidents.filter(item => item.state === 'needs_human' || item.state === 'blocked').length,
    },
    checks, liveRepair: 'blocked', remoteVerification: 'not_attested',
  } as const;
}
