import { observe } from './heartbeat.js';
import { mainSources } from './night-sources.js';
import { GitHubError, githubRetryAt } from './github-http.js';
import { planOmegaDurableTaskSchedule } from '@future-agi/omega-core';
import { setTimeout as wait } from 'node:timers/promises';
import { NightStore, validateWindow, type Night, type Window } from './night-state.js';
import { pollWorkflow, type Controls } from './night-workflow.js';

export type Options = Controls & {
  namespace?: string;
  monotonic?: () => number;
  pause?: (ms: number, signal?: AbortSignal) => Promise<void>;
  // tick: one scheduling decision; once: finish after one due poll; window:
  // attended caller keeps the coordinator open through the configured deadline.
  drive?: 'tick' | 'once' | 'window';
};

function plan(run: Night, now: number) {
  const last = run.polls.at(-1);
  return planOmegaDurableTaskSchedule({ taskId: run.config.id, cadence: 'interval',
    intervalMs: run.config.intervalMs, now: new Date(now).toISOString(),
    ...(last ? { lastRunAt: new Date(last.slot ?? last.started).toISOString(), lastEpochId: last.epoch } : {}) });
}

function sonarRetryAt(response: Response, at: number) {
  const retry = response.headers.get('retry-after');
  if (response.status !== 429 && !(retry && [403, 503].includes(response.status))) return;
  const until = retry && /^\d{1,8}$/.test(retry) ? at + Number(retry) * 1000 : Date.parse(retry ?? '');
  return until > at ? until : at + 60_000;
}

// Meter every transport attempt (including pagination and any bounded GET
// retries), synchronously *before* sending. A crash may waste, not refund, one.
function metered(run: Night, store: NightStore, now: () => number, signal: AbortSignal,
  transport: typeof fetch, checkActive: () => void, continuous: boolean): typeof fetch {
  return async (input, init) => {
    checkActive();
    const at = now();
    if (run.used.apiRequests >= run.config.limits.apiRequests) {
      store.save(run, at, 'budget.api');
      throw new Error('Request budget exhausted');
    }
    if (init?.method !== 'GET') throw new Error('Monitoring is read-only');
    const github = new URL(input instanceof Request ? input.url : input).origin === 'https://api.github.com';
    if (run.cooldown > at) {
      if (github) throw new GitHubError('rate_limited', run.cooldown);
      if (continuous) throw new Error('Cooling down');
    }
    run.used.apiRequests++;
    store.save(run, at, 'api.reserved');
    checkActive(); // A slow synchronous reservation must not extend the dispatch window.
    let result: Response;
    try {
      result = await transport(input, { ...init, signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal });
    } catch (error) {
      store.save(run, now(), signal.aborted ? 'api.aborted' : 'api.network_failure');
      throw error;
    }
    const received = now();
    // Count returned responses separately from pre-dispatch reservations. The next
    // synchronous save includes this receipt; a crash before it leaves usage uncertain.
    run.events.push({ at: received, kind: 'api.response', ref: String(result.status) });
    const until = github ? githubRetryAt(result, received) : sonarRetryAt(result, received);
    const failure = !result.ok && result.status !== 304;
    if (until !== undefined) {
      // One ledger write: a recorded throttle response cannot lose its cooldown on restart.
      if (failure) run.events.push({ at: received, kind: 'api.http_failure', ref: String(result.status) });
      run.cooldown = Math.max(run.cooldown, until);
      store.save(run, received, 'api.cooldown', new Date(run.cooldown).toISOString());
    } else if (failure) store.save(run, received, 'api.http_failure', String(result.status));
    return result;
  };
}

