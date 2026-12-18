import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { hash } from '../fixture.js';
import { stateDirectory } from '../state-path.js';
import { attemptIdentity, type RepairTask } from './task.js';

export type Outcome = 'candidate_local_pass_remote_unverified' | 'reproduction_failed' | 'repair_failed' |
  'policy_rejected' | 'verification_failed' | 'stale' | 'needs_human' | 'quarantined' | 'blocked';

// One exclusive SQLite owner for the single approved incident. The last event
// and the corresponding durable decision are the same row (no dual write).
export class Ledger {
  readonly root: string;
  private readonly db: DatabaseSync;
  readonly task: RepairTask;
  constructor(namespace: string, request: RepairTask | string) {
    const mode = namespace === 'repair' ? 'live' : 'fixture';
    const { attemptId, incident } = attemptIdentity(mode);
    if ((mode === 'fixture' && !namespace.startsWith('test-')) ||
        (typeof request === 'string' ? request !== attemptId : request.mode !== mode || request.attemptId !== attemptId)) {
      throw new Error('Invalid scope');
    }
    this.root = stateDirectory(namespace);
    this.db = new DatabaseSync(join(this.root, 'repairs.sqlite'));
    try {
      this.db.exec(`PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE; PRAGMA locking_mode=EXCLUSIVE;
        BEGIN EXCLUSIVE;
        CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, at TEXT, kind TEXT, data TEXT, digest TEXT) STRICT;
        COMMIT;`);
      const original = this.last<RepairTask>('task');
      if (original) {
        if (original.version !== 1 || original.mode !== mode || original.incident !== incident ||
            original.attemptId !== attemptId || (typeof request !== 'string' && !isDeepStrictEqual(original, request))) {
          throw new Error('Conflicting attempt');
        }
        this.task = original;
      } else {
        if (typeof request === 'string' || this.db.prepare('SELECT 1 FROM events').get()) throw new Error('Missing contract');
        this.add('task', request);
        this.task = request;
      }
    } catch (error) { this.db.close(); throw error; }
  }
  [Symbol.dispose]() { this.db.close(); }

  add(kind: string, value: object = {}) {
    const data = JSON.stringify(value);
    if (data.length > 512_000) throw new Error('Oversized event');
    this.db.prepare('INSERT INTO events(at,kind,data,digest) VALUES(?,?,?,?)')
      .run(new Date().toISOString(), kind, data, hash(`${kind}:${data}`));
  }
  last<T = object>(kind: string): T | undefined {
    const row = this.db.prepare('SELECT data,digest FROM events WHERE kind=? ORDER BY seq DESC LIMIT 1').get(kind);
    if (!row) return undefined;
    if (typeof row.data !== 'string' || row.digest !== hash(`${kind}:${row.data}`)) throw new Error('Corrupt repair event');
    return JSON.parse(row.data);
  }
  save(cp: AgentWorkflowCheckpoint, run: string) {
    if (cp.phase !== 'failed') this.add('checkpoint', { version: 'repair-1/omega-1.4.0', run, cp });
  }
  restore(fingerprint: string, path: string[]) {
    const stored = this.last<{ version: string; cp: AgentWorkflowCheckpoint }>('checkpoint');
    if (!stored) return undefined;
    const { cp } = stored;
    const end = cp.superstep + 1;
    if (stored.version !== 'repair-1/omega-1.4.0' || cp.graphFingerprint !== fingerprint ||
        cp.state.input !== this.task.attemptId || !Number.isInteger(end) || end < 1 || end > path.length ||
        !isDeepStrictEqual(cp.completedNodeIds, path.slice(0, end)) ||
        !isDeepStrictEqual(cp.nextNodeIds, path.slice(end, end + 1)) ||
        !(cp.phase === 'after_superstep' || (cp.phase === 'finished' && end === path.length))) {
      throw new Error('Incompatible repair checkpoint');
    }
    this.add('resume', { checkpoint: cp.id, next: cp.nextNodeIds });
    return cp;
  }
  reconcile() {
    if (this.last('terminal')) return this.report();
    const receipt = this.last<{ ok: boolean }>('receipt');
    if (this.last('launch.claimed') && !receipt) return this.finish('quarantined');
    if (receipt && receipt.ok !== true) return this.finish('repair_failed');
    return undefined; // A successful receipt still requires independent checks.
  }
  finish(outcome: Outcome) {
    if (!this.last('terminal')) this.add('terminal', { outcome });
    return this.report();
  }
  report() {
    const events = this.db.prepare('SELECT seq,at,kind,data FROM events ORDER BY seq').all().map(row => {
      const data = JSON.parse(String(row.data));
      const detail = row.kind === 'checkpoint' ? { id: data.cp.id, run: data.run, next: data.cp.nextNodeIds } : data;
      return { seq: row.seq, at: row.at, kind: row.kind, detail };
    });
    return { seeded: true, simulated: this.task.mode === 'fixture',
      outcome: this.last<{ outcome: Outcome }>('terminal')?.outcome ?? 'pending', events };
  }
}
