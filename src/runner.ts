import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { monitorNamespace, runConnected, type Target } from './connected.js';
import { validateWindow, type Window } from './night-state.js';

export type Policy = { origin: string; workspace: string; target: Target; synthetic: boolean };
type Grant = ReturnType<typeof localWindow>;
type Session = { runner: string; credential: string; grant: Grant; idleOnly: boolean };
type Claim = { id: string; lease: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const token = /^[\w-]{43}$/;
const fixture = { repository: 'acme/widgets', repositoryId: 42, branch: 'main', workflowId: 123,
  project: 'acme_widgets', organization: 'acme' };
function requirePolicy(ok: unknown): asserts ok {
  if (!ok) throw new Error('Local runner policy denied');
}
function fields(value: unknown, keys: string): asserts value is Record<string, unknown> {
  // Wire keys are an exact set, not localized display strings. No sorting or coercion.
  requirePolicy(value && typeof value === 'object' && !Array.isArray(value));
  const actual = new Set(Object.keys(value));
  const expected = keys.split(' ');
  requirePolicy(actual.size === expected.length && expected.every(key => actual.has(key)));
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
  else requirePolicy(origin.startsWith('https://') && process.env.DAWNPROOF_ALLOW_PAIRING === '1');
}
// An idle pairing is not approval to run. A real process accepts at most one locally bounded shift.
function localWindow() {
  if (process.env.DAWNPROOF_ALLOW_MONITORING !== '1') return null;
  const value: unknown = JSON.parse(process.env.DAWNPROOF_WINDOW ?? 'null');
  // Existing three-field grants are bounded by the initial pilot ceiling, not the
  // server's maximum. A different incident budget must be explicit on this host.
  fields(value, value && typeof value === 'object' && Object.hasOwn(value, 'incidents')
    ? 'start end apiRequests incidents' : 'start end apiRequests');
  const { start, end, apiRequests, incidents = 10 } = value;
  requirePolicy(integer(start, 1, Number.MAX_SAFE_INTEGER) && integer(end, start + 1, start + 21_600_000) &&
    integer(apiRequests, 1, 360) && integer(incidents, 1, 50));
  return { start, end, apiRequests, incidents };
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
  if (!policy.synthetic) {
    const allowed = localWindow();
    requirePolicy(allowed && start >= allowed.start && end <= allowed.end &&
      apiRequests <= allowed.apiRequests && incidents <= allowed.incidents);
  }
  const config: Window = { id, mode: 'monitor', start: time(start, zone), end: time(end, zone), zone, intervalMs,
    concurrency: 1, maxRuntimeMs: end - start, limits: { incidents, apiRequests, repairs: 0, diagnoses: 0, modelRequests: 0 } };
  validateWindow(config);
  return { claim: { id, lease }, config };
}

class RetryableDelivery extends Error {}
class ReportRejected extends Error {}
// Only heartbeats and digest-bound finish receipts are safe to resend. Never repeat ACK or pairing.
async function deliver(policy: Policy, body: { action: 'heartbeat' | 'finish' } & Record<string, unknown>,
  session: Session, signal?: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try { return await post(policy, body, session, signal); }
    catch (error) {
      signal?.throwIfAborted();
      if (!(error instanceof RetryableDelivery || error instanceof TypeError ||
        (error instanceof DOMException && error.name === 'TimeoutError'))) throw error;
      if (attempt >= 2) throw new RetryableDelivery('Control connection lost');
      await pause(1000 * (attempt + 1), null, { signal });
    }
  }
}

