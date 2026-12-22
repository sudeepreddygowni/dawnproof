import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { planOmegaDurableTaskSchedule, type AgentWorkflowCheckpoint, type AgentWorkflowStreamEvent } from '@future-agi/omega-core';
import type { Diagnosis } from './diagnosis.js';
import type { Failure, Run } from './evidence.js';
import { hash } from './fixture.js';
import { GitHubError } from './github-http.js';
import { clusters, watchSummary, type Precedent } from './investigation.js';
import { stateDirectory } from './state-path.js';
import { incidentKey } from './store.js';

export type Discovery = {
  latest: Run[]; failures: Failure[]; skipped: { run: Run; state: 'superseded' | 'blocked' }[];
  scanned: number; truncated: boolean;
};
const version = 'watch-v2:omega-1.4.0';

export class WatchStore {
  private readonly db: DatabaseSync;
  constructor(readonly now = Date.now, namespace = 'watchtower') {
    this.db = new DatabaseSync(join(stateDirectory(namespace), 'watchtower.sqlite'));
    try {
      // Single-host writer. SQLite releases the exclusive lock even on SIGKILL.
      this.db.exec(`PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;
        PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE;
        CREATE TABLE IF NOT EXISTS limits(service TEXT PRIMARY KEY, retry_at INTEGER) STRICT;
        CREATE TABLE IF NOT EXISTS polls(epoch TEXT PRIMARY KEY, started INTEGER, state TEXT, retry_at INTEGER) STRICT;
        CREATE TABLE IF NOT EXISTS failures(id TEXT PRIMARY KEY, body TEXT, digest TEXT,
          state TEXT, diagnosis TEXT, created INTEGER) STRICT;
        CREATE TABLE IF NOT EXISTS snapshots(id TEXT PRIMARY KEY, version TEXT, body TEXT, digest TEXT) STRICT;
        CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, at INTEGER, id TEXT,
          kind TEXT, node TEXT, run TEXT, checkpoint TEXT) STRICT;
        COMMIT;`);
    } catch (error) { this.db.close(); throw error; }
  }
  [Symbol.dispose]() { this.db.close(); }

  private atomic(action: () => void) {
    this.db.exec('BEGIN IMMEDIATE');
    try { action(); this.db.exec('COMMIT'); }
    catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }

  record(id: string, kind: string, node?: string, run?: string, checkpoint?: string) {
    this.db.prepare('INSERT INTO events(at,id,kind,node,run,checkpoint) VALUES(?,?,?,?,?,?)')
      .run(this.now(), id, kind, node ?? null, run ?? null, checkpoint ?? null);
  }

  hooks(id: string) {
    return {
      onEvent: (e: AgentWorkflowStreamEvent) => this.record(id, e.kind, e.nodeId, e.workflowRunId),
      onCheckpoint: (cp: AgentWorkflowCheckpoint, context: { workflowRunId: string }) => {
        if (cp.phase === 'failed') return; // Keep the last good boundary, never persist exception text.
        const raw = JSON.stringify(cp);
        if (raw.length > 1_000_000) throw new Error('Snapshot budget exceeded');
        this.atomic(() => {
          this.db.prepare('INSERT OR REPLACE INTO snapshots VALUES(?,?,?,?)').run(id, version, raw, hash(raw));
          this.record(id, 'committed', cp.nextNodeIds[0], context.workflowRunId, cp.id);
          if (cp.completedNodeIds.includes('diagnose')) {
            this.db.prepare("UPDATE failures SET state='finishing' WHERE id=? AND state='calling'").run(id);
          }
        });
      },
    };
  }

  restore(id: string, fingerprint: string, path: string[]): AgentWorkflowCheckpoint | undefined {
    const row = this.db.prepare('SELECT * FROM snapshots WHERE id=?').get(id);
    const last = this.db.prepare("SELECT checkpoint FROM events WHERE id=? AND kind='committed' ORDER BY seq DESC LIMIT 1").get(id);
    if (!row && !last) return undefined;
    if (row?.version !== version || typeof row.body !== 'string' || hash(row.body) !== row.digest) {
      throw new Error('Corrupt or incompatible checkpoint');
    }
    const cp: AgentWorkflowCheckpoint = JSON.parse(row.body);
    const end = cp.superstep + 1;
    const steps = cp.state.steps;
    if (!Number.isInteger(end) || end < 1 || end > path.length || cp.state.input !== id ||
        !Array.isArray(steps) || steps.length !== end || !steps.every((step, index) =>
          step && typeof step === 'object' && !Array.isArray(step) && step.status === 'succeeded' && step.nodeId === path[index]) ||
        cp.id !== last?.checkpoint || cp.graphFingerprint !== fingerprint ||
        !isDeepStrictEqual(cp.completedNodeIds, path.slice(0, end)) ||
        !isDeepStrictEqual(cp.nextNodeIds, path.slice(end, end + 1)) ||
        !(cp.phase === 'after_superstep' || (cp.phase === 'finished' && end === path.length))) {
      throw new Error('Invalid recovery frontier');
    }
    this.record(id, 'restored', cp.nextNodeIds[0], undefined, cp.id);
    return cp;
  }

