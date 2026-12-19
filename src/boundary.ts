import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { hash } from './fixture.js';
import { join } from 'node:path';
import { validateWindow, type NightStore, type Window } from './night-state.js';
import { limits as firstLight, taskDigest, type RepairTask } from './repair/task.js';
import type { IsolatedRunner } from './repair/worker.js';
import { stateDirectory } from './state-path.js';
import { digest } from './verification.js';

// Each control is a positive assertion about the whole worker, not just a shell.
export const controls = [
  'candidateRead', 'candidateWrite', 'outsideReadDenied', 'outsideWriteDenied', 'unrelatedHomeDenied',
  'credentialsDenied', 'controlStateDenied', 'providerTransport', 'otherNetworkDenied', 'directEgressDenied',
  'unknownToolDenied', 'shellDenied', 'patchFollowupDenied', 'timeoutReaped', 'cancelReaped', 'detachedReaped',
  'sentinelSurvived', 'hostLossReaped', 'noDuplicateLaunch', 'privateTemp', 'noDegradation', 'privateStorage',
] as const;
export type BoundaryEvidence = {
  schema: 'dawnproof.boundary.v1'; environment: 'dedicated-linux' | 'isolated-linux';
  image: string; policy: string; workload: string; testedAt: number; expiresAt: number;
  controls: Record<typeof controls[number], { passed: boolean; receiptDigest: string }>;
};
export type Signed<T> = { body: T; signature: string };

export function repairPolicy(config: Window, task: RepairTask, boundary: BoundaryEvidence, deadlineMs: number) {
  return { schema: 'dawnproof.authorization.v1', shift: structuredClone(config), repository: task.repository,
    taskDigest: taskDigest(task), incident: task.incident, attempt: task.attemptId, branch: task.branch,
    base: task.sha, category: 'seeded_assertion', files: task.allowed, changedLines: task.maxLines,
    attempts: 1, modelRequests: firstLight.maxRequests, timeoutMs: firstLight.timeoutMs,
    provider: 'openai_codex', model: 'gpt-6.3-astra', publish: false, deadlineMs,
    boundaryDigest: hash(JSON.stringify(boundary)) } as const;
}
export type Approval = ReturnType<typeof repairPolicy>;
type Trust = { operator: KeyObject; attestor: KeyObject };
export type Proof = { approval: Signed<Approval>; boundary: Signed<BoundaryEvidence> };
function authentic<T>(key: KeyObject, packet: Signed<T>) {
  return key.type === 'public' && key.asymmetricKeyType === 'ed25519' && /^[A-Za-z0-9+/]{86}==$/.test(packet.signature) &&
    verify(null, Buffer.from(JSON.stringify(packet.body)), key, Buffer.from(packet.signature, 'base64'));
}

// This pure verifier is also usable for offline review. It cannot create a launch capability.
export function verifyProof(config: Window, task: RepairTask, proof: Proof, trust: Trust, now: number) {
  try {
    const { start, end } = validateWindow(config);
    const { approval, boundary } = proof;
    const { deadlineMs } = approval.body;
    const b = boundary.body;
    const limits = config.limits;
    if (config.mode !== 'live' || task.mode !== 'live' || !task.seeded || limits.repairs !== 1 ||
        limits.modelRequests !== firstLight.maxRequests || limits.diagnoses !== 0 || limits.incidents < 1 ||
        limits.apiRequests < 1 || config.maxRuntimeMs > 21_600_000 || !Number.isSafeInteger(now) ||
        now < start || !Number.isSafeInteger(deadlineMs) || now >= deadlineMs || deadlineMs > end ||
        deadlineMs > start + config.maxRuntimeMs || deadlineMs - now > firstLight.timeoutMs ||
        b.schema !== 'dawnproof.boundary.v1' || !['dedicated-linux', 'isolated-linux'].includes(b.environment) ||
        ![b.image, b.policy, b.workload].every(digest) || !Number.isSafeInteger(b.testedAt) ||
        !Number.isSafeInteger(b.expiresAt) || b.testedAt > now || b.expiresAt < deadlineMs ||
        b.expiresAt - b.testedAt > 3_600_000 || Object.keys(b.controls).length !== controls.length ||
        !controls.every(name => b.controls[name]?.passed === true && digest(b.controls[name].receiptDigest))) return false;
    return !trust.operator.equals(trust.attestor) && authentic(trust.attestor, boundary) &&
      authentic(trust.operator, approval) && isDeepStrictEqual(approval.body, repairPolicy(config, task, b, deadlineMs));
  } catch { return false; }
}