// No cookie jar, redirects, provider credentials or server-selected endpoints.
async function post(policy: Policy, body: object, session?: Session, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const timeout = AbortSignal.timeout(10_000);
  const response = await fetch(`${policy.origin}/api/runner`, { method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(session && { Authorization: `Bearer ${session.credential}` }) },
    body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if ([502, 503, 504].includes(response.status)) throw new RetryableDelivery('Service unavailable');
    if (response.status === 422) throw new ReportRejected('Report rejected');
    throw new Error('Runner request refused');
  }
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
function checkSession(policy: Policy, session: Session) {
  // A new or changed grant needs a fresh process, not an upgrade of a paired heartbeat.
  if (!policy.synthetic) {
    requirePolicy(process.env.DAWNPROOF_ALLOW_PAIRING === '1' && isDeepStrictEqual(localWindow(), session.grant));
  }
}
async function heartbeat(policy: Policy, session: Session, active: (Claim & {stage: string}) | null,
  connectivity?: Readonly<{ github: boolean; sonar: boolean; finished?: boolean }>, signal?: AbortSignal) {
  checkSession(policy, session);
  const ready = !session.idleOnly && !connectivity?.finished &&
    (policy.synthetic || Boolean(session.grant && Date.now() < session.grant.end));
  const reply = await deliver(policy, { action: 'heartbeat', version: '0.1.0', synthetic: policy.synthetic, active,
    capabilities: { monitoring: ready, scheduling: ready, github: connectivity?.github ?? false,
      sonar: connectivity?.sonar ?? false, omega: true,
      tirion: false, containment: false, repair: false } }, session, signal);
  fields(reply, active ? 'stop' : 'command');
  if (!active && !ready) requirePolicy(reply.command === null);
  return reply;
}
async function work(policy: Policy, session: Session, command: unknown, signal: AbortSignal) {
  let authorized;
  try {
    checkSession(policy, session);
    requirePolicy(!session.idleOnly);
    authorized = authorizeCommand(command, policy, session.runner);
  } catch (error) {
    const { id, lease } = command as Partial<Claim>;
    if (typeof id === 'string' && /^s-[a-f0-9]{32}$/.test(id) && typeof lease === 'string' && token.test(lease)) {
      await post(policy, { action: 'fail', id, lease, reason: 'policy_denied' }, session);
    }
    throw error;
  }
  const { claim, config } = authorized;
  // Never retry an uncertain ACK. Only a committed ACK may start Omega.
  signal.throwIfAborted();
  const ack = await post(policy, { action: 'ack', ...claim }, session);
  fields(ack, 'ok');
  requirePolicy(ack.ok === true);
  const cancel = new AbortController();
  const done = new AbortController();
  let disconnected = false, stage = 'running';
  const pulse = (async () => {
    while (!done.signal.aborted) {
      await pause(10_000, null, {signal: done.signal}).catch(() => undefined);
      if (done.signal.aborted) return;
      try {
        const reply = await heartbeat(policy, session, { ...claim, stage }, undefined, signal);
        if (reply.stop === false) continue;
        if (reply.stop !== true) disconnected = true;
      } catch { disconnected = true; }
      cancel.abort();
      return;
    }
  })();
  let report;
  try {
    signal.throwIfAborted();
    checkSession(policy, session);
    report = await runConnected(policy.workspace, policy.target, config, { synthetic: policy.synthetic,
      signal: AbortSignal.any([signal, cancel.signal]), progress: value => {
        // Omega node and checkpoint names are private; the protocol only accepts fixed stage labels.
        stage = value === 'scheduled' || value === 'poll.completed' ? value : 'collecting';
      } });
    done.abort();
    await pulse;
    signal.throwIfAborted();
    if (disconnected) throw new Error('Lost control connection');
  } catch (error) {
    done.abort();
    await pulse;
    await post(policy, { action: 'fail', ...claim, reason: 'engine_interrupted' }, session).catch(() => undefined);
    throw error;
  }
  // Do not send a competing failure on an ambiguous receipt, including a malformed 2xx body.
  try {
    const receipt = await deliver(policy, { action: 'finish', ...claim, report }, session);
    fields(receipt, 'ok');
    requirePolicy(receipt.ok === true);
    return report;
  } catch (error) {
    if (error instanceof ReportRejected) {
      await post(policy, { action: 'fail', ...claim, reason: 'report_rejected' }, session).catch(() => undefined);
    }
    throw error;
  }
}

// Rotation invalidates the old bearer and is refused by the service while work is pending.
// A restart uses only a fresh one-use code, never a saved credential, claim or approval.
export async function serve(local: Policy, code: string, signal: AbortSignal, mode: boolean | { restartIdle: string } = false) {
  const policy = structuredClone(local);
  checkPolicy(policy);
  const grant = policy.synthetic ? null : localWindow();
  requirePolicy(!grant || Date.now() < grant.end);
  let expected: string | undefined;
  if (typeof mode !== 'boolean') {
    fields(mode, 'restartIdle');
    expected = mode.restartIdle;
    requirePolicy(typeof expected === 'string' && uuid.test(expected) && !grant);
  }
  requirePolicy(typeof code === 'string' && token.test(code));
  if (signal.aborted) return undefined;
  const paired = await post(policy, { action: 'pair', code, synthetic: policy.synthetic });
  fields(paired, 'workspace runner credential');
  const { workspace, runner, credential } = paired;
  requirePolicy(workspace === policy.workspace && typeof runner === 'string' && uuid.test(runner) &&
    (expected === undefined || runner === expected) && typeof credential === 'string' && token.test(credential));
  const session = { runner, credential, grant, idleOnly: expected !== undefined };
  while (!signal.aborted && (!grant || Date.now() < grant.end)) {
    let reply;
    try { reply = await heartbeat(policy, session, null, undefined, signal); }
    catch (error) {
      if (signal.aborted) break;
      throw error;
    }
    if (signal.aborted) break;
    const { command } = reply;
    if (command !== null) {
      const report = await work(policy, session, command, signal);
      if (!policy.synthetic) {
        const last = report.observations.at(-1);
        await heartbeat(policy, session, null, { finished: true,
          github: Boolean(last?.ci && last.ci.status !== 'unavailable'),
          sonar: Boolean(last?.sonar && last.sonar.status !== 'unavailable') }).catch(() => undefined);
        return report;
      }
      if (mode === true) return report;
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
    const [, , origin, workspace, selection, option, runner] = process.argv;
    requirePolicy(origin && workspace && selection && !process.stdin.isTTY);
    requirePolicy(process.argv.length === 5 ||
      (process.argv.length === 7 && option === '--restart-idle' && runner && uuid.test(runner)));
    const synthetic = selection === 'synthetic';
    const target: Target = synthetic ? fixture : JSON.parse(selection);
    let input = '';
    for await (const part of process.stdin) {
      input += part;
      requirePolicy(input.length <= 45);
    }
    requirePolicy(/^[\w-]{43}(?:\r?\n)?$/.test(input));
    await serve({ origin, workspace, target, synthetic }, input.trimEnd(), stop.signal,
      runner ? { restartIdle: runner } : false);
  } catch {
    console.error('Runner stopped. Check policy and shift events. Do not retry a code or resume a lease. ' +
      'After reconciling pending work, rotate the idle runner credential and use --restart-idle RUNNER_ID.');
    process.exitCode = 1;
  }
}
