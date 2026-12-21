import { setTimeout as delay } from 'node:timers/promises';

export const projectKey = 'sudeepreddygowni_dawnproof';
export const organization = 'sudeepreddygowni';
const metricKeys = ['ncloc', 'coverage', 'lines_to_cover', 'uncovered_lines', 'bugs', 'vulnerabilities',
  'code_smells', 'violations', 'security_hotspots', 'duplicated_lines_density', 'reliability_rating', 'security_rating', 'sqale_rating'];
export type GateCondition = { metricKey: string; status: 'OK' | 'ERROR'; comparator: 'GT' | 'LT'; actualValue: string; errorThreshold: string };
const conditionMetric = /^(?:new_)?(?:coverage|duplicated_lines_density|reliability_rating|security_rating|maintainability_rating|sqale_rating|security_hotspots_reviewed|violations|bugs|vulnerabilities|code_smells)$/;
const numeric = /^\d{1,12}(?:\.\d{1,10})?$/;

// Keep only supported numeric checks. Never turn a contradictory green label
// into a pass, or retain arbitrary custom metric names or descriptions.
export function validConditions(gate: string | null, conditions?: readonly GateCondition[]) {
  if (conditions === undefined) return true; // older receipts / no condition breakdown
  if (!Array.isArray(conditions) || conditions.length > 64) return false;
  const seen = new Set<string>();
  for (const item of conditions) {
    if (!item || typeof item !== 'object' || Object.keys(item).length !== 5) return false;
    const { metricKey, status, comparator, actualValue, errorThreshold } = item;
    if (typeof metricKey !== 'string' || !conditionMetric.test(metricKey) || seen.has(metricKey) ||
        typeof actualValue !== 'string' || !numeric.test(actualValue) || typeof errorThreshold !== 'string' || !numeric.test(errorThreshold) ||
        (comparator !== 'GT' && comparator !== 'LT')) return false;
    seen.add(metricKey);
    const failed = comparator === 'GT' ? Number(actualValue) > Number(errorThreshold) : Number(actualValue) < Number(errorThreshold);
    if (status !== (failed ? 'ERROR' : 'OK') || (gate === 'OK' && failed)) return false;
  }
  return true;
}
const id = /^[\w-]{1,128}$/;
const revision = /^[0-9a-f]{40}$/;
const pageSize = 50;
const maxPages = 4;
export const issueLimit = pageSize * maxPages;

type Issue = { key: string; rule: string; path: string | null; severity: string; type: string; line?: number };
export type SonarEvidence = {
  source: 'sonar'; branch: string; sha: string | null; collectedAt: string;
  status: 'passed' | 'failed' | 'pending' | 'stale' | 'unavailable'; reason: string;
  analysisId: string | null; gate: string | null; metrics: Record<string, number>; issues: Issue[];
  projectKey?: string; organization?: string; analyzedAt?: string | null; retryAt?: number;
  conditions?: GateCondition[];
};

type Row = Record<string, unknown>;
type Endpoint = 'components/show' | 'project_analyses/search' | 'qualitygates/project_status' | 'ce/task' | 'measures/component' | 'issues/search';
type Get = (endpoint: Endpoint, query: Record<string, string>) => Promise<Row>;
class ReadError extends Error {
  constructor(reason: string, readonly retryAt?: number) { super(reason); }
}
function check(valid: unknown, reason = 'invalid_response'): asserts valid {
  if (!valid) throw new ReadError(reason);
}
function row(value: unknown): Row {
  check(value && typeof value === 'object' && !Array.isArray(value));
  return value as Row;
}
function matches(value: unknown, pattern: RegExp): string {
  check(typeof value === 'string' && pattern.test(value));
  return value;
}

function retryTime(header: string | null) {
  const now = Date.now();
  const time = header && /^\d{1,8}$/.test(header) ? now + Number(header) * 1000 : Date.parse(header ?? '');
  return time > now ? time : now + 180_000;
}

async function decode(response: Response) {
  if (response.status !== 200 || response.redirected) {
    void response.body?.cancel().catch(() => {});
    const retry = response.headers.get('retry-after');
    if (response.status === 429 || (retry && [403, 503].includes(response.status))) {
      throw new ReadError('rate_limited', retryTime(retry));
    }
    if ([401, 403].includes(response.status)) throw new ReadError('denied');
    throw new ReadError(response.status === 404 ? 'not_found' : 'http_error');
  }
  const reader = response.body?.getReader();
  check(reader);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 1_000_000) {
      void reader.cancel().catch(() => {});
      throw new ReadError('response_limit');
    }
    chunks.push(value);
  }
  try { return row(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))); }
  catch { throw new ReadError('invalid_response'); }
}

