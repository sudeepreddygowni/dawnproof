import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { hash } from '../fixture.js';
import { assertion, blobs, canonicalTask, reviewedSha256, source, type RepairTask } from './task.js';

const env = { PATH: '/usr/bin:/bin', LANG: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' };
const options = { encoding: 'utf8', env, timeout: 10_000, maxBuffer: 16_384, killSignal: 'SIGKILL' } as const;
const names = Object.keys(blobs) as (keyof typeof blobs)[];
const directories = ['src', 'test', '.github', '.github/workflows'];
// Fixed, host-owned regression, never a file or command supplied by the worker.
const boundaries = `import assert from 'node:assert/strict';
import { toCents } from './src/currency.ts';
for (const [dollars, cents] of [[1, 100], [-1, -100], [42, 4200], [-42, -4200],
  [90071992547409, 9007199254740900], [-90071992547409, -9007199254740900]]) {
  assert.equal(toCents(dollars), cents);
}
console.log('Six currency boundary assertions passed');`;

function blobId(input: Buffer | string) {
  return execFileSync('git', ['hash-object', '--stdin', '--no-filters'], { ...options, input }).trim();
}

function trustedFiles(task: RepairTask) {
  return names.map(name => {
    const bytes = task.mode === 'live'
      ? execFileSync('git', ['cat-file', 'blob', `${task.sha}:${name}`], { ...options, encoding: 'buffer' })
      : readFileSync(`test/data/seed/${basename(name)}.txt`);
    if (createHash('sha256').update(bytes).digest('hex') !== reviewedSha256[name]) {
      throw new Error('Untrusted fixture content');
    }
    if (blobId(bytes) !== blobs[name]) throw new Error('Untrusted fixture blob');
    return { name, content: bytes.toString('utf8') };
  });
}

// Detached, metadata-free snapshot. No .git, hooks, filters, hidden repository
// policy or links to the primary checkout. Verify every byte, not just git status.
export class Workspace {
  readonly root: string;
  readonly work: string;
  readonly files: ReturnType<typeof trustedFiles>;
  constructor(base: string, task: RepairTask) {
    if (!/^[0-9a-f]{64}$/.test(task.attemptId) || realpathSync(base) !== base) throw new Error('Invalid path');
    this.root = join(base, task.attemptId);
    this.work = join(this.root, 'candidate');
    this.files = trustedFiles(canonicalTask(task, task.mode));
  }
  create() {
    mkdirSync(this.root, { mode: 0o700 });
    for (const name of ['original', 'candidate']) this.materialize(join(this.root, name));
  }
  private materialize(root: string, replacement?: string) {
    mkdirSync(root, { mode: 0o700 });
    for (const dir of directories) mkdirSync(join(root, dir), { mode: 0o700 });
    for (const file of this.files) {
      const data = file.name === source && replacement ? replacement : file.content;
      writeFileSync(join(root, file.name), data, { flag: 'wx', mode: 0o600 });
    }
  }
  inspect(patched = false) {
    if (realpathSync(this.root) !== this.root || (lstatSync(this.root).mode & 0o7777) !== 0o700) {
      throw new Error('Escaped or unsafe attempt');
    }
    let code = '';
    for (const folder of ['original', 'candidate']) {
      const dir = join(this.root, folder);
      for (const sub of ['', ...directories]) {
        const path = join(dir, sub);
        const directory = lstatSync(path);
        if (!directory.isDirectory() || (directory.mode & 0o7777) !== 0o700) throw new Error('Unsafe directory');
        const expected = [...directories, ...names].filter(p => dirname(p) === (sub || '.'));
        const entries = readdirSync(path);
        if (entries.length !== expected.length || !expected.every(p => entries.includes(basename(p)))) {
          throw new Error('Unexpected entry');
        }
      }
      for (const { name, content } of this.files) {
        const path = join(dir, name);
        const stat = lstatSync(path);
        if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o7777) !== 0o600 || stat.size > 2048) {
          throw new Error('Unexpected type, size, link or mode');
        }
        const actual = readFileSync(path, 'utf8');
        if (folder === 'candidate' && name === source && patched) {
          // Only a numeric multiplier can change; even syntactically valid arbitrary
          // TypeScript is not permitted in the trusted verification process.
          if (actual === content || actual.replace(/return dollars \* [1-9]\d{0,5};/, 'return dollars * 10;') !== content) {
            throw new Error('Empty or unsafe patch');
          }
          code = actual;
        } else if (actual !== content) throw new Error('Unexpected modification');
      }
    }
    return code;
  }
  // Read-only, independent reconstruction of the entire one-file Git patch.
  // A hash of the recorded diff alone cannot show that it describes these bytes.
  expectedPatch() {
    const code = this.inspect(true);
    const original = this.files.find(file => file.name === source)!.content.trimEnd().split('\n');
    const candidate = code.trimEnd().split('\n');
    const hunk = original.flatMap((line, i) => line === candidate[i] ? [` ${line}`] : [`-${line}`, `+${candidate[i]}`]);
    if (candidate.length !== original.length || hunk.length !== original.length + 1) throw new Error('Invalid hunk');
    const a = `a/original/${source}`, b = `b/candidate/${source}`;
    const diff = [`diff --git ${a} ${b}`, `index ${blobs[source].slice(0, 7)}..${blobId(code).slice(0, 7)} 100644`,
      `--- ${a}`, `+++ ${b}`, `@@ -1,${original.length} +1,${candidate.length} @@`, ...hunk, ''].join('\n');
    return { digest: hash(diff), sourceHash: hash(code), diff, files: 1, lines: 2 };
  }
  patch() {
    const code = this.inspect(true);
    // Diff a private copy of the same validated bytes we hash. Never ask Git to
    // reopen worker-controlled paths after validating them.
    const root = join(this.root, `diff-${crypto.randomUUID()}`);
    mkdirSync(root, { mode: 0o700 });
    this.materialize(join(root, 'original'));
    this.materialize(join(root, 'candidate'), code);
    const diff = spawnSync('git', ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', '--abbrev=7',
      '--', `original/${source}`, `candidate/${source}`], { ...options, cwd: root });
    if (diff.status !== 1 || diff.stderr || !diff.stdout.includes('@@') ||
        diff.stdout.split('\n').filter(line => /^[+-][^+-]/.test(line)).length !== 2) throw new Error('Invalid diff');
    return { digest: hash(diff.stdout), sourceHash: hash(code), diff: diff.stdout, files: 1, lines: 2 };
  }
  check(expected: false | string) {
    const code = this.inspect(expected !== false) || this.files.find(file => file.name === source)!.content;
    const sourceHash = hash(code);
    if (expected !== false && sourceHash !== expected) throw new Error('Candidate changed before verification');
    const root = join(this.root, `verify-${crypto.randomUUID()}`);
    this.materialize(root, code);
    const verifyBytes = () => {
      for (const name of names) {
        const digest = createHash('sha256').update(readFileSync(join(root, name))).digest('hex');
        if (digest !== (name === source ? sourceHash : reviewedSha256[name])) throw new Error('Verifier input changed');
      }
    };
    const run = (command: string, args: string[], success: string) => {
      verifyBytes();
      const start = performance.now();
      const result = spawnSync(process.execPath, args, { ...options, cwd: root });
      const durationMs = Math.round(performance.now() - start);
      verifyBytes();
      const complete = !result.error && result.signal === null;
      const passed = complete && result.status === 0 && !result.stderr && result.stdout.trim() === success;
      const reproduced = complete && command === 'currency-assertions' && result.status === 1 && !result.stdout &&
        result.stderr.includes('ERR_ASSERTION') &&
        result.stderr.includes('30 !== 300') && result.stderr.includes('three dollars must be 300 cents');
      return { command, exit: result.status, durationMs, passed, reproduced,
        summary: reproduced ? 'ERR_ASSERTION: three dollars must be 300 cents; 30 !== 300' : passed ? 'passed' : 'failed' };
    };
    const permissions = ['--permission', `--allow-fs-read=${root}`];
    const compile = run('strict-compile', [resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--strict',
      '--noEmit', '--target', 'es2024', source], '');
    const test = run('currency-assertions', [...permissions, assertion], 'Three currency assertions passed');
    const regression = expected === false ? null : { cases: 6, ...run('currency-boundaries',
      [...permissions, '--input-type=module', '--eval', boundaries], 'Six currency boundary assertions passed') };
    if (this.inspect(expected !== false) !== (expected === false ? '' : code)) throw new Error('Candidate changed during verification');
    return { sourceHash, testBlob: blobs[assertion], testHash: reviewedSha256[assertion], compile, test, regression };
  }
}
