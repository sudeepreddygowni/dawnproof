import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { TestContext } from 'node:test';
import { stateDirectory } from '../src/state-path.js';

export function workspace(t: TestContext) {
  const namespace = `test-${randomUUID()}`;
  const root = stateDirectory(namespace);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return {
    namespace,
    open: () => new DatabaseSync(join(root, 'incidents.sqlite')),
  };
}

export function counts(db: DatabaseSync) {
  const rows = db.prepare(`SELECT node, count(*) AS starts FROM audit
    WHERE kind='workflow.step.started' GROUP BY node`).all();
  return Object.fromEntries(rows.map(row => [String(row.node), row.starts]));
}

export function count(db: DatabaseSync, kind: string) {
  return db.prepare('SELECT count(*) AS n FROM audit WHERE kind=?').get(kind)?.n;
}
