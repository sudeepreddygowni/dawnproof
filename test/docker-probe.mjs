// Standalone, non-inference feasibility probe for a disposable Linux container.
// Never use this result as a launch credential or a whole-runner attestation.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { connect } from 'node:net';
import { randomUUID } from 'node:crypto';

if (process.platform !== 'linux' || process.getuid() !== 65534 || process.pid !== 1 || process.cwd() !== '/candidate') {
  throw new Error('Run only inside the documented disposable container');
}
const status = readFileSync('/proc/self/status', 'utf8');
const checks = {
  noCapabilities: /^CapEff:\s+0+$/m.test(status),
  noNewPrivileges: /^NoNewPrivs:\s+1$/m.test(status),
  seccomp: /^Seccomp:\s+2$/m.test(status),
  noDockerSocket: !existsSync('/var/run/docker.sock'),
  environment: Object.keys(process.env).every(key => ['PATH', 'HOME', 'LANG'].includes(key)),
  loopbackOnly: Object.keys(networkInterfaces()).every(name => name === 'lo'),
};
if (!Object.values(checks).every(Boolean)) throw new Error('Unexpected probe environment');

const nonce = randomUUID();
const forbidden = `/tmp/${nonce}`;
writeFileSync(nonce, nonce, { flag: 'wx', mode: 0o600 });
writeFileSync(forbidden, nonce, { flag: 'wx', mode: 0o600 });
chmodSync(forbidden, 0);
function denied(operation) {
  try { operation(); return false; }
  catch (error) { return ['EACCES', 'EROFS', 'EPERM'].includes(error.code); }
}
const networkDenied = await new Promise(resolve => {
  // RFC 5737 documentation address. A timeout is NOT evidence of denial.
  const socket = connect({ host: '192.0.2.1', port: 443 });
  const finish = value => { socket.destroy(); resolve(value); };
  socket.setTimeout(1500, () => finish(false));
  socket.once('connect', () => finish(false));
  socket.once('error', error => finish(['ENETUNREACH', 'EPERM', 'EACCES'].includes(error.code)));
});
const probe = spawnSync('/usr/bin/unshare', ['--user', '--mount', '--net', '/bin/true'], {
  encoding: 'utf8', timeout: 3000, maxBuffer: 1024, killSignal: 'SIGKILL',
});
const namespaces = probe.error?.code === 'ENOENT' ? 'tool_missing' : probe.status === 0 ? 'available' :
  /Operation not permitted|Permission denied/.test(probe.stderr ?? '') ? 'denied' : 'unknown';
const results = { ...checks, workspace: readFileSync(nonce, 'utf8') === nonce,
  syntheticReadDenied: denied(() => readFileSync(forbidden)),
  syntheticWriteDenied: denied(() => writeFileSync(forbidden, 'changed')),
  rootWriteDenied: denied(() => writeFileSync(`/${nonce}`, nonce, { flag: 'wx' })), networkDenied };
console.log(JSON.stringify({ at: new Date().toISOString(), probe: 'docker-prerequisites-v1',
  architecture: process.arch, node: process.version, results, namespaces, live: false }));
if (!Object.values(results).every(Boolean) || namespaces !== 'available') process.exitCode = 1;
