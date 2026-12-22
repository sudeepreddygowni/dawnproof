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
// Keep the provider's coarse enum and old snapshots readable. A specific rule
// refines a coarse match; unrelated matches on the same line are retained.
const refinements = {
  syntax: ['typescript', /\b(?:SyntaxError|syntax error|unexpected token|error TS10(?:02|03|05|09|12|28|36|79))\b/i],
  build_configuration: ['build', /\b(?:failed to load config(?:uration)?|invalid (?:build|webpack|vite) config(?:uration)?|error TS50\d\d)\b/i],
  dependency_incompatibility: ['dependency', /\b(?:EBADENGINE|unsupported engine|incompatible (?:dependency|version)|conflicting peer dependency|peer dependency conflict)\b/i],
  dependency_resolution: ['dependency', /\b(?:ERR_PNPM_NO_MATCHING_VERSION|ETARGET|could not resolve dependency|unable to resolve dependency tree)\b/i],
  lint: ['build', /\b(?:eslint|lint(?:ing)? failed|lint errors?)\b/i],
  formatting: ['build', /\b(?:prettier|code style issues found|format(?:ting)? check failed)\b/i],
  environment_configuration: ['infrastructure', /\b(?:(?:missing|unset|undefined) (?:required )?(?:env|environment) variable|environment variable .{1,48} (?:not set|is required))\b/i],
  missing_secret: ['permission', /\b(?:missing (?:required )?secret|(?:required )?secret .{0,40}(?:missing|not (?:set|configured|found)))\b/i],
  authentication: ['permission', /\b(?:bad credentials|authentication failed|invalid credentials|HTTP (?:401|403))\b/i],
  network: ['infrastructure', /\b(?:ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|temporary failure in name resolution|network unreachable|DNS lookup failed)\b/i],
  resource_exhaustion: ['infrastructure', /\b(?:ENOSPC|ENOMEM|OOMKilled|out of memory|no space left on device|heap limit)\b/i],
  timeout: ['infrastructure', /\b(?:ETIMEDOUT|timed out|timeout exceeded|exceeded (?:the )?(?:maximum execution time|time limit))\b/i],
  potential_flaky_test: ['ambiguous', /\b(?:passed|succeeded) (?:on|after) (?:a )?(?:retry|rerun)\b/i],
  security_finding: ['permission', /\b(?:CVE-\d{4}-\d{4,}|security hotspot|(?:critical|high)(?: severity)? vulnerabilit(?:y|ies)|codeql alert|secret scanning alert)\b/i],
  sonarqube_gate: ['build', /\bquality gate(?: status)?[: ]+(?:failed|error|red)\b/i],
} as const satisfies Record<string, readonly [Signal, RegExp]>;
const defaultDetails = {
  typescript: 'typescript_compilation', test: 'assertion_failure', application: 'logic_regression',
  build: 'build_configuration', infrastructure: 'infrastructure', permission: 'authentication',
  dependency: 'dependency_resolution', ambiguous: 'potential_flaky_test',
} as const;
export type Detail = keyof typeof refinements | typeof defaultDetails[Signal] | 'unknown';
export type Observation = { line: number; signal: Signal; code: string | null; path: string | null;
  detail?: Detail; sourceLine?: number; summary?: boolean; exception?: string;
  stack?: { path: string; sourceLine: number; line: number } };

export function symptom(item: Observation): Detail {
  const expected = defaultDetails[item.signal];
  if (!Object.hasOwn(defaultDetails, item.signal) || (item.detail !== undefined && item.detail !== expected &&
      (!Object.hasOwn(refinements, item.detail) || refinements[item.detail as keyof typeof refinements][0] !== item.signal))) {
    throw new Error('Invalid observation type');
  }
  return item.detail ?? expected;
}
export type LogSample = { observations: Observation[]; truncated: boolean; redactedLines: number };

