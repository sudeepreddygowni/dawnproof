import { GitHubError, GitHubHttp, repository, repositoryId } from './github-http.js';
import { seed } from './seeded.js';
import type { Target } from './connected.js';

// GitHub assigns the workflow ID independently of its mutable display name.
const required = { id: 457728724, path: '.github/workflows/ci.yml', name: 'Dawnproof CI', job: 'check' };
const demo = { id: seed.workflow, path: '.github/workflows/seeded.yml', name: 'Seeded demonstration defect', job: 'reproduce' };
const checkout = 'Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
const node = 'Run actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce';
const buildAndTest = 'Strict TypeScript build and offline tests';
const reproduce = 'Reproduce seeded currency defect';

type Step = { number: number; name: string; conclusion: 'success' | 'failure' | 'skipped' };
export type CiEvidence = {
  source: 'github'; branch: string; sha: string | null; collectedAt: string;
  status: 'passed' | 'failed' | 'pending' | 'stale' | 'unavailable'; reason: string;
  runId: number | null; attempt: number | null; workflowId: number | null; retryAt?: number;
  workflowPath?: string; runNumber?: number; headSha?: string; seeded?: boolean; checkoutSha?: string;
  job?: { id: number; name: string; conclusion: 'success' | 'failure'; steps: Step[] };
};

function check(condition: unknown): asserts condition {
  if (!condition) throw new GitHubError('invalid');
}
function object(raw: unknown) {
  check(raw && typeof raw === 'object' && !Array.isArray(raw));
  return raw as Record<string, unknown>;
}
function id(raw: unknown) {
  check(typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0);
  return raw;
}
function commit(raw: unknown) {
  check(typeof raw === 'string' && /^[0-9a-f]{40}$/.test(raw));
  return raw;
}
const pinned = { repository, repositoryId };
function sameRepository(raw: unknown, expected: typeof pinned) {
  const repo = object(raw);
  check(repo.id === expected.repositoryId && repo.full_name === expected.repository);
}

function runIdentity(run: Record<string, unknown>, expected: typeof pinned, branch: string, workflowId: number, event: string) {
  sameRepository(run.repository, expected);
  sameRepository(run.head_repository, expected);
  check(run.head_branch === branch && run.workflow_id === workflowId && run.event === event);
  const pending = ['requested', 'queued', 'pending', 'waiting', 'in_progress'];
  check(typeof run.status === 'string' && (run.status === 'completed'
    ? typeof run.conclusion === 'string' : pending.includes(run.status) && run.conclusion === null));
  return { runId: id(run.id), attempt: id(run.run_attempt), sha: commit(run.head_sha), runNumber: id(run.run_number),
    status: run.status, conclusion: run.conclusion };
}
function parseRun(raw: unknown, branch: string, workflow: typeof required) {
  const run = object(raw);
  check(run.path === workflow.path && run.name === workflow.name);
  return runIdentity(run, pinned, branch, workflow.id, branch === 'main' || workflow === demo ? 'push' : 'pull_request');
}
type Run = ReturnType<typeof parseRun>;
function unchanged(a: Run | undefined, b: Run) {
  return a?.runId === b.runId && a.attempt === b.attempt && a.sha === b.sha && a.runNumber === b.runNumber &&
    a.status === b.status && a.conclusion === b.conclusion;
}

// Never query only the requested SHA or only successes: both hide supersession.
// A short, changing, duplicated or over-budget listing cannot establish freshness.
async function runs(http: GitHubHttp, branch: string, workflow: typeof required, sha: string) {
  const results: Run[] = [];
  const seen = new Set<number>();
  let count: number | undefined;
  for (let page = 1; page <= 3; page++) {
    const batch = object(await http.json(`/actions/runs?branch=${branch}&per_page=25&page=${page}`, sha));
    const rows = batch.workflow_runs;
    check(Array.isArray(rows) && rows.length <= 25 && typeof batch.total_count === 'number' &&
      Number.isSafeInteger(batch.total_count) && batch.total_count >= 0);
    count ??= batch.total_count;
    check(count === batch.total_count && seen.size + rows.length <= count);
    for (const row of rows) {
      const run = object(row);
      const runId = id(run.id);
      check(!seen.has(runId) && run.head_branch === branch && typeof run.path === 'string');
      seen.add(runId);
      if (id(run.workflow_id) !== workflow.id && run.path !== workflow.path) continue;
      const item = parseRun(run, branch, workflow);
      check(!results.some(other => other.runNumber === item.runNumber));
      results.push(item);
    }
    if (seen.size === count) return results.sort((a, b) => b.runNumber - a.runNumber);
    check(rows.length > 0);
  }
  throw new GitHubError('budget');
}

async function head(http: Pick<GitHubHttp, 'json'>, branch: string, sha?: string) {
  const ref = object(await http.json(`/branches/${branch}`, sha));
  check(ref.name === branch);
  return commit(object(ref.commit).sha);
}

