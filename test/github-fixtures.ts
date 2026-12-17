import { GitHubActions } from '../src/github.js';
import { GitHubHttp, repository, repositoryId } from '../src/github-http.js';

const repo = { id: repositoryId, full_name: repository };
export const failedRun = {
  repository: repo, head_repository: repo, id: 91, run_number: 9, run_attempt: 2,
  workflow_id: 4, status: 'completed', conclusion: 'failure', head_sha: 'b'.repeat(40), head_branch: 'main',
};
export const failedJob = {
  id: 77, run_id: 91, run_attempt: 2, head_sha: failedRun.head_sha, status: 'completed',
  conclusion: 'failure', steps: [{ number: 3, conclusion: 'failure' }],
};
export const sample = 'src/calculation.ts(10,5): error TS2322: Type mismatch';
export function mockGitHub(log = sample, run = failedRun) {
  const requests: string[] = [];
  const send: typeof fetch = async url => {
    const path = String(url).split(repository)[1];
    requests.push(String(path));
    if (path === '/actions/runs?per_page=25&page=1') return Response.json({ total_count: 1, workflow_runs: [run] });
    if (path === `/actions/runs/${run.id}`) return Response.json(run);
    if (path === '/branches/main') return Response.json({ name: 'main', commit: { sha: run.head_sha } });
    if (path === `/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=25&page=1`) {
      return Response.json({ total_count: 1, jobs: [{ ...failedJob, run_attempt: run.run_attempt }] });
    }
    if (path === '/actions/jobs/77/logs') return new Response(log);
    throw new Error('Unexpected request');
  };
  return { requests, send, github: new GitHubActions(repository, new GitHubHttp(undefined, send)) };
}
