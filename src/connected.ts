import { isDeepStrictEqual } from 'node:util';
import { hash } from './fixture.js';
import { publicRepositoryName } from './github-http.js';
import { collectPublicCI, publicHead } from './hosted-ci.js';
import { validateWindow, type Window } from './night-state.js';
import { report, type Morning } from './reporter.js';
import { schedule } from './scheduler.js';
import { collectPublicSonar } from './sonar.js';

export type Target = {
  repository: string; repositoryId: number; branch: string; workflowId: number; project: string; organization: string;
};
type Options = { synthetic: boolean; signal: AbortSignal; progress?: (stage: string) => void };
const fixture: Target = { repository: 'acme/widgets', repositoryId: 42, branch: 'main', workflowId: 123,
  project: 'acme_widgets', organization: 'acme' };

function validateTarget(input: Target): Target {
  const { repository, repositoryId, branch, workflowId, project, organization } = input;
  const target = { repository, repositoryId, branch, workflowId, project, organization };
  if (!isDeepStrictEqual(input, target) || !publicRepositoryName(repository) ||
      !Number.isSafeInteger(repositoryId) || repositoryId < 1 || !Number.isSafeInteger(workflowId) || workflowId < 1 ||
      typeof branch !== 'string' || !/^\w[\w./-]{0,99}$/.test(branch) || /\.\.|\/\.|\/\/|[./]$|\.lock(?:\/|$)|\w{32}/i.test(branch) ||
      typeof project !== 'string' || !/^\w[\w.:-]{0,99}$/.test(project) || /^\d+$/.test(project) ||
      typeof organization !== 'string' || !/^[\w.-]{1,100}$/.test(organization) ||
      [repository, branch, project, organization].some(value => value.length > 100 ||
        /\.\.|(?:gh[pousr]|gsk)_|github_pat_|sk-|secret|bearer|password|token/i.test(value))) {
    throw new Error('Invalid monitoring target');
  }
  return target;
}

// The shift ID deliberately isn't part of the namespace: unresolved decisions
// and throttles carry forward, but never across tenants, targets or source kinds.
export function monitorNamespace(workspace: string, target: Target, synthetic: boolean): string {
  if (typeof workspace !== 'string' || !/^[\w-]{1,128}$/.test(workspace) || typeof synthetic !== 'boolean') {
    throw new Error('Invalid monitoring workspace');
  }
  return `connected-${hash(JSON.stringify([workspace, validateTarget(target), synthetic]))}`;
}

// Only the provider responses are synthetic. They traverse the same anonymous
// collectors, request reservations, Omega graph and durable ledger as public GETs.
const syntheticTransport: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  if (init?.method !== 'GET' || new Headers(init.headers).has('authorization')) throw new Error('Invalid test transport');
  const sha = 'a'.repeat(40);
  const repo = { id: fixture.repositoryId, full_name: fixture.repository, private: false, visibility: 'public' };
  const run = { id: 901, run_attempt: 1, run_number: 8, head_sha: sha, head_branch: fixture.branch,
    workflow_id: fixture.workflowId, event: 'push', repository: repo, head_repository: repo,
    status: 'completed', conclusion: 'failure' };
  const component = { key: fixture.project, organization: fixture.organization, qualifier: 'TRK', visibility: 'public' };
  switch (url.origin + url.pathname) {
    case 'https://api.github.com/repos/acme/widgets': return Response.json(repo);
    case 'https://api.github.com/repos/acme/widgets/branches/main': return Response.json({ name: 'main', commit: { sha } });
    case 'https://api.github.com/repos/acme/widgets/actions/workflows/123/runs':
      return Response.json({ total_count: 1, workflow_runs: [run] });
    case 'https://api.github.com/repos/acme/widgets/actions/runs/901': return Response.json(run);
    case 'https://api.github.com/repos/acme/widgets/actions/runs/901/attempts/1/jobs':
      return Response.json({ total_count: 1, jobs: [{ id: 902, run_id: 901, run_attempt: 1, head_sha: sha, head_branch: 'main',
        status: 'completed', conclusion: 'failure', steps: [{ number: 1, status: 'completed', conclusion: 'failure' }] }] });
    case 'https://sonarcloud.io/api/components/show': return Response.json({ component });
    case 'https://sonarcloud.io/api/project_analyses/search':
      return Response.json({ paging: { pageIndex: 1, pageSize: 1, total: 1 },
        analyses: [{ key: 'synthetic-scan', revision: sha, date: '2025-01-01T00:00:00Z', branch: fixture.branch }] });
    case 'https://sonarcloud.io/api/qualitygates/project_status':
      return Response.json({ analysisId: 'synthetic-scan', projectStatus: { status: 'OK' } });
    case 'https://sonarcloud.io/api/measures/component':
      return Response.json({ component: { ...component, measures: [{ metric: 'ncloc', value: '42' }] } });
    case 'https://sonarcloud.io/api/issues/search':
      return Response.json({ paging: { pageIndex: 1, pageSize: 50, total: 0 }, issues: [] });
    default: throw new Error('Unknown synthetic endpoint');
  }
};

export async function runConnected(workspace: string, target: Target, window: Window, options: Options): Promise<Morning> {
  const { synthetic, signal, progress } = options;
  const scope = validateTarget(target);
  const namespace = monitorNamespace(workspace, scope, synthetic);
  const config = structuredClone(window);
  const { start, end } = validateWindow(config);
  const { limits } = config;
  const now = Date.now();
  if (!(signal instanceof AbortSignal) || (progress !== undefined && typeof progress !== 'function') ||
      (synthetic && !isDeepStrictEqual(scope, fixture)) || config.mode !== 'monitor' ||
      !/^[A-Za-z][\w/+.-]{0,63}$/.test(config.zone) || now < start || now >= end ||
      end - start > 21_600_000 || config.maxRuntimeMs > end - start ||
      config.intervalMs > 3_600_000 || limits.apiRequests < 1 || limits.apiRequests > 360 ||
      limits.incidents < 1 || limits.incidents > 50 || limits.diagnoses || limits.repairs || limits.modelRequests) {
    throw new Error('Invalid connected monitoring policy');
  }
  const run = await schedule(config, { namespace, signal, ...(progress && { progress }),
    ...(synthetic ? { drive: 'once', transport: syntheticTransport } : { drive: 'window' }),
    sources: { monitor: { target: scope, synthetic },
      head: send => publicHead(scope, send), ci: (sha, send) => collectPublicCI(scope, sha, send),
      sonar: (sha, send) => collectPublicSonar(scope, sha, send) } });
  return report(run);
}