async function jobEvidence(http: GitHubHttp, branch: string, run: Run, workflow: typeof required) {
  const batch = object(await http.json(`/actions/runs/${run.runId}/attempts/${run.attempt}/jobs?per_page=25&page=1`));
  // Both reviewed workflows have exactly one job. Reject extra, missing and partial results alike.
  check(batch.total_count === 1 && Array.isArray(batch.jobs) && batch.jobs.length === 1);
  const job = object(batch.jobs[0]);
  check(job.run_id === run.runId && job.run_attempt === run.attempt && job.head_sha === run.sha &&
    job.head_branch === branch && job.workflow_name === workflow.name && job.name === workflow.job &&
    job.status === 'completed' && job.conclusion === run.conclusion);
  const conclusion = job.conclusion;
  check(conclusion === 'success' || conclusion === 'failure');
  const expected = ['Set up job', checkout, node,
    ...(workflow === demo ? [reproduce] : ['Pin npm and check toolchain', 'Install locked dependencies', buildAndTest]),
    `Post ${node}`, `Post ${checkout}`, 'Complete job'];
  check(Array.isArray(job.steps) && job.steps.length === expected.length);
  let previous = 0;
  const steps: Step[] = job.steps.map((raw, index) => {
    const step = object(raw);
    const number = id(step.number);
    const name = expected[index];
    // GitHub can leave a numbering gap before post-action cleanup, not
    // within the reviewed workflow steps themselves.
    const normalSteps = workflow === demo ? 4 : 6;
    check(number > previous && (index === normalSteps || number === previous + 1) &&
      name && step.name === name && step.status === 'completed');
    previous = number;
    check(step.conclusion === 'success' || (conclusion === 'failure' &&
      (step.conclusion === 'failure' || step.conclusion === 'skipped')));
    return { number, name, conclusion: step.conclusion };
  });
  if (conclusion === 'failure') check(steps.some(step => step.conclusion === 'failure'));
  if (workflow === demo) check(job.id === seed.job && steps[3]?.number === 4 && steps[3].conclusion === 'failure');
  return { id: id(job.id), name: workflow.job, conclusion, steps } satisfies NonNullable<CiEvidence['job']>;
}

// Connected monitoring observes a configured push workflow. It cannot issue
// required-check, checkout, seed or candidate attestations for a different repo.
export async function publicHead(target: Target, send: typeof fetch) {
  const http = GitHubHttp.publicRepository(target.repository, send);
  const repo = object(await http.json(''));
  sameRepository(repo, target);
  check(repo.private === false && (repo.visibility === undefined || repo.visibility === 'public'));
  return head(http, target.branch);
}

async function publicLatest(http: Pick<GitHubHttp, 'json'>, target: Target, sha: string) {
  // GitHub's newest-first workflow listing is scoped by push and branch, not SHA
  // or conclusion. A subsequent page of older runs cannot supply a fallback.
  const path = `/actions/workflows/${id(target.workflowId)}/runs?branch=${target.branch}&event=push&per_page=25&page=1`;
  const page = object(await http.json(path, sha));
  const rows = page.workflow_runs;
  check(Array.isArray(rows) && Number.isSafeInteger(page.total_count) && rows.length === Math.min(25, Number(page.total_count)));
  const seen = new Set<number>();
  let latest: Run | undefined;
  let previous = Infinity;
  for (const raw of rows) {
    const run = runIdentity(object(raw), target, target.branch, target.workflowId, 'push');
    check(!seen.has(run.runId) && run.runNumber < previous);
    previous = run.runNumber;
    seen.add(run.runId);
    latest ??= run;
  }
  return latest;
}

async function publicJobs(http: Pick<GitHubHttp, 'json'>, branch: string, run: Run) {
  const page = object(await http.json(`/actions/runs/${run.runId}/attempts/${run.attempt}/jobs?per_page=100&page=1`));
  const jobs = page.jobs;
  check(Array.isArray(jobs) && jobs.length > 0 && jobs.length <= 100 && jobs.length === page.total_count);
  const ids = new Set<number>();
  let failed = false;
  for (const raw of jobs) {
    const job = object(raw);
    const jobId = id(job.id);
    check(!ids.has(jobId) && job.run_id === run.runId && job.run_attempt === run.attempt && job.head_sha === run.sha &&
      job.head_branch === branch && job.status === 'completed');
    ids.add(jobId);
    if (job.conclusion === 'failure') {
      check(Array.isArray(job.steps) && job.steps.some(rawStep => {
        const step = object(rawStep);
        return step.status === 'completed' && step.conclusion === 'failure' && id(step.number);
      }));
      failed = true;
    } else check(job.conclusion === 'success' || (run.conclusion === 'failure' &&
      (job.conclusion === 'skipped' || job.conclusion === 'cancelled')));
  }
  check(failed === (run.conclusion === 'failure'));
}

