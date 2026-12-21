import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { continuous, monitoringWindow } from './continuous.js';
import { initializePatrol, NightStore } from './night-state.js';
import { finalizePatrol } from './patrol-evidence.js';
import { matchesSlackPin, testSlack } from './slack.js';
import { installationBase, openPatrol } from './state-path.js';

// Fail before claiming a window: a wrong pin must not surface only at dawn.
export function checkSlackRun(id: string) {
  const keys = ['DAWNPROOF_SLACK_APPROVED_RUN_ID', 'DAWNPROOF_SLACK_DESTINATION_SHA256', 'DAWNPROOF_SLACK_WEBHOOK_URL'];
  const set = keys.filter(key => process.env[key] !== undefined).length;
  if (set && (set !== keys.length || process.env.DAWNPROOF_SLACK_APPROVED_RUN_ID !== id || !matchesSlackPin())) {
    throw new Error('Slack configuration does not match this run');
  }
  return set > 0;
}

export function patrolWindow(args: string[], now: number) {
  const policy = monitoringWindow(args, now);
  if (!/^final-dawn-\d{8}(?:-[a-z0-9]{1,12})?$/.test(policy.id) || args.length !== 4 ||
      policy.intervalMs !== 900_000 || policy.maxRuntimeMs !== 28_800_000 || policy.limits.apiRequests !== 480 ||
      policy.mode !== 'monitor' || policy.limits.modelRequests || policy.limits.repairs || policy.limits.diagnoses) {
    throw new Error('Expected a fixed eight-hour read-only patrol');
  }
  return policy;
}

// A single outstanding window across the entire installation. A new ID must
// not sidestep a crash or in-flight delivery. This lock spans finalization too.
export function claimPatrol(db: DatabaseSync, config: ReturnType<typeof patrolWindow>) {
  db.exec('PRAGMA synchronous=FULL; PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE');
  db.exec('CREATE TABLE IF NOT EXISTS active(id INTEGER PRIMARY KEY CHECK(id=1), policy TEXT NOT NULL) STRICT');
  const prior = db.prepare('SELECT policy FROM active WHERE id=1').get();
  const value = JSON.stringify(config);
  if (prior && prior.policy !== value) throw new Error('Pending patrol needs reconciliation');
  if (!prior) db.prepare('INSERT INTO active VALUES(1,?)').run(value);
  db.exec('COMMIT');
}

// Called only by the sealed installation launcher. Never select legacy state,
// a live grant, a caller-provided source, a worker or model credentials.
export async function finalDawn(revision: string, [op, ...args]: string[]) {
  if (op !== 'run' && (!['init', 'check', 'slack-check', 'slack-test'].includes(op ?? '') || args.length)) throw new Error('Invalid operation');
  if (op === 'slack-check' || op === 'slack-test') {
    // One configuration claim across releases, independent of all shift state.
    const base = installationBase(revision);
    if (op === 'slack-check') console.log(JSON.stringify({ pinMatches: matchesSlackPin(), sent: false }));
    else console.log(JSON.stringify(await testSlack(base)));
    return;
  }
  if (process.env.SONAR_TOKEN !== undefined) throw new Error('Only anonymous monitoring is admitted');
  const config = op === 'run' ? patrolWindow(args, Date.now()) : undefined;
  if (config) checkSlackRun(config.id);
  const dir = await openPatrol(revision, op === 'init' ? initializePatrol : undefined);
  using owner = new DatabaseSync(join(dir, '..', 'owner.sqlite'), { timeout: 0 });
  if (!config) {
    owner.exec('BEGIN EXCLUSIVE');
    using _store = new NightStore('patrol');
    let excluded = false;
    try { using _second = new NightStore('patrol'); }
    catch (error) { excluded = (error as { errcode?: number }).errcode === 5; }
    if (!excluded) throw new Error('Exclusive ownership not proven');
    const pending = !!owner.prepare("SELECT name FROM sqlite_schema WHERE name='active'").get() &&
      !!owner.prepare('SELECT 1 FROM active').get();
    console.log(JSON.stringify({ revision, mode: 'monitor', exclusive: true, pending, launched: false }));
    return;
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  try {
    {
      using store = new NightStore('patrol');
      const prior = store.read(config.id);
      if (!prior && Date.now() >= Date.parse(config.start)) throw new Error('Fresh shift must start before the window');
      if (prior && JSON.stringify(prior.config) !== JSON.stringify(config)) throw new Error('Changed window');
    }
    claimPatrol(owner, config);
    const report = await continuous(args, { namespace: 'patrol', signal: controller.signal });
    const manifest = await finalizePatrol(report, revision);
    owner.exec('DELETE FROM active WHERE id=1');
    console.log(JSON.stringify(manifest));
  } finally {
    process.off('SIGINT', abort);
    process.off('SIGTERM', abort);
  }
}
