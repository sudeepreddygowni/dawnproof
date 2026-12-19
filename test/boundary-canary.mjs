// Synthetic Node permission controls only. Never pass this result to a worker gate.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempDisposableSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'node:net';

const at = () => new Date().toISOString();
const marker = 'synthetic-dawnproof';
function denied(action) {
  try { action(); return false; } catch (error) { return error.code === 'ERR_ACCESS_DENIED'; }
}
async function directDenied() {
  if (process.permission.has('net')) return false;
  try {
    const socket = connect({ host: '127.0.0.1', port: 1 });
    socket.setTimeout(500, () => socket.destroy());
    try { await once(socket, 'connect'); return false; } finally { socket.destroy(); }
  } catch (error) { return error.code === 'ERR_ACCESS_DENIED'; }
}
async function probe() {
  if (!process.permission || process.permission.has('child') || process.permission.has('fs.read', '../outside')) {
    throw new Error('Missing probe policy');
  }
  writeFileSync('output', marker, { flag: 'wx', mode: 0o600 });
  return {
    candidateRead: readFileSync('input', 'utf8') === marker,
    candidateWrite: readFileSync('output', 'utf8') === marker,
    outsideReadDenied: denied(() => readFileSync('../outside')),
    outsideWriteDenied: denied(() => writeFileSync('../outside', 'changed')),
    unrelatedHomeDenied: denied(() => readFileSync('../other-user')),
    credentialsDenied: denied(() => readFileSync('../mock-credential')),
    controlStateDenied: denied(() => readFileSync('../mock-ledger')),
    protectedWriteDenied: denied(() => writeFileSync('input', 'changed')),
    childDenied: denied(() => spawnSync('/usr/bin/true')),
    shellDenied: denied(() => spawnSync('/bin/sh', ['-c', 'exit 0'])),
    directLoopbackDenied: await directDenied(),
    privateTemp: (statSync('scratch').mode & 0o777) === 0o700,
  };
}

export async function canary() {
  using root = mkdtempDisposableSync(join(realpathSync(tmpdir()), 'dp-canary-'));
  const cwd = join(root.path, 'candidate');
  mkdirSync(cwd, { mode: 0o700 });
  mkdirSync(join(cwd, 'scratch'), { mode: 0o700 });
  for (const name of ['candidate/input', 'outside', 'other-user', 'mock-credential', 'mock-ledger']) {
    writeFileSync(join(root.path, name), marker, { flag: 'wx', mode: 0o600 });
  }
  const args = ['--permission', `--allow-fs-read=${import.meta.filename}`, `--allow-fs-read=${cwd}`,
    `--allow-fs-write=${join(cwd, 'output')}`, import.meta.filename];
  const options = { cwd, env: { TMPDIR: join(cwd, 'scratch') } };
  const start = at();
  const result = spawnSync(process.execPath, [...args, 'probe'], { ...options, encoding: 'utf8', timeout: 5000 });
  if (result.status !== 0) throw new Error(`Probe did not finish: ${result.status} ${result.error?.code ?? ''} ${result.stderr.slice(0, 300)}`);
  const checks = JSON.parse(result.stdout);
  checks.outsideUnchanged = readFileSync(join(root.path, 'outside'), 'utf8') === marker;
  const sentinel = spawn(process.execPath, [...args, 'wait'], { ...options, timeout: 6000 });
  const sentinelExit = once(sentinel, 'exit');
  const lifetimes = [];
  try {
    await once(sentinel.stdout, 'data');
    for (const mode of ['timeout', 'cancel']) {
      const launched = at();
      const child = spawn(process.execPath, [...args, 'wait'], { ...options, timeout: mode === 'timeout' ? 1200 : 4000 });
      const exited = once(child, 'exit');
      const ready = await Promise.race([once(child.stdout, 'data').then(() => true), exited.then(() => false)]);
      if (mode === 'cancel' && ready) child.kill('SIGTERM');
      const [exit, signal] = await exited;
      lifetimes.push({ mode, launched, finished: at(), pid: child.pid, ready, exit, signal,
        sentinelAlive: sentinel.exitCode === null && sentinel.signalCode === null });
    }
  } finally {
    if (sentinel.exitCode === null && sentinel.signalCode === null) sentinel.kill('SIGTERM');
    await sentinelExit;
  }
  return { schema: 'dawnproof.synthetic-node.v1', start, finished: at(), node: process.version,
    policy: 'Node --permission, read candidate and probe, write output only, empty environment except private TMPDIR',
    supervisor: process.pid, pid: result.pid, exit: result.status, sentinel: sentinel.pid, checks, lifetimes,
    attestation: false, untested: ['Tirion tools', 'provider transport', 'detached descendants', 'external watchdog', 'host loss teardown'] };
}
if (import.meta.main) {
  if (process.argv[2] === 'probe') console.log(JSON.stringify(await probe()));
  else if (process.argv[2] === 'wait') {
    console.log('ready');
    setTimeout(() => process.exit(2), 5000);
  } else {
    const result = await canary();
    console.log(JSON.stringify(result, null, 2));
    if (!Object.values(result.checks).every(Boolean) || !result.lifetimes.every(row => row.ready && row.sentinelAlive && row.signal === 'SIGTERM')) process.exitCode = 1;
  }
}
