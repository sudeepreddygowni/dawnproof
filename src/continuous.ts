import { lstatSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { stateDirectory } from './state-path.js';
import { NightStore, validateWindow, type Window } from './night-state.js';
import { mainSources } from './night-sources.js';
import { schedule, type Options } from './scheduler.js';
import { report, type Morning } from './reporter.js';
import { markdown } from './markdown.js';

const minute = 60_000;
const ist = (ms: number) => new Date(ms + 330 * minute).toISOString().replace('Z', '+05:30');
const rehearsalId = 'preflight-2026-12-18';
export const firstNight: Window = {
  id: 'first-night-2026-12-18', mode: 'monitor', zone: 'Asia/Kolkata',
  start: '2026-12-18T23:00:00+05:30', end: '2026-12-19T07:00:00+05:30',
  intervalMs: 15 * minute, maxRuntimeMs: 480 * minute, concurrency: 1,
  limits: { incidents: 20, diagnoses: 0, repairs: 0, modelRequests: 0, apiRequests: 480 },
};

export function monitoringWindow(args: string[], now: number, previous?: Window): Window {
  const [id, start, end, interval] = args;
  if (args.length === 1 && id === firstNight.id) return structuredClone(firstNight);
  if (args.length === 1 && id === rehearsalId) {
    const anchor = previous ? Date.parse(previous.start) : now;
    return { ...firstNight, id, start: ist(anchor), end: ist(anchor + 30 * minute), intervalMs: 5 * minute,
      maxRuntimeMs: 30 * minute, limits: { ...firstNight.limits, apiRequests: 90 } };
  }
  if (!id || id === firstNight.id || id === rehearsalId || !start || !end || !interval ||
      args.length !== 4 || !/^[1-9]\d{0,2}$/.test(interval) || Number(interval) < 5) {
    throw new Error('Expected a monitoring preset or ID, IST start, IST end and interval minutes');
  }
  const maxRuntimeMs = Date.parse(end) - Date.parse(start);
  const intervalMs = Number(interval) * minute;
  if (maxRuntimeMs > firstNight.maxRuntimeMs || intervalMs > maxRuntimeMs) throw new Error('Outside monitoring limits');
  const config = { ...firstNight, id, start, end, intervalMs, maxRuntimeMs,
    limits: { ...firstNight.limits, apiRequests: Math.min(480, Math.ceil(maxRuntimeMs / intervalMs) * 15) } };
  validateWindow(config);
  return config;
}

// Private atomic files. A crash during projection is recoverable by repeating
// the identical command: a terminal ledger is rendered without another poll.
export function exportNight(data: Morning, namespace: string) {
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(data.run.id)) throw new Error('Invalid output identity');
  if (!data.run.finished || !data.run.stoppedBy || !data.run.continuousMonitoring || data.heartbeats.at(-1)?.state !== 'terminal') {
    throw new Error('Only a terminal continuous run can be exported');
  }
  const dir = join(stateDirectory(namespace), `report-${data.run.id}`);
  mkdirSync(dir, { mode: 0o700, recursive: true });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) throw new Error('Unsafe report directory');
  const { timeline, heartbeats, ...dashboard } = data;
  const files = {
    'morning-report.json': JSON.stringify(data, null, 2), 'morning-report.md': markdown(data).trimEnd(),
    'dashboard.json': JSON.stringify(dashboard, null, 2), 'timeline.json': JSON.stringify(timeline, null, 2),
    'operations.jsonl': heartbeats.map(beat => JSON.stringify(beat)).join('\n'),
  };
  for (const [name, body] of Object.entries(files)) {
    const temp = join(dir, `.${randomUUID()}`);
    writeFileSync(temp, body + '\n', { flag: 'wx', mode: 0o600 });
    try { renameSync(temp, join(dir, name)); }
    catch (error) { rmSync(temp, { force: true }); throw error; }
  }
}

export async function continuous(args: string[], options: Options = {}) {
  const namespace = options.namespace ?? 'night';
  let config: Window;
  {
    using store = new NightStore(namespace);
    const previous = store.read(args[0] ?? '');
    if (previous && !previous.beats && previous.polls.length) throw new Error('Run is not a continuous monitor');
    config = monitoringWindow(args, (options.now ?? Date.now)(), previous?.config);
  }
  const run = await schedule(config, { ...options, drive: 'window', sources: options.sources ?? mainSources });
  const data = report(run);
  exportNight(data, namespace);
  return data;
}
