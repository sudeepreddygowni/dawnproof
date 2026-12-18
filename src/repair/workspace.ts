import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { hash } from '../fixture.js';
import { assertion, blobs, source, workflow, type RepairTask } from './task.js';

const env = { PATH: '/usr/bin:/bin', LANG: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' };
const options = { encoding: 'utf8', env, timeout: 10_000, maxBuffer: 16_384, killSignal: 'SIGKILL' } as const;
const names = Object.keys(blobs) as (keyof typeof blobs)[];
const directories = ['src', 'test', '.github', '.github/workflows'];
// Pin the reviewed seed bytes independently of Git's object IDs.
const reviewedSha256 = {
  [source]: 'fa2c6f013281139716e0050e701d2ec990d33e1e9b4a3b7de20b0be402304642',
  [assertion]: 'dc045545a16179b2f437ba61542535322c16547306a15fa6640e0663c30de50d',
  [workflow]: '9b2b91933697653ceb74ee5a68ea940a94cfd651d89ba54caa9cf44360d84d55',
} satisfies Record<keyof typeof blobs, string>;

function trustedFiles(task: RepairTask) {
  return names.map(name => {
    const bytes = task.mode === 'live'
      ? execFileSync('git', ['cat-file', 'blob', `${task.sha}:${name}`], { ...options, encoding: 'buffer' })
      : readFileSync(`test/data/seed/${basename(name)}.txt`);
    if (createHash('sha256').update(bytes).digest('hex') !== reviewedSha256[name]) {
      throw new Error('Untrusted fixture content');
    }
    const blob = execFileSync('git', ['hash-object', '--stdin', '--no-filters'], { ...options, input: bytes });
    if (blob.trim() !== blobs[name]) throw new Error('Untrusted fixture blob');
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
    this.files = trustedFiles(task);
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
    if (realpathSync(this.root) !== this.root) throw new Error('Escaped attempt');
    let code = '';
    for (const folder of ['original', 'candidate']) {
      const dir = join(this.root, folder);
      for (const sub of ['', ...directories]) {
        const path = join(dir, sub);
        if (!lstatSync(path).isDirectory()) throw new Error('Not a directory');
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
  patch() {
    const code = this.inspect(true);
    // Diff a private copy of the same validated bytes we hash. Never ask Git to
    // reopen worker-controlled paths after validating them.
    const root = join(this.root, `diff-${crypto.randomUUID()}`);
    mkdirSync(root, { mode: 0o700 });
    this.materialize(join(root, 'original'));
    this.materialize(join(root, 'candidate'), code);
    const diff = spawnSync('git', ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color',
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
    const run = (compile: boolean) => {
      const start = performance.now();
      const result = compile ? spawnSync(process.execPath,
        [resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--strict', '--noEmit', '--target', 'es2024', source], { ...options, cwd: root })
        : spawnSync(process.execPath, ['--permission', `--allow-fs-read=${root}`, assertion], { ...options, cwd: root });
      const passed = result.status === 0 && (compile || result.stdout.trim() === 'Three currency assertions passed');
      const reproduced = !compile && result.status === 1 && result.stderr.includes('ERR_ASSERTION') &&
        result.stderr.includes('30 !== 300') && result.stderr.includes('three dollars must be 300 cents');
      return { command: compile ? 'strict-compile' : 'currency-assertions', exit: result.status,
        durationMs: Math.round(performance.now() - start), passed, reproduced,
        summary: reproduced ? 'ERR_ASSERTION: three dollars must be 300 cents; 30 !== 300' : passed ? 'passed' : 'failed' };
    };
    return { sourceHash, testBlob: blobs[assertion], compile: run(true), test: run(false) };
  }
}