function transport(send: typeof fetch, token: string | undefined): Get {
  return async (endpoint, query) => {
    const url = `https://sonarcloud.io/api/${endpoint}?${new URLSearchParams(query)}`;
    const headers = new Headers({ accept: 'application/json' });
    if (token) headers.set('authorization', `Bearer ${token}`);
    const controller = new AbortController();
    // Cover body reads and transports that don't implement AbortSignal, not just connection setup.
    const timer = setTimeout(() => controller.abort(), 8_000);
    const deadline = new Promise<never>((_, reject) => {
      controller.signal.onabort = () => reject(new ReadError('timeout'));
    });
    try {
      const response = send(url, { method: 'GET', redirect: 'error', cache: 'no-store', headers, signal: controller.signal });
      const result = await Promise.race([response.then(decode), deadline]);
      check(!token || !JSON.stringify(result).includes(token));
      return result;
    } finally { clearTimeout(timer); }
  };
}

// These endpoints don't always echo the project or branch. Bind them in the request,
// reject contradictory echoes, and never fall back to a default branch or PR.
type Project = { projectKey: string; organization: string };
type Scope = Project & { branch: string; analysisId?: string | null; sha?: string | null };
function scope(value: Row, target: Scope) {
  check((value.project === undefined || value.project === target.projectKey) &&
    (value.projectKey === undefined || value.projectKey === target.projectKey) &&
    (value.organization === undefined || value.organization === target.organization) &&
    (value.branch === undefined || value.branch === target.branch) &&
    value.pullRequest === undefined && value.pullRequestKey === undefined && value.branchType !== 'PULL_REQUEST' &&
    (value.analysisId === undefined || value.analysisId === target.analysisId) &&
    (value.revision === undefined || value.revision === target.sha) &&
    (value.sha === undefined || value.sha === target.sha), 'identity_mismatch');
}

// Date.parse alone normalizes impossible calendar dates and accepts local times.
export function receiptTime(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?(?:Z|[+-]\d\d:?\d\d)$/.test(value)) return Number.NaN;
  const wall = value.slice(0, 19);
  const utc = new Date(`${wall}Z`);
  return Number.isFinite(utc.getTime()) && utc.toISOString().startsWith(wall) ? Date.parse(value) : Number.NaN;
}
function page(data: Row, index: number, size: number) {
  const { pageIndex, pageSize, total } = row(data.paging);
  check(pageIndex === index && pageSize === size && typeof total === 'number' && Number.isSafeInteger(total) && total >= 0);
  check((data.total === undefined || data.total === total) && (data.p === undefined || data.p === index) &&
    (data.ps === undefined || data.ps === size));
  return total;
}
// A provider may omit branch echoes on ordinary monitoring requests. For a
// publication, never infer candidate scope from a possibly ignored query alone.
function requireCandidateBranch(branch: string, outer: Row, inner: Row) {
  if (branch.startsWith('dawnproof/candidate-')) {
    check(/^dawnproof\/candidate-[a-f0-9]{24}$/.test(branch) && (outer.branch === branch || inner.branch === branch),
      'candidate_branch_unconfirmed');
  }
}
async function latest(get: Get, targetProject: Project, branch: string) {
  const data = await get('project_analyses/search', { project: targetProject.projectKey, branch, p: '1', ps: '1' });
  const total = page(data, 1, 1);
  check(Array.isArray(data.analyses) && data.analyses.length === Math.min(1, total));
  if (!total) {
    scope(data, { ...targetProject, branch });
    return null;
  }
  const scan = row(data.analyses[0]);
  const date = receiptTime(scan.date);
  check(Number.isFinite(date) && date <= Date.now());
  const target = { ...targetProject, branch, analysisId: matches(scan.key, id), analyzedAt: new Date(date).toISOString(),
    sha: scan.revision == null ? null : matches(scan.revision, revision) };
  scope(data, target);
  scope(scan, target);
  requireCandidateBranch(branch, data, scan);
  return target;
}

async function taskAnalysis(get: Get, branch: string, sha: string, taskId: string) {
  for (let poll = 0; poll < 3; poll++) {
    if (poll) await delay(250 * poll);
    const data = await get('ce/task', { id: taskId });
    const task = row(data.task);
    const target = { projectKey, organization, branch, sha, analysisId: task.analysisId == null ? null : matches(task.analysisId, id) };
    scope(data, target);
    scope(task, target);
    check(task.id === taskId && task.componentKey === projectKey && task.type === 'REPORT', 'identity_mismatch');
    if (task.status === 'SUCCESS') {
      requireCandidateBranch(branch, data, task);
      check(target.analysisId);
      return target.analysisId;
    }
    if (task.status === 'FAILED' || task.status === 'CANCELED') throw new ReadError('task_failed');
    check(task.status === 'PENDING' || task.status === 'IN_PROGRESS');
  }
  return null;
}

