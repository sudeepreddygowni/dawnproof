import { continuous } from '../src/continuous.js';
import { NightStore } from '../src/night-state.js';
import { schedule } from '../src/scheduler.js';
import { renderSaved } from '../src/night.js';
import { observations, start, transport, window } from './night-fixtures.js';

const [namespace, boundary, driver] = process.argv.slice(2);
if (!namespace?.startsWith('test-') || !boundary) throw new Error('Test only');
function progress(stage: string) {
  if (stage === boundary) process.kill(process.pid, 'SIGKILL');
}
const options = { namespace, now: () => start, sources: observations(progress), progress,
  transport: driver === 'throttle' ? async () => new Response(null, { status: 429, headers: { 'retry-after': '1800' } }) : transport };
if (driver === 'reconcile') {
  using ledger = new NightStore(namespace);
  ledger.start({ ...window, id: 'older' }, start + window.intervalMs);
  progress('reconciled');
} else if (driver === 'continuous' || driver === 'six-hour-recovery') {
  const args = driver === 'continuous' ? ['preflight-2026-12-18'] : [window.id, window.start, window.end, '15'];
  await continuous(args, { ...options, async pause() { throw new Error('Missed crash boundary'); } });
} else {
  await schedule(window, { ...options, drive: 'once' });
  renderSaved(window.id, namespace, progress);
}
