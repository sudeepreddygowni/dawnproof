import type { Heartbeat } from './heartbeat.js';
import type { AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hash } from './fixture.js';
import { connectedNamespace, stateDirectory } from './state-path.js';
import type { Target } from './connected.js';
import type { Hosted, Incident, Quality, verify } from './verification.js';

export type Mode = 'dry-run' | 'monitor' | 'fixture' | 'live';
export type Counters = { incidents: number; diagnoses: number; repairs: number; modelRequests: number; apiRequests: number };
export type Window = {
  id: string; mode: Mode; zone: string; start: string; end: string; intervalMs: number;
  maxRuntimeMs: number; concurrency: 1; limits: Counters;
};
export const sixHours: Window = {
  id: 'night-preview', mode: 'dry-run', zone: 'Asia/Kolkata', start: '2026-12-20T23:00:00+05:30',
  end: '2026-12-21T05:00:00+05:30', intervalMs: 900_000, maxRuntimeMs: 21_600_000, concurrency: 1,
  limits: { incidents: 20, diagnoses: 0, repairs: 0, modelRequests: 0, apiRequests: 360 },
};

// An offset fixes the actual instant (including repeated DST hours); require
// its wall clock to agree with the named zone rather than using host defaults.
function instant(text: string, zone: string) {
  if (typeof text !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?(?:Z|[+-]\d\d:\d\d)$/.test(text)) throw new Error('Explicit offset required');
  const time = Date.parse(text);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(time);
  const wall = Object.fromEntries(parts.map(p => [p.type, p.value]));
  if (`${wall.year}-${wall.month}-${wall.day}T${wall.hour}:${wall.minute}:${wall.second}` !== text.slice(0, 19)) {
    throw new Error('Window offset disagrees with timezone');
  }
  return time;
}

const zero: Counters = { incidents: 0, diagnoses: 0, repairs: 0, modelRequests: 0, apiRequests: 0 };
// Compare actual keys, not comma-joined strings: a single key can contain a comma.
function sameKeys(input: object, template: object) {
  const keys = Object.keys(input);
  return keys.length === Object.keys(template).length && keys.every(key => Object.hasOwn(template, key));
}
export function validateWindow(w: Window) {
  if (typeof w.id !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(w.id) || /^(?:sk-|secret-|token-)/.test(w.id) || !['dry-run', 'monitor', 'fixture', 'live'].includes(w.mode) ||
      typeof w.zone !== 'string' || w.concurrency !== 1 || !Number.isSafeInteger(w.intervalMs) || w.intervalMs < 60_000 ||
      !Number.isSafeInteger(w.maxRuntimeMs) || w.maxRuntimeMs < 1 || w.maxRuntimeMs > 86_400_000 ||
      !sameKeys(w, sixHours) || !sameKeys(w.limits, zero) ||
      Object.values(w.limits).some(n => !Number.isSafeInteger(n) || n < 0 || n > 10_000) || w.limits.incidents > 200) {
    throw new Error('Invalid run policy');
  }
  const start = instant(w.start, w.zone), end = instant(w.end, w.zone);
  if (end <= start || end - start > 86_400_000) throw new Error('Invalid operating window');
  return { start, end };
}

export type RepairRecord = {
  incident: string; outcome: string; supervisorId: string | null; durationMs: number | null;
  patch: string | null; checkpoints: number; resumed: number; workerStarted: boolean;
  simulated?: boolean; reproduced?: boolean; regression?: boolean | null; cases?: number | null;
  feedback?: ReturnType<typeof import('./repair/plan.js').repairFeedback>;
  checkMs?: number | null; planDigest?: string | null;
  worker?: { classification: string; session: string | null; provider: string | null; model: string | null;
    exit: number | null; started: string | null; ended: string | null; modelSteps: number | null;
    requests: number | null; inputTokens: number | null; outputTokens: number | null;
    estimatedUsdMicros: number | null; subscriptionCoveredUsdMicros: number | null };
};
export type Poll = {
  epoch: string; started: number; slot?: number; completed: number | null; head?: string | null;
  ci?: Hosted; sonar?: Quality; decision?: boolean; repair?: RepairRecord;
  patrol?: 'injected' | 'public' | 'mixed'; assessment?: import('./patrol.js').Assessment;
  seedCheck?: Hosted; reservation?: { authorizationRef: string; deadlineMs: number; attempt: string };
  verification?: ReturnType<typeof verify>; checkpoint?: AgentWorkflowCheckpoint;
};
export type Night = {
  config: Window; started: number; finished: number | null; stop: 'window' | 'runtime' | 'shutdown' | 'once' | 'budget' | null;
  nextAt: number; cooldown: number; used: Counters; duplicates: number;
  beats?: Heartbeat[]; carried?: Incident[];
  inputs?: 'public' | 'injected' | 'mixed' | 'offline';
  reportAt?: number; // terminal snapshot generation, not subsequent render time
  monitor?: { target: Target; synthetic: boolean };
  incidents: Incident[]; polls: Poll[]; fixtureNamespace: string;
  events: { at: number; kind: string; ref: string | null }[];
};

