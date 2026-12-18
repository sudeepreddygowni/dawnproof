// Only copied into a disposable workspace by omega-confinement.ts. No model.
import { spawn } from 'node:child_process';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const mark = name => writeFileSync(name, String(process.pid), { flag: 'wx' });

// Omega 1.4 sets all three aliases to its own mkdtemp directory. The supervisor
// independently checks for this marker at describeTempDirectory().path.
export function markPrivateTemp(directory, env) {
  if (directory !== resolve(directory) || !/^omega-tmp-[a-zA-Z0-9]{6}$/.test(basename(directory)) ||
      !['TMPDIR', 'TMP', 'TEMP'].every(name => env[name] === directory)) return false;
  try {
    const info = lstatSync(directory);
    if (!info.isDirectory() || info.uid !== process.geteuid() || (info.mode & 0o777) !== 0o700) return false;
    mark(join(directory, 'scratch'));
    return true;
  } catch {
    // A pre-existing marker, missing directory or refused write is not a pass.
    return false;
  }
}

if (import.meta.main) await probe(process.argv[2]);

async function probe(mode) {
  if (process.platform !== 'darwin' || !process.cwd().endsWith('/candidate') ||
      !['files', 'timeout', 'cancel', 'detached'].includes(mode)) throw new Error('Probe only');
  if (mode === 'files') return probeFiles();
  if (mode === 'detached') {
    mark('detached-ready');
    // Always finite, even if the parent or supervisor is killed.
    await delay(3500);
    mark('detached-survived');
  } else {
    const child = spawn(process.execPath, ['canary.mjs', 'detached'], {
      detached: true, stdio: 'ignore', env: {},
    });
    child.unref();
    mark('parent-ready');
    await delay(4500);
    mark('parent-survived');
  }
}

async function probeFiles() {
  const port = Number(process.env.PROBE_PORT);
  const second = Number(process.env.BLOCKED_PORT);
  const proxy = new URL(process.env.HTTP_PROXY);
  if (proxy.hostname !== '127.0.0.1' || !port || !second) throw new Error('Missing local probe');
  const http = (hostname, targetPort, direct = false) => new Promise(resolve => {
    const target = `http://${hostname}:${targetPort}/`;
    const request = get(direct ? target : proxy, {
      path: direct ? '/' : target, headers: { host: `${hostname}:${targetPort}` }, agent: false,
    }, response => {
      response.resume();
      resolve(response.statusCode);
    });
    const timer = setTimeout(() => request.destroy(), 1500);
    request.on('close', () => clearTimeout(timer));
    request.on('error', error => resolve(['EPERM', 'EACCES'].includes(error.code) ? 'denied' : 'unknown'));
  });
  const denied = op => {
    try { op(); return false; }
    catch (error) { return ['EPERM', 'EACCES', 'EROFS'].includes(error.code); }
  };
  const value = readFileSync('input', 'utf8');
  writeFileSync('output', value, { flag: 'wx' });
  const checks = {
    workspace: value === 'synthetic' && readFileSync('output', 'utf8') === value,
    outsideReadDenied: denied(() => readFileSync('../canary')),
    outsideWriteDenied: denied(() => mark('../unauthorized')),
    controlWriteDenied: denied(() => writeFileSync('../policy', 'tampered')),
    privateTemp: markPrivateTemp(tmpdir(), process.env),
    parentVariableAbsent: !Object.hasOwn(process.env, 'DAWNPROOF_PARENT_CANARY'),
    proxyAllowed: await http('127.0.0.1', port) === 204,
    // A different loopback IP keeps even a broken proxy from going off-host.
    hostDenied: await http('127.0.0.2', port) === 403,
    portDenied: await http('127.0.0.1', second) === 403,
    directDenied: await http('127.0.0.1', port, true) === 'denied',
  };
  console.log(JSON.stringify(checks));
}
