import { sampleLog, type FailedJob, type Failure, type Run } from './evidence.js';
import { createHash } from 'node:crypto';
import { GitHubError, GitHubHttp, repository, repositoryId } from './github-http.js';

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new GitHubError('invalid');
  return value as Record<string, unknown>;
}
function id(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new GitHubError('invalid');
  return value;
}
function sameRepo(value: unknown) {
  const repo = object(value);
  return repo.id === repositoryId && repo.full_name === repository;
}

function normalize(raw: unknown): Run | undefined {
  const run = object(raw);
  if (!sameRepo(run.repository)) throw new GitHubError('denied');
  if (!run.head_repository || !sameRepo(run.head_repository)) return undefined;
  const branch = run.head_branch;
  if (typeof branch !== 'string' || !/^[\w.-][\w./-]{0,99}$/.test(branch) ||
      /^(?:dawnproof(?:[\/-]|$))|\.\.|\/\/|(?:gh[pousr]|gsk)_|github_pat_|\w{32}/i.test(branch)) return undefined;
  if (typeof run.head_sha !== 'string' || !/^[a-f0-9]{40}$/.test(run.head_sha)) throw new GitHubError('invalid');
  return {
    repoId: repositoryId, runId: id(run.id), attempt: id(run.run_attempt), sha: run.head_sha,
    // Branch names are user content. Persist only a grouping key, not the label.
    branch: createHash('sha256').update(branch).digest('hex'),
    workflow: id(run.workflow_id), number: id(run.run_number),
    failed: run.status === 'completed' && run.conclusion === 'failure',
  };
}

export class GitHubActions {
  constructor(name: string, private readonly http: GitHubHttp) {
    if (name !== repository) throw new GitHubError('denied');
  }

  private async pages(path: string, field: 'workflow_runs' | 'jobs') {
    const items: unknown[] = [];
    for (let page = 1; page <= 3; page++) {
      const batch = object(await this.http.json(`${path}?per_page=25&page=${page}`));
      const rows = batch[field];
      if (!Array.isArray(rows) || rows.length > 25 || !Number.isSafeInteger(batch.total_count) || Number(batch.total_count) < 0) {
        throw new GitHubError('invalid');
      }
      items.push(...rows);
      if (items.length >= Number(batch.total_count)) return { items, truncated: false };
      if (!rows.length) break;
    }
    return { items, truncated: true };
  }

  async list() {
    const { items, truncated } = await this.pages('/actions/runs', 'workflow_runs');
    const runs = items.map(normalize).filter((run): run is Run => run !== undefined);
    return { runs, truncated, scanned: items.length };
  }

  async current(run: Run): Promise<boolean> {
    if (run.repoId !== repositoryId) throw new GitHubError('denied');
    const raw = object(await this.http.json(`/actions/runs/${id(run.runId)}`));
    const fresh = normalize(raw);
    if (!fresh?.failed || fresh.runId !== run.runId || fresh.sha !== run.sha || fresh.branch !== run.branch ||
        fresh.attempt !== run.attempt || fresh.workflow !== run.workflow || fresh.number !== run.number) return false;
    const branch = object(await this.http.json(`/branches/${raw.head_branch}`));
    return branch.name === raw.head_branch && object(branch.commit).sha === run.sha;
  }

  async collect(run: Run): Promise<Failure | undefined> {
    if (!run.failed || !(await this.current(run))) return undefined;
    const page = await this.pages(`/actions/runs/${run.runId}/attempts/${run.attempt}/jobs`, 'jobs');
    const jobs: FailedJob[] = [];
    let truncated = page.truncated;
    for (const raw of page.items) {
      const job = object(raw);
      if (job.run_id !== run.runId || job.head_sha !== run.sha ||
          (job.run_attempt !== undefined && job.run_attempt !== run.attempt)) throw new GitHubError('invalid');
      if (job.status !== 'completed' || job.conclusion !== 'failure') continue;
      if (jobs.length >= 3) { truncated = true; break; }
      const jobId = id(job.id);
      if (jobs.some(item => item.id === jobId)) continue;
      const steps = (job.steps ?? []);
      if (!Array.isArray(steps)) throw new GitHubError('invalid');
      const failed = steps.map(object).filter(step => step.conclusion === 'failure').map(step => id(step.number));
      if (failed.length > 16) truncated = true;
      const log = await this.http.get(`/actions/jobs/${jobId}/logs`, true);
      jobs.push({ id: jobId, steps: failed.slice(0, 16), log: log && sampleLog(log.text, log.truncated) });
    }
    return { ...run, jobs, truncated };
  }
}
