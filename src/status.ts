import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { join } from 'node:path';
import type { Heartbeat } from './heartbeat.js';
import type { Counters, Night } from './night-state.js';

const allowed = new Set(['live_repair_disabled', 'rate_limit', 'quality_gate', 'budget_exhausted', 'ci_failed', 'collection_incomplete']);
const maxBytes = 4096;
const maxAgeMs = 120_000; // two scheduled heartbeat intervals; never extrapolate liveness

type Snapshot = {
  schema: 'dawnproof.status.v1'; run: string; at: number; state: Heartbeat['state'];
  lastCompleted: number | null; next: number | null; collectedAt: number | null;
  remaining: Counters; blockers: string[];
};

function target(directory: string) {
  const dir = fs.lstatSync(directory);
  if (!dir.isDirectory() || dir.uid !== process.getuid?.() || (dir.mode & 0o7777) !== 0o700 ||
      fs.realpathSync.native(directory) !== directory) throw new Error('Unsafe status directory');
  return join(directory, 'status.json');
}

function privateFile(file: fs.Stats) {
  return file.isFile() && file.uid === process.getuid?.() && file.nlink === 1 && (file.mode & 0o7777) === 0o600;
}

function timestamp(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 8_640_000_000_000_000;
}

// Reconstruct, never spread data from the ledger or an untrusted file. Comparing
// this exact encoding on read also rejects extra fields and duplicate JSON keys.
function encode(value: Snapshot) {
  const { schema, run, at, state, lastCompleted, next, collectedAt, blockers } = value;
  const { incidents, diagnoses, repairs, modelRequests, apiRequests } = value.remaining;
  const remaining = { incidents, diagnoses, repairs, modelRequests, apiRequests };
  if (schema !== 'dawnproof.status.v1' || typeof run !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(run) ||
      /^(?:sk-|secret-|token-)/.test(run) || !['waiting', 'polling', 'terminal'].includes(state) || !timestamp(at) ||
      (lastCompleted !== null && (!timestamp(lastCompleted) || lastCompleted > at)) ||
      (collectedAt !== null && (!timestamp(collectedAt) || lastCompleted === null || collectedAt > lastCompleted)) ||
      (next !== null && (state === 'terminal' || !timestamp(next))) ||
      !Array.isArray(blockers) || blockers.length > allowed.size || new Set(blockers).size !== blockers.length ||
      !blockers.every(b => allowed.has(b)) || incidents > 200 ||
      !Object.values(remaining).every(n => Number.isSafeInteger(n) && n >= 0 && n <= 10_000)) {
    throw new Error('Invalid status');
  }
  return JSON.stringify({ schema, run, at, state, lastCompleted, next, collectedAt, remaining, blockers }) + '\n';
}

function projection(run: Night, at: number) {
  const beat = run.beats?.at(-1);
  if (!beat || beat.run !== run.config.id || beat.at !== at || (beat.state === 'terminal') !== (run.finished !== null)) {
    throw new Error('Expected current heartbeat');
  }
  const { limits } = run.config, { used } = run;
  const last = run.polls.findLast(p => p.completed !== null);
  // Use the older of two successful collection times, not the heartbeat time.
  const receipts = last?.ci && last.sonar ? [last.ci, last.sonar] : [];
  const collectedAt = receipts.length && receipts.every(r => ['passed', 'failed', 'pending'].includes(r.status))
    ? Math.min(...receipts.map(r => Date.parse(r.collectedAt))) : null;
  return encode({ schema: 'dawnproof.status.v1', run: beat.run, state: beat.state, at,
    lastCompleted: last?.completed ?? null, next: beat.next, collectedAt,
    remaining: { incidents: limits.incidents - used.incidents, diagnoses: limits.diagnoses - used.diagnoses,
      repairs: limits.repairs - used.repairs, modelRequests: limits.modelRequests - used.modelRequests,
      apiRequests: limits.apiRequests - used.apiRequests },
    blockers: [...allowed].filter(b => beat.blockers.includes(b)) });
}

// Only the single scheduler owner calls this, AFTER commit. The caller isolates
// failures; an old or missing projection is never a reason to replay work.
export function publishStatus(directory: string, run: Night, at: number): void {
  const file = target(directory);
  const prior = fs.lstatSync(file, { throwIfNoEntry: false });
  if (prior && !privateFile(prior)) throw new Error('Unsafe status file');
  const body = projection(run, at);
  const temp = join(directory, `.status-${randomUUID()}`);
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    try {
      if (!privateFile(fs.fstatSync(fd))) throw new Error('Unsafe status file');
      fs.writeFileSync(fd, body);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(temp, file);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

// Advisory, owner-local and read-only. The caller supplies the expected ID and
// existing private directory; do not initialize a namespace or open SQLite here.
export function readStatus(directory: string, expectedRun: string, now = Date.now()) {
  try {
    const file = target(directory);
    if (!privateFile(fs.lstatSync(file))) return undefined;
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      const stat = fs.fstatSync(fd);
      if (!privateFile(stat) || stat.size > maxBytes) return undefined;
      const buffer = Buffer.alloc(maxBytes + 1);
      const size = fs.readSync(fd, buffer);
      if (size !== stat.size) return undefined;
      const body = buffer.toString('utf8', 0, size);
      const value: Snapshot = JSON.parse(body);
      if (encode(value) !== body || value.run !== expectedRun || !timestamp(now) ||
          now < value.at || now - value.at > maxAgeMs) return undefined;
      return { ...value, ageMs: now - value.at, collectionAgeMs: value.collectedAt === null ? null : now - value.collectedAt };
    } finally { fs.closeSync(fd); }
  } catch { return undefined; }
}