// No repository key, environment variable, CLI boolean or saved task is trusted.
// Only the trusted host bootstrap can supply the actual bound sandbox instance.
// The two independent public trust anchors are NOT provisioned by Dawnproof.
function trustKey(name: 'operator' | 'attestor') {
  const file = `/etc/dawnproof/${name}.pub`;
  for (const path of ['/etc', '/etc/dawnproof', file]) {
    const stat = lstatSync(path);
    if (stat.uid !== 0 || (stat.mode & 0o022) || (path === file ? !stat.isFile() || stat.size > 1024 : !stat.isDirectory())) {
      throw new Error('Unsafe trust anchor');
    }
  }
  return createPublicKey(readFileSync(file));
}
export function verifyOperator<T>(packet: Signed<T>) {
  try { return authentic(trustKey('operator'), packet); }
  catch { return false; }
}
export type LiveGrant = Readonly<{ authorizationRef: string; deadlineMs: number }>;
type Admission = LiveGrant & { runner: IsolatedRunner; taskDigest: string; shift: string; notBefore: number;
  root: string; work: string; reserved: boolean };
const pending = new WeakMap<LiveGrant, Admission>();

export type MeasuredRunner = IsolatedRunner & Pick<BoundaryEvidence, 'workload' | 'image' | 'policy' | 'environment'>;
function issueGrant(config: Window, task: RepairTask, proof: Proof, runner: MeasuredRunner) {
  if (process.platform !== 'linux' || !process.env.DAWNPROOF_STATE_ROOT ||
      !(['workload', 'image', 'policy', 'environment'] as const).every(key => runner[key] === proof.boundary.body[key]) ||
      !verifyProof(config, task, proof, { operator: trustKey('operator'), attestor: trustKey('attestor') }, Date.now())) {
    throw new Error('Unapproved execution boundary');
  }
  const work = join(stateDirectory('repair'), task.attemptId, 'candidate');
  stateDirectory('night');
  const grant = Object.freeze({ authorizationRef: hash(proof.approval.signature), deadlineMs: proof.approval.body.deadlineMs });
  pending.set(grant, { ...grant, work, reserved: false, runner: Object.freeze({ sandbox: runner.sandbox, executable: runner.executable }),
    taskDigest: taskDigest(task), shift: hash(JSON.stringify(config)), notBefore: Date.now(), root: process.env.DAWNPROOF_STATE_ROOT });
  return grant;
}
// Ineligible or cancelled before handoff: the host still owns teardown.
async function releaseUnused(grant: LiveGrant) {
  const record = pending.get(grant);
  pending.delete(grant);
  if (record) await record.runner.sandbox.dispose();
}
export function admitted(grant: LiveGrant | undefined, config: Window, task: RepairTask) {
  const record = grant && pending.get(grant);
  return !!record && record.shift === hash(JSON.stringify(config)) && record.taskDigest === taskDigest(task) &&
    validAdmission(record);
}
function validAdmission(record: Admission) {
  const now = Date.now();
  return now >= record.notBefore && now < record.deadlineMs && record.root === process.env.DAWNPROOF_STATE_ROOT;
}
// Re-read the synchronously committed owner row, not the caller's mutable poll.
export function bindReservation(grant: LiveGrant, store: NightStore, id: string, epoch: string, task: RepairTask) {
  const record = pending.get(grant);
  if (!record || record.reserved || store.namespace !== 'night') throw new Error('Missing live admission');
  const run = store.read(id);
  const reservation = run?.polls.at(-1)?.reservation;
  if (!run || !admitted(grant, run.config, task) || run.finished !== null || run.used.repairs !== 1 ||
      run.used.modelRequests !== task.maxRequests || run.polls.at(-1)?.epoch !== epoch ||
      reservation?.attempt !== task.attemptId || reservation.authorizationRef !== record.authorizationRef ||
      reservation.deadlineMs !== record.deadlineMs) throw new Error('Unbound live reservation');
  record.reserved = true;
}
export function consumeGrant(grant: LiveGrant | undefined, task: RepairTask): Admission | null {
  if (!grant) return null;
  const record = pending.get(grant);
  if (!record?.reserved || task.mode !== 'live' || taskDigest(task) !== record.taskDigest || !validAdmission(record)) return null;
  pending.delete(grant);
  return record;
}

// Never return a capability to the bootstrap. Identical signed shifts re-enter
// the same exclusive scheduler row; no caller-selected freshness or work path.
export async function runAutonomous(config: Window, proof: Proof, runner: MeasuredRunner, signal: AbortSignal) {
  let grant;
  try {
    const shift = structuredClone(config);
    const packet = structuredClone(proof);
    const { replayEvidence } = await import('./repair/cli.js');
    const { buildTask } = await import('./repair/task.js');
    const { mainSources } = await import('./night-sources.js');
    const { runAndReport } = await import('./night.js');
    const { exportNight } = await import('./continuous.js');
    grant = issueGrant(shift, buildTask(replayEvidence(), 'live'), packet, runner);
    const data = await runAndReport(shift, { drive: 'window', sources: mainSources, grant, signal });
    exportNight(data, 'night');
    return data;
  } finally {
    if (grant) await releaseUnused(grant);
    else await runner.sandbox.dispose();
  }
}