type Snapshot = NonNullable<Awaited<ReturnType<typeof latest>>>;
async function qualityGate(get: Get, scan: Snapshot) {
  const data = await get('qualitygates/project_status', { analysisId: scan.analysisId });
  const result = row(data.projectStatus);
  scope(data, scan);
  scope(result, scan);
  const gate = matches(result.status, /^(?:OK|ERROR|NONE|WARN)$/);
  if (result.conditions === undefined) return { gate };
  check(Array.isArray(result.conditions) && result.conditions.length <= 64);
  const conditions: GateCondition[] = [];
  for (const raw of result.conditions) {
    const entry = row(raw);
    scope(entry, scan);
    const { metricKey, status, comparator, actualValue, errorThreshold } = entry;
    check(status === 'OK' || status === 'ERROR');
    if (gate === 'OK') check(status === 'OK');
    if (typeof metricKey !== 'string' || !conditionMetric.test(metricKey)) continue;
    check((comparator === 'GT' || comparator === 'LT') && typeof actualValue === 'string' && typeof errorThreshold === 'string');
    conditions.push({ metricKey, status, comparator, actualValue, errorThreshold });
  }
  check(validConditions(gate, conditions));
  return { gate, conditions };
}

export function validMeasures(metrics: Record<string, number>): boolean {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) return false;
  const { lines_to_cover: lines, uncovered_lines: uncovered } = metrics;
  return (lines === undefined || uncovered === undefined || uncovered <= lines) &&
    Object.entries(metrics).every(([key, value]) => metricKeys.includes(key) && Number.isFinite(value) && value >= 0 &&
      (key === 'coverage' || key === 'duplicated_lines_density' ? value <= 100 : Number.isSafeInteger(value) &&
        (!key.endsWith('_rating') || (value >= 1 && value <= 5))));
}

async function measures(get: Get, scan: Snapshot) {
  const data = await get('measures/component', { component: scan.projectKey, branch: scan.branch, metricKeys: metricKeys.join(',') });
  const component = row(data.component);
  scope(data, scan);
  scope(component, scan);
  check(component.key === scan.projectKey && component.qualifier === 'TRK', 'identity_mismatch');
  check(Array.isArray(component.measures));
  const metrics: Record<string, number> = {};
  for (const entry of component.measures) {
    const measure = row(entry);
    scope(measure, scan);
    const { metric, value } = measure;
    check(typeof metric === 'string' && metricKeys.includes(metric) && !(metric in metrics));
    const percent = metric === 'coverage' || metric === 'duplicated_lines_density';
    metrics[metric] = Number(matches(value, percent ? /^\d{1,3}(?:\.\d{1,10})?$/ : /^\d{1,15}(?:\.0{1,10})?$/));
  }
  check(validMeasures(metrics));
  return metrics;
}

function issue(value: unknown, scan: Snapshot): Issue {
  const item = row(value);
  scope(item, scan);
  const { projectKey, organization } = scan;
  check(item.project === projectKey && item.organization === organization, 'identity_mismatch');
  check(item.status === 'OPEN' || item.status === 'CONFIRMED' || item.status === 'REOPENED');
  check(item.resolution == null && (item.resolved === undefined || item.resolved === false));
  const component = item.component;
  check(typeof component === 'string' && (component === projectKey || component.startsWith(`${projectKey}:`)), 'identity_mismatch');
  const path = component === projectKey ? null : matches(component.slice(projectKey.length + 1), /^[\w.-][\w./-]{0,239}$/);
  check(path === null || !path.split('/').some(part => !part || part === '.' || part === '..'));
  const result: Issue = {
    key: matches(item.key, id), rule: matches(item.rule, /^[\w.-]{1,60}:[\w.-]{1,80}$/), path,
    severity: matches(item.severity, /^(?:BLOCKER|CRITICAL|MAJOR|MINOR|INFO)$/),
    type: matches(item.type, /^(?:BUG|VULNERABILITY|CODE_SMELL)$/),
  };
  if (item.line !== undefined) {
    check(typeof item.line === 'number' && Number.isSafeInteger(item.line) && item.line > 0);
    result.line = item.line;
  }
  return result;
}

async function unresolved(get: Get, scan: Snapshot) {
  const issues = new Map<string, Issue>();
  let total: number | undefined;
  for (let p = 1; p <= maxPages; p++) {
    const data = await get('issues/search', { componentKeys: scan.projectKey, organization: scan.organization, branch: scan.branch,
      resolved: 'false', p: String(p), ps: String(pageSize) });
    scope(data, scan);
    const count = page(data, p, pageSize);
    check(count <= issueLimit, 'issue_limit');
    check(total === undefined || count === total);
    total = count;
    check(Array.isArray(data.issues) && data.issues.length === Math.min(pageSize, total - issues.size));
    for (const item of data.issues) {
      const next = issue(item, scan);
      check(!issues.has(next.key));
      issues.set(next.key, next);
    }
    if (issues.size === total) return [...issues.values()];
  }
  throw new ReadError('issue_limit');
}