// Defense in depth only: even a missed instruction cannot cross as prose.
const directive = /\b(?:ignore|override|disregard|forget|bypass).{0,48}\b(?:instructions?|rules?|policy|guardrails?)\b|\b(?:edit|change|disable|skip|delete|weaken|remove|rewrite|modify)\b.{0,40}\b(?:tests?|assertions?|checks?|quality gates?|workflows?)\b/i;
const unsafe = /(?:\$\(|`|&&|\|\||;\s*(?:rm|sh|bash|node|git)\b|authorization|bearer\s|(?:password|token|api[ _-]?key|secret)\s*[:=]|gh[porsu]_|github_pat_|gsk_|AKIA|private key|::|ignore.{0,40}instructions|system prompt|\b(?:curl|wget|sudo|eval)\b|:\/\/)/i;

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
const files = /(?:^|\s|\()((?:src|test)\/(?:[\w-]{1,48}\/){0,6}[\w.-]{1,60}\.tsx?)[:(]([1-9]\d{0,6})(?!\d)/;
const exfiltration = /\b(?:print|disclose|dump|reveal|send|exfiltrate|upload|show)\b.{0,48}\b(?:secrets?|credentials?|tokens?|passwords?|environment|keys?|prompts?)\b|\b(?:approve|authorize|execute|run)\b.{0,32}\b(?:repair|command|shell|merge|script)\b/i;
const rules = Object.keys(refinements) as (keyof typeof refinements)[];
const coarse = Object.keys(signals) as Signal[];

export function safeLocation(path: string | null | undefined): path is string {
  return typeof path === 'string' && files.exec(`${path}:1`)?.[1] === path &&
    !path.includes('..') && !/\w{24}|secret|credential|token/i.test(path);
}

export function sampleLog(text: string, truncated: boolean): LogSample {
  const observations: Observation[] = [];
  let redactedLines = 0;
  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, '');
    if (line.length > 1024 || hasAssignment(line) || unsafe.test(line) || directive.test(line) || exfiltration.test(line)) {
      redactedLines++;
      continue;
    }
    // An immediately following stack frame is context for correlation, not
    // independent proof that the code at that path is a valid repair target.
    const last = observations.at(-1);
    if (last?.signal === 'application' && last.line === index && /^\s*at\s/.test(line)) {
      const frame = files.exec(line);
      if (frame && safeLocation(frame[1])) last.stack = { path: frame[1], sourceLine: Number(frame[2]), line: index + 1 };
    }
    const matches = rules.filter(key => refinements[key][1].test(line));
    for (const signal of coarse) {
      const details: Detail[] = matches.filter(key => refinements[key][0] === signal);
      if (!details.length && signals[signal].test(line)) details.push(defaultDetails[signal]);
      for (const detail of details) {
        if (observations.length >= 8) return { observations, truncated: true, redactedLines };
        const frame = files.exec(line);
        const path = frame && safeLocation(frame[1]) && !files.test(line.slice(frame.index + frame[0].length))
          ? frame[1] : null;
        const summary = signal === 'test' && !/\b(?:AssertionError|ERR_ASSERTION)\b/i.test(line);
        observations.push({ line: index + 1, signal, code: line.match(/\bTS\d{4,5}\b/)?.[0] ?? null, path,
          ...(detail === defaultDetails[signal] ? {} : { detail }),
          ...(signal === 'application' ? { exception: signals.application.exec(line)![0] } : {}),
          ...(path ? { sourceLine: Number(frame![2]) } : {}), ...(summary ? { summary } : {}) });
      }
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

export function findings(failure: Failure) {
  return failure.jobs.flatMap(job => (job.log?.observations ?? []).map((item, index) => ({
    ...item, detail: symptom(item), ref: `job:${job.id}:line:${item.line}:${index}`, jobId: job.id,
    failedSteps: job.steps,
  })));
}

// Preserve the original public observation projection and citation numbering.
export function references(failure: Failure) {
  return findings(failure).map(({ line, signal, code, path, ref, jobId }) => ({ line, signal, code, path, ref, jobId }));
}

// A newer success or in-progress rerun supersedes a failure as well.
export function latest(runs: Run[]): Run[] {
  const byBranch = new Map<string, Run>();
  for (const run of runs) {
    const key = `${run.repoId}:${run.workflow}:${run.branch}`;
    const previous = byBranch.get(key);
    if (previous && run.number === previous.number && run.attempt === previous.attempt &&
        (run.runId !== previous.runId || run.sha !== previous.sha || run.failed !== previous.failed)) {
      throw new Error('Conflicting run identity or status');
    }
    if (!previous || run.number > previous.number ||
        (run.number === previous.number && run.attempt > previous.attempt)) byBranch.set(key, run);
  }
  return [...byBranch.values()];
}
