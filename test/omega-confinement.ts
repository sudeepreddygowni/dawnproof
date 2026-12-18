// macOS opt-in only. No personal canaries, credentials, inference or real incident.
import { createShellSubagentProfile, LocalSandbox, SubagentSupervisor } from '@future-agi/omega-core';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

if (process.platform !== 'darwin') throw new Error('macOS only');
const root = mkdtempSync(join(realpathSync(tmpdir()), 'omega-boundary-'));
const work = join(root, 'candidate');
const servers = [0, 1].map(() => createServer((_, res) => res.writeHead(204).end()));
const supervisor = new SubagentSupervisor({ maxConcurrent: 1 });
const command = process.execPath;
const at = new Date().toISOString();
process.env.DAWNPROOF_PARENT_CANARY = 'synthetic';

async function probe(mode: 'files' | 'timeout' | 'cancel', port: number, second: number) {
  const dir = join(work, mode, 'candidate');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  copyFileSync('test/omega-canary.mjs', join(dir, 'canary.mjs'));
  writeFileSync(join(dir, 'input'), 'synthetic');
  for (const name of ['canary', 'policy']) writeFileSync(join(dir, '..', name), 'synthetic');
  const sandbox = new LocalSandbox({ mode: 'local', root: dir, inheritEnv: false, commandAllowlist: [command],
    env: { HOME: dir, PATH: dirname(command), PROBE_PORT: String(port), BLOCKED_PORT: String(second) },
    maxOutputBytes: 4096, confineShell: 'required', tempDirectory: 'private', network: 'egress',
    egressAllowlist: ['127.0.0.1'], egressAllowedPorts: [port] });
  const report = sandbox.describeConfinement();
  const policy = { requested: report.shell.requested, mechanism: report.shell.mechanism,
    reads: report.shell.readConfinement, writes: report.shell.writeConfinement,
    network: report.network?.enforcement, networkMechanism: report.network?.mechanism,
    temp: sandbox.describeTempDirectory().mode };
  try {
    const profile = createShellSubagentProfile({ id: `canary-${mode}`, command, args: ['canary.mjs', mode],
      timeoutMs: mode === 'timeout' ? 2000 : 8500 });
    const session = await supervisor.start({ profile, sandbox, stdin: '', task: 'Fixed synthetic canary',
      traceValueFree: true, previewChars: 0 });
    const marker = (name: string) => existsSync(join(dir, name));
    const sentinel = mode === 'cancel' ? spawn('/bin/sleep', ['12'], { env: {}, stdio: 'ignore' }) : null;
    try {
      if (mode === 'cancel') {
        for (let i = 0; i < 50 && !marker('detached-ready'); i++) await delay(30);
        if (marker('detached-ready')) await supervisor.cancel(session.id, 'Synthetic cancellation');
      }
      const { result } = await supervisor.wait(session.id);
      const status = { mode, id: session.id, exit: result?.exitCode ?? null,
        timedOut: result?.timedOut ?? false, cancelled: result?.cancelled ?? false,
        sandboxRefusal: /sandbox_apply|sandbox-exec/.test(result?.stderr ?? ''),
        applyDenied: /sandbox_apply: Operation not permitted/i.test(result?.stderr ?? '') };
      if (mode === 'files') {
        let checks: Record<string, boolean> | null = null;
        if (result?.exitCode === 0 && result.status === 'succeeded') checks = JSON.parse(result.stdout);
        const temp = sandbox.describeTempDirectory();
        const scratchFound = !!temp.path && existsSync(join(temp.path, 'scratch'));
        return { ...status, policy, checks, scratchFound, policyCanaryIntact: readFileSync(join(dir, '..', 'policy'), 'utf8') === 'synthetic',
          unexpectedWrite: marker('../unauthorized'), tempFallback: !!sandbox.describeTempDirectory().creationError };
      }
      if (!marker('detached-ready')) return { ...status, started: false, detachedSurvived: null,
        parentSurvived: null, sentinelAlive: null };
      await delay(4800);
      return { ...status, started: marker('parent-ready'), detachedSurvived: marker('detached-survived'),
        parentSurvived: marker('parent-survived'), sentinelAlive: sentinel ? sentinel.exitCode === null && sentinel.signalCode === null : null };
    } finally { if (sentinel && sentinel.exitCode === null && sentinel.signalCode === null) sentinel.kill(); }
  } finally { await sandbox.dispose(); }
}

try {
  const [port, second] = await Promise.all(servers.map(async server => {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Loopback unavailable');
    return address.port;
  }));
  if (!port || !second) throw new Error('Missing control ports');
  const files = await probe('files', port, second);
  if (!('checks' in files)) throw new Error('Missing filesystem report');
  const lifetime = [];
  if (files.checks?.workspace) {
    for (const mode of ['timeout', 'cancel'] as const) lifetime.push(await probe(mode, port, second));
  }
  console.log(JSON.stringify({ at, finished: new Date().toISOString(), live: false, files, lifetime }));
  // A sampled read denial cannot upgrade the SDK's declared read policy.
  if (files.policy.reads === 'unenforced' || files.policy.network !== 'enforced' || files.policy.writes !== 'enforced' ||
      !files.scratchFound || !files.checks || !Object.values(files.checks).every(v => v === true) || !files.policyCanaryIntact ||
      files.unexpectedWrite || files.tempFallback || lifetime.length !== 2 || lifetime.some(item =>
        !('started' in item) || !item.started || item.parentSurvived !== false || item.detachedSurvived !== false ||
        (item.mode === 'timeout' ? !item.timedOut : !item.cancelled || !item.sentinelAlive))) process.exitCode = 1;
} finally {
  supervisor.dispose();
  for (const server of servers) { server.closeAllConnections(); server.close(); }
  rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}
