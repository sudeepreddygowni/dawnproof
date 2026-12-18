// Only copied into a disposable workspace by omega-confinement.ts. No model.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const mode = process.argv[2];
if (process.platform !== 'darwin' || !process.cwd().endsWith('/candidate') ||
    !['files', 'timeout', 'cancel', 'detached'].includes(mode)) throw new Error('Probe only');
const mark = name => writeFileSync(name, String(process.pid), { flag: 'wx' });
if (mode === 'detached') {
  mark('detached-ready');
  // Always finite, even if the parent or supervisor is killed.
  await delay(3500);
  mark('detached-survived');
} else if (mode !== 'files') {
  const child = spawn(process.execPath, ['canary.mjs', 'detached'], {
    detached: true, stdio: 'ignore', env: {},
  });
  child.unref();
  mark('parent-ready');
  await delay(4500);
  mark('parent-survived');
} else {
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
    privateTemp: !!process.env.TMPDIR && !denied(() => mark(join(process.env.TMPDIR, 'scratch'))),
    parentVariableAbsent: !Object.hasOwn(process.env, 'DAWNPROOF_PARENT_CANARY'),
    proxyAllowed: await http('127.0.0.1', port) === 204,
    // A different loopback IP keeps even a broken proxy from going off-host.
    hostDenied: await http('127.0.0.2', port) === 403,
    portDenied: await http('127.0.0.1', second) === 403,
    directDenied: await http('127.0.0.1', port, true) === 'denied',
  };
  console.log(JSON.stringify(checks));
}
