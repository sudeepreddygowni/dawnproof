// Stage committed engine bytes only. No checkout, live state, credentials or Git metadata.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, chmodSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = join(userInfo().homedir, 'Library/Application Support/Dawnproof');
const binary = join(base, 'node-26.13.1');
const nodeDigest = '266dec4dce3a6cdcf5cdc38722a00cf5ae6a12cc51068d2a227655bbb75751ec';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sha = path => digest(readFileSync(path));
const root = dirname(fileURLToPath(import.meta.url));
const paths = ['src', 'test', 'tsconfig.json', 'package.json', 'package-lock.json', 'install-runtime.mjs', 'slack-private.bash',
  'runs/stage-04/seeded-discovery.json', 'runs/stage-04/seeded-diagnosis.json', 'runs/stage-04/fixture-candidate.diff'];
function requireSafe(value) {
  if (!value) throw new Error('Invalid local runtime or revision');
}
function privateDir(dir) {
  const s = lstatSync(dir);
  requireSafe(s.isDirectory() && s.uid === process.getuid() && (s.mode & 0o7777) === 0o700 && realpathSync.native(dir) === dir);
}
function executable(path) {
  const s = lstatSync(path);
  requireSafe(s.isFile() && s.uid === process.getuid() && s.nlink === 1 && (s.mode & 0o7777) === 0o500 && sha(path) === nodeDigest);
}
function stage(revision) {
  requireSafe(/^[0-9a-f]{40}$/.test(revision) && root === process.cwd());
  privateDir(base);
  const git = (...args) => execFileSync('/usr/bin/git', ['--no-replace-objects', ...args], { env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
  requireSafe(git('rev-parse', 'HEAD').toString().trim() === revision);
  const files = git('ls-tree', '-r', '-z', revision, '--', ...paths).toString().split('\0').slice(0, -1).map(row => {
    const match = /^100644 blob ([a-f0-9]{40})\t([a-zA-Z0-9][a-zA-Z0-9_./-]+)$/.exec(row);
    requireSafe(match && match[2].split('/').every(part => part && !part.startsWith('.') && part !== 'node_modules') &&
      /^(?:(?:src|test)\/.+\.(?:ts|toml|mjs|txt|Dockerfile)|slack-private\.bash|[^/]+\.(?:json|mjs)|runs\/stage-04\/[^/]+\.(?:json|diff))$/.test(match[2]));
    const bytes = git('cat-file', 'blob', match[1]);
    // Git's own collision-detecting object hash, without filters, must reproduce the tree's blob ID.
    requireSafe(execFileSync('/usr/bin/git', ['--no-replace-objects', 'hash-object', '--no-filters', '--stdin'],
      { input: bytes, env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } }).toString().trim() === match[1]);
    return [match[2], bytes];
  });
  const contents = new Map(files);
  requireSafe(contents.get('install-runtime.mjs').equals(readFileSync(fileURLToPath(import.meta.url))));
  const lock = JSON.parse(contents.get('package-lock.json'));
  for (const [name, spec] of Object.entries(lock.packages)) {
    if (name) requireSafe(spec.resolved?.startsWith('https://registry.npmjs.org/') && /^sha512-[A-Za-z0-9+/]{86}==$/.test(spec.integrity));
  }
  if (!lstatSync(binary, { throwIfNoEntry: false })) {
    requireSafe(sha(process.execPath) === nodeDigest);
    copyFileSync(process.execPath, binary, constants.COPYFILE_EXCL);
    chmodSync(binary, 0o500);
  }
  executable(binary);
  const target = join(base, `runtime-${revision}`);
  mkdirSync(target, { mode: 0o700 });
  for (const [name, bytes] of files) {
    const out = join(target, name);
    mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
    writeFileSync(out, bytes, { mode: 0o400, flag: 'wx', flush: true });
    requireSafe(sha(out) === digest(bytes));
  }
  console.log(JSON.stringify({ revision, files: files.length, nodeDigest, source: treeDigest(target, false) }));
}

// Pin source separately before installing dependencies. Hash all resolved runtime files,
// including compiler output. Neither journal contents nor reports belong to the seal.
function treeDigest(dir, built) {
  const h = createHash('sha256');
  function visit(parent) {
    for (const name of readdirSync(parent).sort()) {
      const path = join(parent, name), key = relative(dir, path);
      if (parent === dir && (['.omega', 'monitor.pin'].includes(name) || (!built && ['dist', 'node_modules'].includes(name)))) continue;
      const s = lstatSync(path);
      requireSafe(s.uid === process.getuid() && (s.isSymbolicLink() || !(s.mode & 0o022)));
      if (s.isDirectory()) visit(path);
      else if (s.isSymbolicLink()) {
        const dest = realpathSync.native(path);
        requireSafe(key.startsWith('node_modules/.bin/') && dest.startsWith(join(dir, 'node_modules') + '/'));
        h.update(JSON.stringify([key, relative(dir, dest)]));
      } else {
        requireSafe(s.isFile() && s.nlink === 1);
        h.update(JSON.stringify([key, sha(path)]));
      }
    }
  }
  visit(dir);
  return h.digest('hex');
}
export function verifyRuntime(source, expected) {
  privateDir(base);
  privateDir(root);
  executable(binary);
  const revision = root.slice(-40);
  requireSafe(process.execPath === binary && process.cwd() === root && /^[a-f0-9]{40}$/.test(revision) &&
    root === join(base, `runtime-${revision}`) && treeDigest(root, false) === source);
  requireSafe(lstatSync(resolve('dist/src/final-dawn.js')).isFile());
  const seal = treeDigest(root, true);
  if (expected !== undefined) requireSafe(expected === seal);
  return { revision, seal };
}
if (import.meta.main) {
  process.umask(0o077);
  const [op, id, seal, ...args] = process.argv.slice(2);
  if (op === 'stage' && process.argv.length === 4) stage(id);
  else if (op === 'seal' && process.argv.length === 4) console.log(JSON.stringify(verifyRuntime(id)));
  else if (op === 'verified' && seal) {
    const { revision } = verifyRuntime(id, seal);
    const { finalDawn } = await import('./dist/src/final-dawn.js');
    await finalDawn(revision, args);
  } else throw new Error('Expected stage, seal or verified');
}