export async function schedule(config: Window, options: Options = {}): Promise<Night> {
  const { start, end } = validateWindow(config);
  const now = options.now ?? Date.now;
  const drive = options.drive ?? 'tick';
  const remote = config.mode === 'monitor' || config.mode === 'live';
  // Live grants are not a test seam. No injected clock, transport or alternate ledger.
  if (options.grant && (config.mode !== 'live' || drive !== 'window' || options.sources !== mainSources ||
      options.now || options.monotonic || options.pause || options.progress || options.transport || options.namespace)) {
    throw new Error('Untrusted live driver');
  }
  if (remote && !options.sources) throw new Error('Missing trusted monitoring sources');
  using store = new NightStore(options.namespace ?? 'night');
  const inputs = !remote ? 'offline' : options.sources?.monitor?.synthetic || options.now || options.pause ||
    options.transport || options.monotonic || (options.sources !== mainSources && !options.sources?.monitor)
    ? 'injected' : 'public';
  const run = store.start(config, now(), options.sources?.monitor, inputs);
  if (run.finished !== null) return run;
  const deadline = Math.min(end, Math.max(start, run.started) + config.maxRuntimeMs);
  const continuous = drive === 'window' && remote;
  if (!!run.beats !== continuous && (run.beats || run.polls.length)) throw new Error('Run driver changed');
  using observer = continuous ? observe(store, run, now, options.monotonic ?? (() => performance.now()), deadline) : undefined;
  const cancellation = observer && options.signal ? AbortSignal.any([observer.signal, options.signal])
    : observer?.signal ?? options.signal;
  const stop = (reason: NonNullable<Night['stop']>) => {
    run.stop = reason;
    run.finished = now();
    run.reportAt = now();
    if (continuous && run.finished >= deadline) {
      while (run.nextAt < deadline) {
        run.events.push({ at: run.finished, kind: 'poll.missed', ref: new Date(run.nextAt).toISOString() });
        run.nextAt += config.intervalMs;
      }
    }
    if (observer) {
      run.events.push({ at: run.finished, kind: `run.${reason}`, ref: null });
      observer.pulse();
    } else store.save(run, run.finished, `run.${reason}`);
    return run;
  };
  // A hard stop between the poll receipt and the terminal save must not turn
  // the one-shot driver into a second poll on a later restart.
  if (drive === 'once' && run.polls.some(poll => poll.completed !== null)) return stop('once');
  while (true) {
    const at = now();
    if (options.signal?.aborted) return stop('shutdown');
    if (at >= deadline || observer?.signal.aborted || observer?.expired()) return stop(at >= end ? 'window' : 'runtime');
    const last = run.polls.at(-1);
    const unfinished = last?.completed === null ? last : undefined;
    if (!continuous && !unfinished && remote && run.used.apiRequests >= config.limits.apiRequests) return stop('budget');
    if (continuous && (run.used.apiRequests >= config.limits.apiRequests || run.used.incidents >= config.limits.incidents)) {
      return stop('budget');
    }
    if (continuous) {
      // Recovery occupies the current slot. Never immediately follow a resumed
      // poll with another due poll, or catch up after sleep or a long cooldown.
      while (run.nextAt < deadline && run.nextAt <= at && (unfinished || run.nextAt < run.cooldown ||
             run.nextAt + Math.min(config.intervalMs, 90_000) <= at)) {
        const missed = run.nextAt;
        run.nextAt += config.intervalMs;
        store.save(run, at, 'poll.missed', new Date(missed).toISOString());
      }
    }
    const due = plan(run, at);
    const next = Math.max(start, run.cooldown, unfinished ? start : run.nextAt);
    if (at < next || (!unfinished && !due.due)) {
      if (drive !== 'window') return run;
      const wake = Math.max(next, unfinished ? start : Date.parse(due.dueState.nextRunAt ?? due.generatedAt));
      const delay = Math.min(60_000, deadline - at, Math.max(1, wake - at));
      await (options.pause ? options.pause(delay, cancellation) : wait(delay, null, { signal: cancellation }))
        .catch(error => { if (!cancellation?.aborted) throw error; });
      if (options.pause && observer) observer.pulse();
      continue;
    }
    // Persist the graph selection before its first effect. An unfinished v1
    // poll must resume its original graph even after an application upgrade.
    const poll: Night['polls'][number] = unfinished ?? { epoch: due.nextEpochId, started: at, completed: null,
      ...(continuous ? { slot: run.nextAt } : {}),
      ...(continuous && config.mode === 'monitor' && !run.monitor && { patrol: run.inputs === 'mixed' ? 'mixed' :
        inputs === 'public' ? 'public' : 'injected' }) };
    if (continuous && !unfinished) run.nextAt += config.intervalMs;
    if (!unfinished) run.polls.push(poll);
    store.save(run, at, unfinished ? 'poll.recovered' : 'poll.scheduled', poll.epoch);
    options.progress?.('scheduled');
    const timeout = AbortSignal.timeout(Math.max(0, deadline - now()));
    const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
    const expired = () => now() < start || (observer?.expired() ?? now() >= deadline);
    const checkActive = () => {
      signal.throwIfAborted();
      if (expired()) throw new Error('Poll deadline reached');
    };
    const send = metered(run, store, now, signal, options.transport ?? fetch, checkActive, continuous);
    try {
      checkActive();
      await pollWorkflow(store, run, poll, options, send, signal, checkActive);
      checkActive();
    } catch (error) {
      if (signal.aborted || expired()) return stop(options.signal?.aborted ? 'shutdown' : now() >= end ? 'window' : 'runtime');
      store.save(run, now(), 'poll.interrupted', poll.epoch);
      throw error;
    }
    poll.completed = now();
    // Keep identifiers and the event history, not an accumulating graph per poll.
    delete poll.checkpoint;
    if (!continuous) run.nextAt = Math.max(run.cooldown, Date.parse(plan(run, poll.completed).dueState.nextRunAt ?? due.generatedAt));
    store.save(run, poll.completed, 'poll.completed', poll.epoch);
    options.progress?.('poll.completed');
    if (options.signal?.aborted) return stop('shutdown');
    if (drive === 'once') return stop('once');
    if (drive === 'tick') return run;
  }
}
