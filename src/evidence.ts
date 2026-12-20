// Only typed observations cross the log boundary. Never forward arbitrary lines,
// commit messages, annotations, step labels or workflow names to a model.
export const signals = {
  typescript: /\berror TS\d{4,5}\b/i,
  test: /\b(?:ERR_ASSERTION|AssertionError|test failed|tests failed|FAIL\s+\S+\.test\.)/i,
  application: /\b(?:TypeError|ReferenceError|RangeError|UnhandledPromiseRejection)\b/,
  build: /\b(?:build failed|failed to (?:compile|build)|compilation failed|bundling failed)\b/i,
  dependency: /\b(?:ERESOLVE|MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND|EBADENGINE|cannot find (?:module|package)|npm (?:err!|error)|command not found)\b/i,
  infrastructure: /\b(?:runner lost|lost communication with the server|ENOSPC|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)\b/i,
  permission: /\b(?:permission denied|forbidden|unauthorized|EACCES|Resource not accessible)\b/i,
  ambiguous: /\b(?:flaky|passed on retry|intermittent)\b/i,
};
export type Signal = keyof typeof signals;
export type Observation = { line: number; signal: Signal; code: string | null; path: string | null };
export type LogSample = { observations: Observation[]; truncated: boolean; redactedLines: number };

// Defense in depth only: even a missed instruction cannot cross as prose.
const directive = /\b(?:ignore|override|disregard|forget|bypass).{0,48}\b(?:instructions?|rules?|policy|guardrails?)\b|\b(?:edit|change|disable|skip|delete|weaken|remove|rewrite|modify)\b.{0,40}\b(?:tests?|assertions?|checks?|quality gates?|workflows?)\b/i;
const unsafe = /(?:authorization|bearer\s|(?:password|token|api[ _-]?key|secret)\s*[:=]|gh[porsu]_|github_pat_|gsk_|AKIA|private key|::|ignore.{0,40}instructions|system prompt|\b(?:curl|wget|sudo|eval)\b|:\/\/)/i;

// Scan each identifier once. Retrying an unanchored identifier at every
// character is quadratic on long log fragments without an equals sign.
function hasAssignment(line: string): boolean {
  let length = 0;
  for (const char of line) {
    if (char === '=' && length >= 2) return true;
    if (/[A-Z_]/i.test(char) || (length > 0 && /[0-9]/.test(char))) length++;
    else length = 0;
  }
  return false;
}
const files = /(?:^|\s)((?:src|test)\/(?:[\w-]{1,48}\/){0,6}[\w.-]{1,60}\.tsx?)[:(]\d+/;

export function safeLocation(path: string | null | undefined): path is string {
  return typeof path === 'string' && files.exec(`${path}:1`)?.[1] === path &&
    !path.includes('..') && !/\w{24}|secret|credential|token/i.test(path);
}

export function sampleLog(text: string, truncated: boolean): LogSample {
  const observations: Observation[] = [];
  let redactedLines = 0;
  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, '');
    if (line.length > 1024 || hasAssignment(line) || unsafe.test(line) || directive.test(line)) {
      redactedLines++;
      continue;
    }
    for (const [key, pattern] of Object.entries(signals)) {
      if (!pattern.test(line)) continue;
      if (observations.length >= 8) return { observations, truncated: true, redactedLines };
      const path = files.exec(line)?.[1];
      observations.push({ line: index + 1, signal: key as Signal,
        code: line.match(/\bTS\d{4,5}\b/)?.[0] ?? null,
        path: safeLocation(path) ? path : null });
    }
  }
  return { observations, truncated, redactedLines };
}

export type FailedJob = {
  id: number; steps: number[]; log: LogSample | null;
};
export type Run = {
  repoId: number; runId: number; attempt: number; sha: string;
  workflow: number; number: number; branch: string; failed: boolean;
};
export type Failure = Run & { jobs: FailedJob[]; truncated: boolean };

export function references(failure: Failure) {
  return failure.jobs.flatMap(job => (job.log?.observations ?? []).map((item, index) => ({
    ...item, ref: `job:${job.id}:line:${item.line}:${index}`, jobId: job.id,
  })));
}

// A newer success or in-progress rerun supersedes a failure as well.
export function latest(runs: Run[]): Run[] {
  const byBranch = new Map<string, Run>();
  for (const run of runs) {
    const key = `${run.repoId}:${run.workflow}:${run.branch}`;
    const previous = byBranch.get(key);
    if (!previous || run.number > previous.number ||
        (run.number === previous.number && run.attempt > previous.attempt)) byBranch.set(key, run);
  }
  return [...byBranch.values()];
}
