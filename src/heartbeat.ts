import { randomUUID } from 'node:crypto';
import { publishStatus } from './status.js';
import { stateDirectory } from './state-path.js';
import type { Night, NightStore, Poll } from './night-state.js';

export type Heartbeat = {
  run: string; at: number; instance: string; elapsedMs: number;
  state: 'waiting' | 'polling' | 'terminal'; lastCompleted: string | null; next: number | null;
  completed: number; failed: number; incidents: number; remainingRequests: number; blockers: string[];
  interruption: 'restart' | 'clock_change' | 'sleep_or_clock_jump' | 'execution_gap' | null;
};
const cadence = 60_000;
export function failedPoll(poll: Poll) {
  return !poll.head || !poll.ci || !poll.sonar || [poll.ci, poll.sonar].some(receipt =>
    receipt.status === 'unavailable' || receipt.status === 'stale');
}

function anomaly(previous: Heartbeat | undefined, instance: string, now: number, elapsed: number): Heartbeat['interruption'] {
  if (!previous) return null;
  if (previous.instance !== instance) return 'restart';
  const wall = now - previous.at;
  const mono = elapsed - previous.elapsedMs;
  if (wall < 0 || mono < 0 || mono - wall > 2000) return 'clock_change';
  if (wall - mono > 2000) return 'sleep_or_clock_jump';
  return wall > cadence + 10_000 ? 'execution_gap' : null;
}

export function continuity(run: Night) {
  const beats = run.beats ?? [];
  const start = Date.parse(run.config.start), end = Date.parse(run.config.end);
  let active = 0, longest = 0, segment = 0;
  for (let i = 1; i < beats.length; i++) {
    const current = beats[i]!, previous = beats[i - 1]!;
    if (current.interruption || current.instance !== previous.instance) { segment = 0; continue; }
    const wall = Math.min(end, current.at) - Math.max(start, previous.at);
    const observed = Math.max(0, Math.min(wall, current.elapsedMs - previous.elapsedMs));
    active += observed;
    segment += observed;
    longest = Math.max(longest, segment);
  }
  return { targetMs: end - start, observedActiveMs: beats.length ? active : null,
    longestSegmentMs: beats.length ? longest : null, samples: beats.length,
    interruptions: beats.filter(b => b.interruption).map(b => ({ at: new Date(b.at).toISOString(), reason: b.interruption })) };
}

// Heartbeats share the single scheduler owner's synchronous ledger. They never
// issue a GET. An overdue timer records just one actual observation, not backfill.
export function observe(store: NightStore, run: Night, now: () => number, monotonic: () => number, deadline: number) {
  const instance = randomUUID();
  const origin = monotonic();
  const started = now();
  const controller = new AbortController();
  const beats = run.beats ??= [];
  const elapsed = () => Math.floor(monotonic() - origin);
  const expired = () => now() >= deadline || elapsed() >= deadline - started;
  let error: unknown;
  function pulse() {
    const at = now(), elapsedMs = elapsed();
    const prior = beats.at(-1);
    const interruption = anomaly(prior, instance, at, elapsedMs);
    const last = run.polls.at(-1);
    const completed = run.polls.filter(p => p.completed !== null);
    const next = Math.max(run.nextAt, run.cooldown);
    const blockers = run.config.mode === 'live' && run.used.repairs ? [] : ['live_repair_disabled'];
    if (run.cooldown > at) blockers.push('rate_limit');
    if (last?.sonar?.gate === 'ERROR') blockers.push('quality_gate');
    if (run.stop === 'budget') blockers.push('budget_exhausted');
    if (last?.ci?.status === 'failed') blockers.push('ci_failed');
    if (last && (last.completed === null ? run.finished !== null : failedPoll(last))) blockers.push('collection_incomplete');
    beats.push({ run: run.config.id, at, elapsedMs, instance, interruption, blockers,
      state: run.finished !== null ? 'terminal' : last?.completed === null ? 'polling' : 'waiting',
      lastCompleted: completed.at(-1)?.epoch ?? null, completed: completed.length,
      failed: completed.filter(failedPoll).length, incidents: run.used.incidents,
      next: run.finished === null && next < deadline ? next : null,
      remainingRequests: run.config.limits.apiRequests - run.used.apiRequests });
    store.save(run, at, interruption ? `heartbeat.${interruption}` : 'heartbeat', instance);
    // A projection failure must never roll back a heartbeat or cause another effect.
    // Readers reject stale data. Only this owner writes, after the synchronous commit.
    try { publishStatus(stateDirectory(store.namespace), run, at); }
    catch { /* Disposable view: retry on the next real observation only. */ }
    if (expired() || interruption === 'clock_change' || (prior && at < prior.at)) controller.abort();
  }
  pulse();
  const timer = setInterval(() => {
    try { pulse(); } catch (cause) { error = cause; controller.abort(); }
  }, cadence);
  return { signal: controller.signal, expired, pulse,
    [Symbol.dispose]() { clearInterval(timer); if (error) throw error; } };
}
