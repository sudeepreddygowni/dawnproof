import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WatchStore } from '../watch-store.js';
import { SeededActions } from '../seeded.js';
import { stateDirectory } from '../state-path.js';
import { Ledger } from './ledger.js';
import { Workspace } from './workspace.js';
import { attemptIdentity, buildTask, type Evidence } from './task.js';
import { reconcileRepair, runRepair } from './engine.js';
import { firstLight } from './worker.js';

export function replayEvidence(): Evidence {
  const load = (name: string) => JSON.parse(readFileSync(`runs/stage-04/seeded-${name}.json`, 'utf8'));
  return { failure: load('discovery').incident.failure, diagnosis: load('diagnosis').result };
}

function liveEvidence(): Evidence {
  using watch = new WatchStore(Date.now, 'seeded-ci');
  const row = watch.inspect().incidents[0];
  if (row?.state !== 'diagnosed') throw new Error('Missing diagnosis');
  return { failure: row.failure, diagnosis: row.diagnosis };
}

// Controls must still work with an unavailable, locked or superseded WatchStore.
// Derive the one allowed ID from pinned constants, independent of replay files.
export function controlAttempt(command: string, id: string | undefined, namespace = 'repair') {
  const task = attemptIdentity(namespace === 'repair' ? 'live' : 'fixture');
  const root = stateDirectory(namespace);
  if (id !== task.attemptId || !existsSync(join(root, 'repairs.sqlite'))) throw new Error('Unknown attempt');
  if (command === 'cancel') {
    const marker = join(root, `cancel-${task.attemptId}`);
    if (!existsSync(marker)) writeFileSync(marker, new Date().toISOString(), { flag: 'wx', mode: 0o600 });
    return { attempt: task.attemptId, requested: true };
  }
  using ledger = new Ledger(namespace, id);
  if (command === 'inspect') return ledger.report();
  if (command === 'reconcile') return reconcileRepair(ledger) ?? ledger.report();
  throw new Error('Unknown control');
}

async function main() {
  const [command = '', approval] = process.argv.slice(2);
  if (command === 'fixture') {
    const evidence = replayEvidence();
    const task = buildTask(evidence, 'fixture');
    return runRepair({ namespace: `test-${randomUUID()}`, evidence, task, fresh: async () => true });
  }
  if (['cancel', 'inspect', 'reconcile'].includes(command)) return controlAttempt(command, approval);
  const evidence = liveEvidence();
  const task = buildTask(evidence, 'live');
  const root = stateDirectory('repair');
  const fresh = () => new SeededActions().eligible(evidence.failure);
  if (command === 'eligible') return { task, executionLimits: firstLight, fresh: await fresh(), isolation: 'not_attested' };
  if (command === 'live' && approval === task.attemptId) {
    // No audited whole-process boundary has been provisioned on this host.
    // A command-line boolean cannot assert isolation on behalf of the operator.
    return runRepair({ namespace: 'repair', evidence, task, fresh });
  }
  using ledger = new Ledger('repair', task);
  if (ledger.last('terminal')) return ledger.report();
  if (!['prepare', 'reproduce'].includes(command) || ledger.last('launch.claimed')) throw new Error('Not preparable');
  if (!await fresh()) return { outcome: 'stale' };
  const workspace = new Workspace(root, task);
  if (!ledger.last('prepared')) {
    if (ledger.last('preparing')) return ledger.finish('quarantined');
    ledger.add('preparing');
    workspace.create();
    ledger.add('prepared', { workspace: task.attemptId });
  }
  workspace.inspect();
  if (command === 'reproduce') {
    const before = workspace.check(false);
    ledger.add('before', before);
    if (!before.compile.passed || !before.test.reproduced) return ledger.finish('reproduction_failed');
  }
  return ledger.report();
}

if (import.meta.main) {
  process.umask(0o077);
  try {
    const result = await main();
    console.log(JSON.stringify(result, null, 2));
    if ('outcome' in result && !['pending', 'candidate_local_pass_remote_unverified'].includes(result.outcome)) {
      process.exitCode = 1;
    }
  } catch {
    console.error(JSON.stringify({ outcome: 'blocked', reason: 'Check incident, ownership, isolation and state' }));
    process.exitCode = 1;
  }
}