export async function collectPublicCI(target: Target, sha: string, send: typeof fetch): Promise<CiEvidence> {
  const { branch, workflowId } = target;
  const finish = (status: CiEvidence['status'], reason: string): CiEvidence => ({
    source: 'github', branch, workflowId, runId: run?.runId ?? null, attempt: run?.attempt ?? null,
    sha: run?.sha ?? null, collectedAt: new Date().toISOString(), status, reason,
  });
  let run: Run | undefined;
  try {
    const http = GitHubHttp.publicRepository(target.repository, send);
    run = await publicLatest(http, target, commit(sha));
    if (!run) return finish('unavailable', 'run_missing');
    if (run.sha !== sha) return finish('stale', 'sha_mismatch');
    if (run.status !== 'completed') return finish('pending', 'run_pending');
    if (run.conclusion !== 'failure' && run.conclusion !== 'success') return finish('unavailable', 'run_inconclusive');
    await publicJobs(http, branch, run);
    const detail = object(await http.json(`/actions/runs/${run.runId}`));
    if (!unchanged(runIdentity(detail, target, branch, workflowId, 'push'), run)) return finish('stale', 'run_changed');
    if (!unchanged(await publicLatest(http, target, sha), run)) return finish('stale', 'superseded');
    if (await head(http, branch, sha) !== sha) return finish('stale', 'branch_changed');
    const failure = run.conclusion === 'failure';
    return { ...finish(failure ? 'failed' : 'passed', failure ? 'workflow_failed' : 'workflow_passed'), headSha: sha };
  } catch (error) {
    const evidence = finish('unavailable', error instanceof GitHubError ? error.kind : 'unavailable');
    if (error instanceof GitHubError && error.retryAt !== undefined) evidence.retryAt = error.retryAt;
    return evidence;
  }
}

export async function collectCI(branch: string, sha: string, send: typeof fetch = fetch, runId?: number): Promise<CiEvidence> {
  const http = new GitHubHttp(undefined, send);
  const evidence: CiEvidence = { source: 'github', branch: '', sha: null, collectedAt: '', status: 'unavailable',
    reason: 'invalid', runId: null, attempt: null, workflowId: null };
  const finish = (status: CiEvidence['status'], reason: string): CiEvidence =>
    ({ ...evidence, collectedAt: new Date().toISOString(), status, reason });
  try {
    check(typeof branch === 'string' && /^[\w-][\w./-]{0,99}$/.test(branch) &&
      !/[./]$/.test(branch) && !/\.\.|\/\.|\/\/|(?:gh[pousr]|gsk)_|github_pat_|\w{32}/i.test(branch));
    evidence.branch = branch;
    commit(sha);
    if (runId !== undefined) id(runId);
    const workflow = runId === seed.runId ? demo : required;
    if (workflow === demo) check(branch === seed.branch && sha === seed.sha);
    else if (branch === seed.branch || sha === seed.sha) return finish('unavailable', 'seed_not_required_ci');

    const listing = await runs(http, branch, workflow, sha);
    const run = runId === undefined ? listing[0] : listing.find(item => item.runId === runId);
    if (!run) return finish('unavailable', 'run_missing');
    Object.assign(evidence, { runId: run.runId, attempt: run.attempt, sha: run.sha, runNumber: run.runNumber,
      workflowId: workflow.id, workflowPath: workflow.path, seeded: workflow === demo });
    if (run.sha !== sha) return finish('stale', 'sha_mismatch');
    if (workflow === demo && run.attempt !== seed.attempt) return finish('stale', 'seed_attempt_changed');
    if (workflow === required) check(run.runId !== seed.runId);
    if (await head(http, branch, sha) !== sha) return finish('stale', 'branch_changed');
    if (run.conclusion === 'success' || run.conclusion === 'failure') {
      evidence.job = await jobEvidence(http, branch, run, workflow);
    }
    const current = parseRun(await http.json(`/actions/runs/${run.runId}`), branch, workflow);
    if (!unchanged(current, run)) return finish('stale', 'run_changed');
    const [latest] = await runs(http, branch, workflow, sha);
    evidence.headSha = await head(http, branch, sha);
    if (evidence.headSha !== sha) return finish('stale', 'branch_changed');
    if (!unchanged(listing[0], run) || !unchanged(latest, run)) return finish('stale', 'superseded');
    if (run.status !== 'completed') return finish('pending', 'run_pending');
    if (!evidence.job) return finish('unavailable', 'run_inconclusive');
    if (workflow === demo) return finish('failed', 'seeded_demonstration_failure');
    // checkout on a PR may exercise a synthetic merge, not the advertised head.
    if (branch !== 'main') return finish('unavailable', 'pr_checkout_not_attested');
    return evidence.job.conclusion === 'success' ? finish('passed', 'required_checks_passed') : finish('failed', 'required_checks_failed');
  } catch (error) {
    if (!(error instanceof GitHubError)) return finish('unavailable', 'unavailable');
    if (error.retryAt !== undefined) evidence.retryAt = error.retryAt;
    return finish('unavailable', error.kind);
  }
}
