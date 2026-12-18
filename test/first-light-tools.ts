// Opt-in diagnostic, not a live session or a simulated repair. The local HTTP
// sink only counts advertised tools and refuses the request without answering.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { replayEvidence } from '../src/repair/cli.js';
import { buildTask } from '../src/repair/task.js';
import { sessionUsage, tirionLaunch, workerSettingsMatch } from '../src/repair/worker.js';
import { createShellSubagentProfile, LocalSandbox, SubagentSupervisor } from '@future-agi/omega-core';

const root = mkdtempSync(join(tmpdir(), 'dawnproof-tools-'));
const launch = tirionLaunch(buildTask(replayEvidence(), 'live'), root);
const env = { PATH: '/usr/bin:/bin', HOME: root, TIRION_HOME: join(root, 'state'), ...launch.env };
const command = process.argv[2];
if (!command?.startsWith('/') || !command.endsWith('/tirion')) throw new Error('Supply the absolute Tirion executable');
// Negative routing control: count connections but never forward any bytes.
let proxyConnections = 0;
let sinkPort = 0, proxyToSink = 0;
const proxy = createServer((req, res) => {
  if (req.headers.host === `127.0.0.1:${sinkPort}`) proxyToSink++;
  res.writeHead(403).end();
});
proxy.on('connect', (req, socket) => {
  if (req.url === `127.0.0.1:${sinkPort}`) proxyToSink++;
  socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
});
proxy.on('connection', () => { proxyConnections++; });
const requests: string[][] = [];
let editFollowUp: boolean | null = null;
const sink = createServer(async (req, res) => {
  try {
    if (req.method !== 'POST' || req.headers.authorization !== 'Bearer synthetic') return;
    let data = '';
    for await (const chunk of req) {
      data += chunk;
      if (data.length > 1_000_000) return;
    }
    const body = JSON.parse(data);
    const patch = body.tools.find((tool: { name?: string }) => tool.name === 'apply_patch');
    if (patch?.parameters?.properties) editFollowUp = Object.hasOwn(patch.parameters.properties, 'then_run');
    requests.push(body.tools.map((t: { function?: { name: string }; name?: string; type: string }) =>
      t.function?.name ?? t.name ?? t.type).sort());
  } catch { requests.push(['invalid']); }
  finally { res.writeHead(503, { Connection: 'close' }).end(); }
});
try {
  const inspect = (args: string[]) => spawnSync(command, ['--cd', root, ...args], {
    cwd: root, env, encoding: 'utf8', timeout: 8000, maxBuffer: 512_000, killSignal: 'SIGKILL',
  });
  const validation = inspect(['config', 'validate', '--strict']);
  const dump = inspect(['config', 'dump']);
  const shellDenied = ['git status', 'npm test', '/usr/bin/true'].every(target => {
    const check = inspect(['permissions', 'check', 'shell', '--target', target, '--json']);
    const policy = check.status === 0 && JSON.parse(check.stdout).data;
    return policy?.decision === 'Deny' && policy.selected_sandbox_tier?.mode === 'required' &&
      !policy.session_grants?.applied;
  });
  const settings = readFileSync(launch.env.TIRION_SETTINGS_PATH, 'utf8');
  const effective = validation.status === 0 && validation.stdout.includes('config OK') &&
    dump.status === 0 && workerSettingsMatch(dump.stdout);
  if (!effective || !shellDenied) throw new Error('Worker profile not confirmed');
  sink.listen(0, '127.0.0.1');
  await once(sink, 'listening');
  const address = sink.address();
  if (!address || typeof address === 'string') throw new Error('Missing loopback listener');
  sinkPort = address.port;
  // Only the capture transport differs. Never configure or use a real account.
  const probe = join(root, 'capture.toml');
  writeFileSync(probe, settings.replace('[provider_profiles.chatgpt]', '[provider_profiles.capture]')
    .replace('service = "openai_codex"', `service = "openai_compatible"
base_url = "http://127.0.0.1:${address.port}/v1"
authentication = { primary = { source = "environment", name = "CAPTURE_KEY" } }`) +
    '\n[provider_profiles.capture.model_overrides."gpt-6.3-astra"]\nwire = "responses"\n', { flag: 'wx', mode: 0o600 });
  const args = launch.args.map(arg => arg === 'chatgpt' ? 'capture' : arg);
  if (args[args.indexOf('--build-provider-profile') + 1] !== 'capture') throw new Error('Unexpected profile');
  const workerEnv = { ...env, TIRION_SETTINGS_PATH: probe, CAPTURE_KEY: 'synthetic' };
  const stdin = 'Synthetic tool surface check. No action requested.';
  const outer = process.argv[3] === '--omega';
  let out = '', err = '';
  let exit: number | null = null;
  if (outer) {
    const sandbox = new LocalSandbox({ mode: 'local', root, commandAllowlist: [command], inheritEnv: false,
      env: workerEnv, confineShell: 'required', tempDirectory: 'private', maxOutputBytes: 8192,
      network: 'egress', egressAllowlist: ['127.0.0.1'], egressAllowedPorts: [address.port] });
    const supervisor = new SubagentSupervisor({ maxConcurrent: 1 });
    try {
      const profile = createShellSubagentProfile({ id: 'tools-check', command, args, timeoutMs: 20_000 });
      const session = await supervisor.start({ task: 'Synthetic tool check', profile, sandbox, stdin,
        traceValueFree: true, previewChars: 0 });
      const { result } = await supervisor.wait(session.id);
      out = result?.stdout ?? '';
      err = result?.stderr ?? '';
      exit = result?.exitCode ?? null;
    } finally { supervisor.dispose(); await sandbox.dispose(); }
  } else {
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    const endpoint = proxy.address();
    if (!endpoint || typeof endpoint === 'string') throw new Error('Missing proxy control');
    const variables: Record<string, string> = {};
    for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY']) {
      variables[key] = variables[key.toLowerCase()] = `http://127.0.0.1:${endpoint.port}`;
    }
    const child = spawn(command, args, { cwd: root, env: { ...workerEnv, ...variables },
      timeout: 20_000, killSignal: 'SIGKILL', stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdout.on('data', chunk => { if (out.length < 8192) out += chunk; });
    child.stderr.on('data', chunk => { if (err.length < 8192) err += chunk; });
    child.stdin.on('error', () => {}).end(stdin);
    [exit] = await once(child, 'close');
  }
  const lookup = spawnSync(command, ['--cd', root, 'sessions', 'show', launch.session, '--json'], {
    cwd: root, env: { ...env, TIRION_SETTINGS_PATH: probe }, encoding: 'utf8', timeout: 5000, maxBuffer: 32768,
  });
  let identity = false, required = false, connectionLost = false;
  try {
    const result = JSON.parse(out);
    connectionLost = result.exit_classification === 'connection_lost';
    identity = lookup.status === 0 && sessionUsage(lookup.stdout, launch.session).sessionId === result.session_id;
    required = result.sandbox_degraded === false && result.permissions?.mode === 'fail-on-ask';
  } catch { /* A refused launch has no session or result. */ }
  const exact = requests.length === 1 && JSON.stringify(requests[0]) === '["apply_patch","read_slice"]';
  console.log(JSON.stringify({ at: new Date().toISOString(), probe: 'loopback-rejection', live: false,
    outer, effective, shellDenied, requests, editFollowUp, exit, identity, required, exact,
    controlProxyConnections: outer ? null : proxyConnections, proxyToSink: outer ? null : proxyToSink,
    connectionLost, sandboxRefusal: /sandbox_apply|sandbox-exec/.test(err),
    applyDenied: /sandbox_apply: Operation not permitted/i.test(err), unknownToolWarning: /matched no known tool/.test(err) }));
  if (!shellDenied || !exact || !identity || !required || exit !== 1 || /matched no known tool/.test(err)) process.exitCode = 1;
} finally {
  proxy.closeAllConnections();
  proxy.close();
  sink.closeAllConnections();
  sink.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}
