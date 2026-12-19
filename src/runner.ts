import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { monitorNamespace, runConnected, type Target } from './connected.js';
import { validateWindow, type Window } from './night-state.js';

export type Policy = { origin: string; workspace: string; target: Target; synthetic: boolean };
type Session = { runner: string; workspace: string; credential: string };
type Claim = { id: string; lease: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const token = /^[\w-]{43}$/;
const fixture = { repository: 'acme/widgets', repositoryId: 42, branch: 'main', workflowId: 123,
  project: 'acme_widgets', organization: 'acme' };
function requirePolicy(ok: unknown): asserts ok {
  if (!ok) throw new Error('Local runner policy denied');
}
function fields(value: unknown, keys: string): asserts value is Record<string, unknown> {
  requirePolicy(value && typeof value === 'object' && isDeepStrictEqual(Object.keys(value).sort(), keys.split(' ').sort()));
}
function integer(n: unknown, low: number, high: number): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= low && n <= high;
}
function time(ms: number, zone: string) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(ms);
  const offset = parts.find(p => p.type === 'timeZoneName')?.value.slice(3) || '+00:00';
  const minutes = (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4))) * (offset[0] === '-' ? -1 : 1);
  return new Date(ms + minutes * 60_000).toISOString().slice(0, -1) + offset;
}
function checkPolicy(policy: Policy) {
  fields(policy, 'workspace target synthetic origin');
  const { origin, workspace, target, synthetic } = policy;
  requirePolicy(typeof origin === 'string' && new URL(origin).origin === origin && typeof workspace === 'string' && uuid.test(workspace));
  monitorNamespace(workspace, target, synthetic);
  if (synthetic) requirePolicy(/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(origin) && isDeepStrictEqual(target, fixture));
  else requirePolicy(origin.startsWith('https://') && process.env.DAWNPROOF_ALLOW_MONITORING === '1');
}
export function authorizeCommand(raw: unknown, policy: Policy, runner: string, now = Date.now()) {
  checkPolicy(policy);
  fields(raw, 'id workspace runner lease policy target start end limits');
  const { id, lease, start, end, limits } = raw;
  requirePolicy(raw.policy === 'monitor' && raw.workspace === policy.workspace && raw.runner === runner && uuid.test(runner) &&
    isDeepStrictEqual(raw.target, policy.target) && typeof id === 'string' && /^s-[a-f0-9]{32}$/.test(id) &&
    typeof lease === 'string' && token.test(lease) && integer(start, 1, now) && integer(end, now + 1, start + 21_600_000));
  fields(limits, 'zone intervalMs incidents apiRequests');
  const { zone, intervalMs, incidents, apiRequests } = limits;
  requirePolicy(typeof zone === 'string' && /^[A-Za-z][\w/+.-]{0,63}$/.test(zone) && integer(intervalMs, 60_000, 3_600_000) &&
    integer(incidents, 1, 50) && integer(apiRequests, 1, 360));
  const config: Window = { id, mode: 'monitor', start: time(start, zone), end: time(end, zone), zone, intervalMs,
    concurrency: 1, maxRuntimeMs: end - start, limits: { incidents, apiRequests, repairs: 0, diagnoses: 0, modelRequests: 0 } };
  validateWindow(config);
  return { claim: { id, lease }, config };
}