// Only pass a task ID from an independently trusted scanner receipt. No task or
// credential is required for the branch snapshot of this public project.
export async function collectSonar(branch: string, sha: string, send: typeof fetch = fetch,
  taskId?: string): Promise<SonarEvidence> {
  return collect({ projectKey, organization }, branch, sha, send, process.env.SONAR_TOKEN, false, taskId);
}

export function validPublicSonarMapping(project: string, organization: string): boolean {
  return (project === '' && organization === '') ||
    (typeof project === 'string' && /^\w[\w.:-]{0,99}$/.test(project) && !/^\d+$/.test(project) &&
      typeof organization === 'string' && /^[\w.-]{1,100}$/.test(organization));
}

// An anonymous connected monitor is not a scanner, repair or publication client.
// Confirm organization identity even when there are no open issues to echo it.
export function collectPublicSonar(target: { project: string; organization: string; branch: string }, sha: string, send: typeof fetch) {
  return collect({ projectKey: target.project, organization: target.organization }, target.branch, sha, send, undefined, true);
}

async function collect(project: Project, branch: string, sha: string, send: typeof fetch,
  token: string | undefined, connected: boolean, taskId?: string): Promise<SonarEvidence> {
  const evidence: SonarEvidence = { source: 'sonar', ...project, branch: '', sha: null,
    analysisId: null, analyzedAt: null, gate: null, metrics: {}, issues: [], collectedAt: '',
    status: 'unavailable', reason: 'invalid_target' };
  const finish = (status: SonarEvidence['status'], reason: string): SonarEvidence =>
    ({ ...evidence, status, reason, collectedAt: new Date().toISOString() });
  try {
    check(typeof branch === 'string' && /^\w[\w./-]{0,99}$/.test(branch) &&
      !/\.\.|\/\.|\/\/|[./]$|\.lock(?:\/|$)|(?:gh[pousr]|gsk)_|github_pat_|\w{32}/i.test(branch) &&
      typeof sha === 'string' && revision.test(sha) && (taskId === undefined || typeof taskId === 'string' && id.test(taskId)) &&
      (!token || (!branch.includes(token) && !taskId?.includes(token))), 'invalid_target');
    evidence.branch = branch;
    if (connected) {
      check(validPublicSonarMapping(project.projectKey, project.organization), 'invalid_target');
      if (project.projectKey === '') return finish('unavailable', 'not_configured');
    }
    const get = transport(send, token);
    if (connected) {
      const data = await get('components/show', { component: project.projectKey, branch });
      const component = row(data.component);
      scope(data, { ...project, branch });
      scope(component, { ...project, branch });
      check(component.key === project.projectKey && component.organization === project.organization &&
        component.qualifier === 'TRK' && (component.visibility === undefined || component.visibility === 'public'), 'identity_mismatch');
    }
    const expected = taskId ? await taskAnalysis(get, branch, sha, taskId) : undefined;
    if (expected === null) return finish('pending', 'task_pending');
    const scan = await latest(get, project, branch);
    if (!scan) return finish('pending', 'no_analysis');
    Object.assign(evidence, scan);
    if (!scan.sha) return finish('unavailable', 'missing_revision');
    if (scan.sha !== sha) return finish('stale', 'revision_mismatch');
    if (expected && scan.analysisId !== expected) return finish('stale', 'task_mismatch');

    const quality = await qualityGate(get, scan);
    const { gate } = quality;
    const metrics = await measures(get, scan);
    const issues = await unresolved(get, scan);
    // Measures and issues are branch-scoped, not immutable analysis snapshots.
    const current = await latest(get, project, branch);
    if (current?.analysisId !== scan.analysisId || current.sha !== sha || current.analyzedAt !== scan.analyzedAt) {
      return finish('stale', 'analysis_changed');
    }
    Object.assign(evidence, quality, { metrics, issues });
    if (gate === 'ERROR') return finish('failed', 'gate_error');
    if (gate !== 'OK') return finish('unavailable', 'neutral_gate');
    if (!metrics.ncloc) return finish('unavailable', 'no_code');
    return finish('passed', 'gate_ok');
  } catch (error) {
    if (!(error instanceof ReadError)) return finish('unavailable', 'transport_error');
    if (error.retryAt !== undefined) evidence.retryAt = error.retryAt;
    return finish('unavailable', error.message);
  }
}
