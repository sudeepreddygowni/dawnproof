// Finite PID-namespace canary for a detached, networkless test container.
// The detached child deliberately outlives the application deadline. Neither
// process has Docker access. Verify the ID and final state from the host.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';

const mode = process.argv[2];
if (process.platform !== 'linux' || process.getuid() !== 65534 || process.pid !== 1 ||
    !['timeout', 'cancel', 'sentinel'].includes(mode) || !/^Seccomp:\s+2$/m.test(readFileSync('/proc/self/status', 'utf8'))) {
  throw new Error('Disposable PID namespace required');
}
const child = spawn('/bin/sleep', ['180'], { detached: true, env: {}, stdio: 'ignore' });
await once(child, 'spawn');
const report = event => console.log(JSON.stringify({ at: new Date().toISOString(), mode, event,
  childAlive: child.exitCode === null && child.signalCode === null, pid: process.pid, child: child.pid }));
report('ready');
process.once('SIGTERM', () => { report('terminated'); process.exit(143); });
setTimeout(() => { report('deadline'); process.exit(124); }, mode === 'timeout' ? 2000 : 120000);
