import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AgentWorkflowCheckpoint, AgentWorkflowStreamEvent } from '@future-agi/omega-core';
import { candidate, hash, type Incident, type Receipt } from './fixture.js';
import { graphVersion } from './workflow.js';

export function incidentKey({ repoId, runId, attempt, sha }: Incident): string {
  if (![repoId, runId, attempt].every(n => Number.isSafeInteger(n) && n > 0) || !/^[a-f0-9]{40}$/.test(sha)) {
    throw new Error('Invalid incident');
  }
  return `${repoId}:${runId}:${attempt}:${sha}`;
}

export class IncidentStore {
  readonly key: string;
  readonly claim = randomUUID();
  readonly inputHash: string;

  constructor(private readonly db: DatabaseSync, input: Incident) {
    this.key = incidentKey(input);
    this.inputHash = hash(JSON.stringify(input));
    // In rollback-journal mode SQLite retains this exclusive lock across commits
    // until the host closes or dies. Never steal a claim based on elapsed time.
    db.exec(`
      PRAGMA journal_mode = DELETE;
      PRAGMA synchronous = FULL;
      PRAGMA locking_mode = EXCLUSIVE;
      BEGIN EXCLUSIVE;
      CREATE TABLE IF NOT EXISTS incidents (
        key TEXT PRIMARY KEY, claim TEXT NOT NULL, version TEXT NOT NULL, input_hash TEXT NOT NULL,
        snapshot TEXT, checksum TEXT, effect TEXT CHECK(effect IN ('planned','recorded','quarantined')),
        session TEXT, rate INTEGER, diff_hash TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS audit (
        seq INTEGER PRIMARY KEY, incident TEXT NOT NULL, claim TEXT NOT NULL, at TEXT NOT NULL,
        kind TEXT NOT NULL, node TEXT, run TEXT, checkpoint TEXT, detail TEXT NOT NULL
      ) STRICT;
      COMMIT;
    `);
  }

  private transaction<T>(action: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }

  record(kind: string, detail: object = {}, node?: string, run?: string, checkpoint?: string): void {
    this.db.prepare(`INSERT INTO audit(incident,claim,at,kind,node,run,checkpoint,detail)
      VALUES (?,?,?,?,?,?,?,?)`).run(this.key, this.claim, new Date().toISOString(), kind,
      node ?? null, run ?? null, checkpoint ?? null, JSON.stringify(detail));
  }

  event(event: AgentWorkflowStreamEvent): void {
    // Do not log tool arguments, transcripts, output or raw errors.
    this.record(event.kind, { superstep: event.superstep, attempt: event.attempt }, event.nodeId, event.workflowRunId);
  }

  acquire(fingerprint: string): AgentWorkflowCheckpoint | undefined {
    return this.transaction(() => {
      const previous = this.db.prepare('SELECT * FROM incidents WHERE key=?').get(this.key);
      if (!previous) {
        this.db.prepare('INSERT INTO incidents(key,claim,version,input_hash) VALUES(?,?,?,?)')
          .run(this.key, this.claim, graphVersion, this.inputHash);
        this.record('incident.claimed');
        return undefined;
      }
      if (previous.version !== graphVersion || previous.input_hash !== this.inputHash) {
        throw new Error('Incompatible graph version or incident input');
      }
      const checkpoint = this.decode(previous.snapshot, previous.checksum, fingerprint);
      const lastCommit = this.db.prepare(`SELECT checkpoint FROM audit
        WHERE incident=? AND kind='checkpoint.committed' ORDER BY seq DESC LIMIT 1`).get(this.key);
      if (checkpoint?.id !== lastCommit?.checkpoint) throw new Error('Missing or stale checkpoint');
      this.db.prepare('UPDATE incidents SET claim=? WHERE key=?').run(this.claim, this.key);
      const last = this.db.prepare('SELECT at FROM audit WHERE incident=? ORDER BY seq DESC LIMIT 1').get(this.key);
      const lastObservedAt = typeof last?.at === 'string' ? last.at : undefined;
      // The interval between observed events is an upper bound, not measured outage time.
      const observationGapMs = lastObservedAt ? Date.now() - Date.parse(lastObservedAt) : undefined;
      this.record('incident.reclaimed', { lastObservedAt, observationGapMs }, undefined, undefined, checkpoint?.id);
      return checkpoint;
    });
  }