  private busy = false;
  async exclusive<T>(task: () => Promise<T>) {
    if (this.busy) throw new Error('Operation already in progress');
    this.busy = true;
    try { return await task(); } finally { this.busy = false; }
  }

  coolingDown() {
    const limit = this.db.prepare("SELECT retry_at FROM limits WHERE service='github'").get();
    return Number(limit?.retry_at) > this.now();
  }

  rememberLimit(error: unknown) {
    if (error instanceof GitHubError && error.retryAt) {
      this.db.prepare("INSERT OR REPLACE INTO limits VALUES('github',?)").run(error.retryAt);
    }
  }

  // Planning for a report must not reserve an epoch or consume a poll.
  private planSchedule() {
    const previous = this.db.prepare('SELECT * FROM polls ORDER BY started DESC LIMIT 1').get();
    const now = this.now();
    const lastRunAt = previous ? new Date(Number(previous.started)).toISOString() : undefined;
    const plan = planOmegaDurableTaskSchedule({ taskId: 'watchtower', cadence: 'interval',
      intervalMs: 300_000, now: new Date(now).toISOString(), ...(lastRunAt ? { lastRunAt } : {}) });
    if (this.coolingDown()) return { due: false, epoch: plan.nextEpochId, reason: 'cooldown' };
    if (previous?.state === 'running') return { due: true, epoch: String(previous.epoch), reason: 'recover' };
    if (Number(previous?.retry_at) > now) return { due: false, epoch: plan.nextEpochId, reason: 'cooldown' };
    return { due: plan.due, epoch: plan.nextEpochId, reason: plan.dueReason, started: now };
  }

  previewSchedule() {
    const { due, epoch, reason } = this.planSchedule();
    return { due, epoch, reason };
  }

  schedule() {
    const plan = this.planSchedule();
    if (plan.due && plan.started !== undefined) {
      this.db.prepare("INSERT INTO polls VALUES(?,?,'running',NULL)").run(plan.epoch, plan.started);
      this.record(plan.epoch, 'schedule.due');
    }
    return { due: plan.due, epoch: plan.epoch, reason: plan.reason };
  }

  failPoll(epoch: string, error: unknown) {
    this.rememberLimit(error);
    const failure = error instanceof GitHubError ? error : new GitHubError('unavailable');
    this.db.prepare('UPDATE polls SET state=?,retry_at=? WHERE epoch=?').run(failure.kind, failure.retryAt ?? null, epoch);
  }

  known(id: string) { return !!this.db.prepare('SELECT 1 FROM failures WHERE id=?').get(id); }

  // Read through the existing namespace ledger, never an installation-wide
  // cache. Do not inherit another incident's verdict, prose, or permissions.
  history(current: Failure): Precedent[] {
    const signatures = new Set(clusters(current).map(group => group.signature));
    if (!signatures.size) return [];
    const now = this.now();
    const rows = this.db.prepare(`SELECT id,body,digest FROM failures
      WHERE created BETWEEN ? AND ? AND json_extract(body,'$.repoId')=?
        AND json_extract(body,'$.workflow')=? AND json_extract(body,'$.branch')=?
        AND (json_extract(body,'$.number') < ? OR (json_extract(body,'$.number')=?
          AND json_extract(body,'$.runId')=? AND json_extract(body,'$.attempt') < ?))
      ORDER BY created DESC, rowid DESC LIMIT 24`)
      .all(now - 30 * 86_400_000, now, current.repoId, current.workflow, current.branch,
        current.number, current.number, current.runId, current.attempt);
    const matches: Precedent[] = [];
    for (const row of rows) {
      if (typeof row.body !== 'string' || hash(row.body) !== row.digest) throw new Error('Corrupt incident history');
      const prior: Failure = JSON.parse(row.body);
      const incident = incidentKey(prior);
      if (incident !== row.id) throw new Error('History identity mismatch');
      if (!prior.failed || prior.truncated || prior.jobs.some(job => !job.log || job.log.truncated)) continue;
      const shared = clusters(prior).map(group => group.signature).filter(signature => signatures.has(signature));
      if (shared.length) matches.push({ incident, relation: prior.sha === current.sha ? 'same_revision' : 'similar_symptom',
        signatures: shared });
      if (matches.length === 3) break;
    }
    return matches;
  }