// No cookie jar, redirects, provider credentials or server-selected endpoints.
async function post(policy: Policy, body: object, session?: Session): Promise<Record<string, unknown>> {
  const response = await fetch(`${policy.origin}/api/runner`, { method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(session && { Authorization: `Bearer ${session.credential}` }) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  if (!response.ok || !response.body) throw new Error('Runner request refused');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let remaining = 8192;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    remaining -= part.value.length;
    if (remaining < 0) {
      await reader.cancel();
      throw new Error('Oversized runner response');
    }
    chunks.push(part.value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function heartbeat(policy: Policy, session: Session, active: (Claim & {stage: string}) | null,
  connectivity = { github: false, sonar: false }) {
  return post(policy, { action: 'heartbeat', version: '0.1.0', synthetic: policy.synthetic, active,
    capabilities: { monitoring: true, scheduling: true, ...connectivity, omega: true,
      tirion: false, containment: false, repair: false } }, session);
}
async function work(policy: Policy, session: Session, command: unknown, signal: AbortSignal) {
  let authorized;
  try { authorized = authorizeCommand(command, policy, session.runner); }
  catch (error) {
    const { id, lease } = command as Partial<Claim>;
    if (typeof id === 'string' && /^s-[a-f0-9]{32}$/.test(id) && typeof lease === 'string' && token.test(lease)) {
      await post(policy, { action: 'fail', id, lease, reason: 'policy_denied' }, session);
    }
    throw error;
  }
  const { claim, config } = authorized;
  // Never retry an uncertain ACK. Only a committed ACK may start Omega.
  const ack = await post(policy, { action: 'ack', ...claim }, session);
  requirePolicy(ack.ok === true);
  const cancel = new AbortController();
  const done = new AbortController();
  let disconnected = false, stage = 'running';
  const pulse = (async () => {
    while (!done.signal.aborted) {
      await pause(10_000, null, {signal: done.signal}).catch(() => undefined);
      if (done.signal.aborted) return;
      try {
        const reply = await heartbeat(policy, session, { ...claim, stage });
        if (reply.stop === false) continue;
        if (reply.stop !== true) disconnected = true;
      } catch { disconnected = true; }
      cancel.abort();
      return;
    }
  })();
  let reason = 'engine_interrupted';
  try {
    const report = await runConnected(policy.workspace, policy.target, config, { synthetic: policy.synthetic,
      signal: AbortSignal.any([signal, cancel.signal]), progress: value => { stage = value; } });
    done.abort();
    await pulse;
    if (disconnected) throw new Error('Lost control connection');
    reason = 'report_rejected';
    const receipt = await post(policy, { action: 'finish', ...claim, report }, session);
    requirePolicy(receipt.ok === true);
    return report;
  } catch (error) {
    await post(policy, { action: 'fail', ...claim, reason }, session).catch(() => undefined);
    throw error;
  } finally { done.abort(); await pulse; }
}

export async function serve(local: Policy, code: string, signal: AbortSignal, once = false) {
  const policy = structuredClone(local);
  checkPolicy(policy);
  requirePolicy(token.test(code));
  const paired = await post(policy, { action: 'pair', code, synthetic: policy.synthetic });
  const { workspace, runner, credential } = paired;
  requirePolicy(workspace === policy.workspace && typeof runner === 'string' && uuid.test(runner) &&
    typeof credential === 'string' && token.test(credential));
  const session = { runner, workspace, credential };
  let connectivity = { github: false, sonar: false };
  while (!signal.aborted) {
    const { command } = await heartbeat(policy, session, null, connectivity);
    if (command !== null) {
      const report = await work(policy, session, command, signal);
      if (once) return report;
      const last = report.observations.at(-1);
      connectivity = { github: Boolean(!policy.synthetic && last?.ci && last.ci.status !== 'unavailable'),
        sonar: Boolean(!policy.synthetic && last?.sonar && last.sonar.status !== 'unavailable') };
    }
    await pause(10_000, null, { signal }).catch(() => undefined);
  }
  return undefined;
}

if (import.meta.main) {
  try {
    const stop = new AbortController();
    process.once('SIGINT', () => stop.abort());
    process.once('SIGTERM', () => stop.abort());
    const [, , origin, workspace, selection] = process.argv;
    requirePolicy(origin && workspace && selection && process.argv.length === 5 && !process.stdin.isTTY);
    const synthetic = selection === 'synthetic';
    const target: Target = synthetic ? fixture : JSON.parse(selection);
    let input = '';
    for await (const part of process.stdin) {
      input += part;
      requirePolicy(input.length <= 45);
    }
    await serve({ origin, workspace, target, synthetic }, input.trim(), stop.signal);
  } catch {
    console.error('Runner stopped. Check the local policy, pairing, connection and shift events.');
    process.exitCode = 1;
  }
}