  private decode(raw: unknown, checksum: unknown, fingerprint: string): AgentWorkflowCheckpoint | undefined {
    if (raw === null && checksum === null) return undefined;
    if (typeof raw !== 'string' || raw.length > 1_000_000 || hash(raw) !== checksum) {
      throw new Error('Corrupt checkpoint');
    }
    const cp: AgentWorkflowCheckpoint = JSON.parse(raw);
    if (!cp?.id || cp.graphFingerprint !== fingerprint || !cp.state?.input ||
        hash(JSON.stringify(cp.state.input)) !== this.inputHash || !Number.isInteger(cp.superstep) ||
        !Array.isArray(cp.completedNodeIds) || !Array.isArray(cp.nextNodeIds) ||
        !['after_superstep', 'finished', 'failed'].includes(cp.phase)) {
      throw new Error('Incompatible checkpoint');
    }
    return cp;
  }

  reconcile(): Receipt | undefined {
    const row = this.db.prepare('SELECT * FROM incidents WHERE key=? AND claim=?').get(this.key, this.claim);
    if (!row) throw new Error('Lost incident claim');
    if (row.effect === null) return undefined;
    if (row.effect !== 'recorded') {
      this.transaction(() => {
        this.db.prepare("UPDATE incidents SET effect='quarantined' WHERE key=?").run(this.key);
        this.record('repair.quarantined');
      });
      throw new Error('Ambiguous simulated repair; quarantined');
    }
    if (typeof row.session !== 'string' || typeof row.rate !== 'number') throw new Error('Missing receipt');
    const receipt = candidate(row.session, row.rate);
    if (receipt.diffHash !== row.diff_hash) throw new Error('Corrupt repair receipt');
    return receipt;
  }

  async repair(worker: (started: (sessionId: string) => void) => Promise<Receipt>): Promise<Receipt> {
    const existing = this.reconcile();
    if (existing) return existing;
    this.transaction(() => {
      const planned = this.db.prepare(`UPDATE incidents SET effect='planned'
        WHERE key=? AND claim=? AND effect IS NULL`).run(this.key, this.claim);
      if (!planned.changes) throw new Error('Repair not authorized');
      this.record('repair.planned', { simulated: true });
    });
    const result = await worker(sessionId => this.transaction(() => {
      const bound = this.db.prepare(`UPDATE incidents SET session=?
        WHERE key=? AND claim=? AND effect='planned' AND session IS NULL`)
        .run(sessionId, this.key, this.claim);
      if (!bound.changes) throw new Error('Session claim unavailable');
      this.record('repair.started', { sessionId, simulated: true });
    }));
    this.transaction(() => {
      const recorded = this.db.prepare(`UPDATE incidents SET effect='recorded',rate=?,diff_hash=?
        WHERE key=? AND claim=? AND effect='planned' AND session=?`)
        .run(result.centsPerDollar, result.diffHash, this.key, this.claim, result.sessionId);
      if (!recorded.changes) throw new Error('Lost repair claim');
      this.record('repair.recorded', result);
    });
    return result;
  }

  save(cp: AgentWorkflowCheckpoint, run: string): void {
    const raw = JSON.stringify(cp);
    if (raw.length > 1_000_000) throw new Error('Oversized checkpoint');
    this.transaction(() => {
      const updated = this.db.prepare(`UPDATE incidents SET snapshot=?, checksum=?
        WHERE key=? AND claim=? AND version=? AND input_hash=?`)
        .run(raw, hash(raw), this.key, this.claim, graphVersion, this.inputHash);
      if (!updated.changes) throw new Error('Lost incident claim');
      this.record('checkpoint.committed', {
        phase: cp.phase, step: cp.superstep, next: cp.nextNodeIds, completed: cp.completedNodeIds,
        version: graphVersion, inputHash: this.inputHash,
      }, undefined, run, cp.id);
    });
  }
}