function initializeNight(db: DatabaseSync) {
  db.exec(`PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE; PRAGMA locking_mode=EXCLUSIVE;
    BEGIN EXCLUSIVE;
    CREATE TABLE IF NOT EXISTS nights(id TEXT PRIMARY KEY, body TEXT, digest TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS discoveries(key TEXT PRIMARY KEY, owner TEXT) STRICT;
    COMMIT;`);
}

export async function initializePatrol(dir: string) {
  const { SqliteOmegaDurableTaskJournalStore } = await import('@future-agi/omega-core');
  const { closeSync, openSync } = await import('node:fs');
  const path = join(dir, 'night.sqlite'), tools = join(dir, 'tools.sqlite');
  for (const file of [path, tools]) closeSync(openSync(file, 'wx', 0o600));
  using db = new DatabaseSync(path);
  initializeNight(db);
  const journal = await SqliteOmegaDurableTaskJournalStore.open(tools);
  await journal.close();
}

export class NightStore {
  private readonly db: DatabaseSync;
  constructor(readonly namespace: string) {
    if (namespace !== 'night' && namespace !== 'patrol' && !namespace.startsWith('test-') && !connectedNamespace(namespace)) throw new Error('Invalid scheduler namespace');
    this.db = new DatabaseSync(join(stateDirectory(namespace), 'night.sqlite'));
    try {
      initializeNight(this.db);
    } catch (error) { this.db.close(); throw error; }
  }
  [Symbol.dispose]() { this.db.close(); }
  private snapshot(id: string): Night | undefined {
    const row = this.db.prepare('SELECT body,digest FROM nights WHERE id=?').get(id);
    if (!row) return undefined;
    if (typeof row.body !== 'string' || hash(row.body) !== row.digest) throw new Error('Corrupt run');
    const run: Night = JSON.parse(row.body);
    validateWindow(run.config);
    if (run.config.id !== id) throw new Error('Invalid run identity');
    return run;
  }
  read(id: string): Night | undefined {
    const run = this.snapshot(id);
    if (run && !run.carried && run.duplicates) {
      // v1 snapshots have duplicate events but not the prior review cards.
      // Reconstruct from the original discovery only, never from future polls.
      const keys = new Set(run.events.filter(e => e.kind === 'incident.duplicate').map(e => e.ref));
      const rows = this.db.prepare('SELECT key,owner FROM discoveries WHERE owner <> ?').all(id);
      run.carried = [];
      for (const { key, owner } of rows) {
        if (typeof key !== 'string' || !keys.has(key)) continue;
        const item = this.snapshot(String(owner))?.incidents.find(i => i.key === key);
        if (item) run.carried.push(item);
      }
    }
    return run;
  }
  // A stopped process may resume after another ID has collected evidence. Saves
  // replace the row (new rowid); never let an older roster become the latest
  // one again or erase intervening resolution receipts. Terminal reads stay frozen.
  private catchUp(run: Night, now: number) {
    const newer = this.db.prepare(`SELECT id FROM nights WHERE rowid > (SELECT rowid FROM nights WHERE id=?)
      AND json_extract(body,'$.config.mode') IN ('monitor','live') ORDER BY rowid`).all(run.config.id);
    if (!newer.length) return;
    const known = new Map([...(run.carried ?? []), ...run.incidents].map(i => [i.key, i]));
    for (const { id } of newer) {
      const other = this.read(String(id))!;
      if (other.cooldown > now) run.cooldown = Math.max(run.cooldown, other.cooldown);
      for (const item of [...(other.carried ?? []), ...other.incidents]) {
        const existing = known.get(item.key);
        if (existing) {
          if (item.resolution) existing.resolution = item.resolution;
        } else if (!item.resolution) {
          (run.carried ??= []).push(item);
          known.set(item.key, item);
        }
      }
    }
    this.save(run, now, 'run.reconciled');
  }
  start(config: Window, now: number, monitor?: Night['monitor'], inputs?: Night['inputs']): Night {
    const { start } = validateWindow(config);
    if (connectedNamespace(this.namespace) !== !!monitor || (monitor && config.mode !== 'monitor')) {
      throw new Error('Invalid monitor scope');
    }
    if (this.namespace === 'patrol' && (config.mode !== 'monitor' || inputs !== 'public' || config.limits.repairs ||
        config.limits.diagnoses || config.limits.modelRequests || !config.id.startsWith('final-dawn-'))) {
      throw new Error('Read-only patrol required');
    }
    const prior = this.read(config.id);
    if (prior) {
      if (JSON.stringify(prior.config) !== JSON.stringify(config) || JSON.stringify(prior.monitor) !== JSON.stringify(monitor)) {
        throw new Error('Run policy changed');
      }
      if (prior.finished === null && (config.mode === 'monitor' || config.mode === 'live')) this.catchUp(prior, now);
      if (prior.finished === null && inputs && prior.inputs !== 'mixed' && prior.inputs !== inputs) {
        // A resumed older shift or a changed source must never upgrade to live evidence.
        prior.inputs = 'mixed';
        this.save(prior, now, 'inputs.mixed');
      }
      return prior;
    }
    const run: Night = { config: structuredClone(config), ...(monitor && { monitor: structuredClone(monitor) }),
      ...(inputs && { inputs }),
      started: now, finished: null, stop: null, nextAt: start,
      cooldown: 0, used: { ...zero }, duplicates: 0, incidents: [], polls: [], events: [],
      fixtureNamespace: this.namespace === 'night' ? `test-${randomUUID()}` : this.namespace };
    if (config.mode === 'monitor' || config.mode === 'live') {
      const previous = this.db.prepare(`SELECT id FROM nights WHERE json_extract(body,'$.config.mode') IN ('monitor','live')
        ORDER BY rowid DESC LIMIT 1`).get();
      const priorRun = previous && this.read(String(previous.id));
      run.carried = priorRun ? [...(priorRun.carried ?? []), ...priorRun.incidents].filter(i => !i.resolution) : [];
      if (priorRun && priorRun.cooldown > now) run.cooldown = priorRun.cooldown;
    }
    this.save(run, now, 'run.started');
    return run;
  }
  save(run: Night, at: number, kind: string, ref: string | null = null) {
    run.events.push({ at, kind, ref });
    const body = JSON.stringify(run);
    this.db.prepare('INSERT OR REPLACE INTO nights VALUES(?,?,?)').run(run.config.id, body, hash(body));
  }
  discover(run: Night, poll: Poll, entries: Incident[], now: number) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const unresolved = [...(run.carried ?? []), ...run.incidents];
      const ci = poll.ci;
      const target = run.monitor?.target;
      if (ci?.status === 'passed' && ci.sha === poll.head && ci.headSha === poll.head && ci.runId && ci.attempt &&
          (target ? ci.workflowId === target.workflowId && ci.branch === target.branch && ci.reason === 'workflow_passed'
            : ci.seeded === false && ci.workflowId === 457728724 && ci.workflowPath === '.github/workflows/ci.yml')) {
        for (const item of unresolved) {
          const prefix = `workflow:${ci.workflowId}:run:${ci.runId}:attempt:`;
          if (item.source === 'github' && !item.resolution && item.revision === ci.sha && item.reference.startsWith(prefix) &&
              Number(item.reference.slice(prefix.length)) < ci.attempt) {
            item.resolution = { reference: prefix + ci.attempt, at: ci.collectedAt };
          }
        }
      }
      for (const item of entries) {
        const key = run.config.mode === 'fixture' ? `${run.config.id}:${item.key}` : item.key;
        // A Sonar issue can span many analyses and SHAs. Retain its original
        // revision while linking subsequent sightings to one review decision.
        const identity = item.source === 'sonar' ? item.reference.split(':issue:')[1] : undefined;
        const known = unresolved.find(i => i.key === key || (identity && i.source === 'sonar' &&
          i.reference.endsWith(`:issue:${identity}`)));
        if (known || this.db.prepare('SELECT 1 FROM discoveries WHERE key=?').get(key)) {
          run.duplicates++;
          if (!known) (run.carried ??= []).push(item);
          run.events.push({ at: now, kind: 'incident.duplicate', ref: known?.key ?? item.key });
          continue;
        }
        if (run.used.incidents >= run.config.limits.incidents) {
          run.events.push({ at: now, kind: 'budget.incidents', ref: poll.epoch });
          break;
        }
        this.db.prepare('INSERT INTO discoveries VALUES(?,?)').run(key, run.config.id);
        run.used.incidents++;
        run.incidents.push(item);
      }
      poll.decision = true;
      this.save(run, now, 'discovery.committed', poll.epoch);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
}