  next() {
    // A previous process may have paid for an answer but died before saving it.
    // Never silently make a second call in that window.
    this.atomic(() => {
      for (const row of this.db.prepare("SELECT id FROM failures WHERE state='calling'").all()) {
        this.record(String(row.id), 'provider.quarantined');
      }
      this.db.exec("UPDATE failures SET state='blocked' WHERE state='calling'");
    });
    const row = this.db.prepare(`SELECT * FROM failures WHERE state IN ('pending','finishing')
      ORDER BY state,created,id LIMIT 1`).get();
    if (!row) return undefined;
    if (typeof row.body !== 'string' || hash(row.body) !== row.digest) throw new Error('Corrupt evidence');
    const failure: Failure = JSON.parse(row.body);
    if (incidentKey(failure) !== row.id) throw new Error('Identity mismatch');
    return { failure, finishing: row.state === 'finishing' };
  }

  begin(id: string) {
    this.atomic(() => {
      if (!this.db.prepare("UPDATE failures SET state='calling' WHERE id=? AND state='pending'").run(id).changes) {
        throw new Error('Diagnosis already claimed');
      }
      this.record(id, 'provider.started');
    });
  }

  block(id: string) {
    this.db.prepare("UPDATE failures SET state='blocked' WHERE id=? AND state='calling'").run(id);
  }

  finish(id: string, result?: Diagnosis) {
    this.atomic(() => {
      if (result && result.incident !== id) throw new Error('Diagnosis identity mismatch');
      const state = result?.status ?? 'superseded';
      const updated = this.db.prepare(`UPDATE failures SET state=?,diagnosis=? WHERE id=?
        AND state IN ('pending','finishing')`).run(state, result ? JSON.stringify(result) : null, id);
      if (!updated.changes) throw new Error('Lost diagnosis claim');
      this.record(id, state);
    });
  }

  inspect() {
    return {
      limits: this.db.prepare('SELECT * FROM limits').all(),
      polls: this.db.prepare('SELECT * FROM polls ORDER BY started DESC LIMIT 10').all(),
      incidents: this.db.prepare('SELECT id,state,body,diagnosis FROM failures ORDER BY created DESC LIMIT 20').all()
        .map(row => {
          const failure: Failure = JSON.parse(String(row.body));
          return { id: row.id, state: row.state, failure, watch: watchSummary(failure),
            diagnosis: JSON.parse(String(row.diagnosis)) };
        }),
      events: this.db.prepare('SELECT * FROM events ORDER BY seq DESC LIMIT 40').all(),
    };
  }

  publishLocally(epoch: string, result: Discovery) {
    this.atomic(() => {
      for (const current of result.latest) {
        this.db.prepare(`UPDATE failures SET state='superseded' WHERE state IN ('pending','finishing','diagnosed','needs_human')
          AND json_extract(body,'$.repoId')=? AND json_extract(body,'$.workflow')=? AND json_extract(body,'$.branch')=?
          AND (json_extract(body,'$.number') < ? OR (json_extract(body,'$.number')=? AND
            (json_extract(body,'$.attempt') < ? OR (json_extract(body,'$.attempt')=? AND
              (json_extract(body,'$.sha') != ? OR ?=0)))))`)
          .run(current.repoId, current.workflow, current.branch, current.number, current.number,
            current.attempt, current.attempt, current.sha, Number(current.failed));
      }
      for (const { run, state } of result.skipped) {
        const raw = JSON.stringify({ ...run, jobs: [], truncated: true });
        this.db.prepare('INSERT OR IGNORE INTO failures VALUES(?,?,?,?,NULL,?)')
          .run(incidentKey(run), raw, hash(raw), state, this.now());
      }
      for (const failure of result.failures) {
        const raw = JSON.stringify(failure);
        this.db.prepare("INSERT OR IGNORE INTO failures VALUES(?,?,?,'pending',NULL,?)")
          .run(incidentKey(failure), raw, hash(raw), this.now());
      }
      this.db.prepare("UPDATE polls SET state='completed' WHERE epoch=?").run(epoch);
      this.record(epoch, 'poll.completed');
    });
  }
}
