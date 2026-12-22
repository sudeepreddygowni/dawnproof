import { lstatSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { stateDirectory } from './state-path.js';
import { hash } from './fixture.js';
import type { ReportAvailability } from './control-contract.js';
import { NightStore, validateWindow, type Window } from './night-state.js';
import { mainSources } from './night-sources.js';
import { schedule, type Options } from './scheduler.js';
import { report, validateReport, type Morning } from './reporter.js';
import { markdown } from './markdown.js';
import { deliverSlack } from './slack.js';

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
export function exportNight(data: Morning, namespace: string): ReportAvailability {
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(data.run.id)) throw new Error('Invalid output identity');
  if (!data.run.finished || !data.run.stoppedBy || !data.run.continuousMonitoring || data.heartbeats.at(-1)?.state !== 'terminal') {
    throw new Error('Only a terminal continuous run can be exported');
  }
  // Re-read the committed snapshot before writing any projection, including on replay.
  using store = new NightStore(namespace);
  const snapshot = store.read(data.run.id);
  if (!snapshot) throw new Error('Missing report snapshot');
  data = validateReport(snapshot, data);
  const dir = join(stateDirectory(namespace), `report-${data.run.id}`);
  mkdirSync(dir, { mode: 0o700, recursive: true });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o7777) !== 0o700) throw new Error('Unsafe report directory');
  const { timeline, heartbeats, ...dashboard } = data;
  const files = {
    'morning-report.json': JSON.stringify(data, null, 2), 'morning-report.md': markdown(data).trimEnd(),
    'dashboard.json': JSON.stringify(dashboard, null, 2), 'timeline.json': JSON.stringify(timeline, null, 2),
    'operations.jsonl': heartbeats.map(beat => JSON.stringify(beat)).join('\n'),
  };
  const artifacts = { ...files };
  for (const name of Object.keys(files) as (keyof typeof files)[]) {
    const temp = join(dir, `.${randomUUID()}`);
    const bytes = files[name] + '\n';
    try {
      writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600, flush: true });
      renameSync(temp, join(dir, name));
      artifacts[name] = hash(bytes);
    } catch (error) { rmSync(temp, { force: true }); throw error; }
  }
  return { state: 'ready', shiftId: data.run.id, schema: data.schema, artifacts };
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

// Only the continuous CLI opts into notification. Connected runners, saved
// report views and ordinary exports must never post a message on their own.
export async function continuousBriefing(args: string[], options: Options = {}) {
  const data = await continuous(args, options);
  const name = `report-${data.run.id}`;
  const directory = join(stateDirectory(options.namespace ?? 'night'), name);
  const slack = await deliverSlack(data, directory);
  return { run: data.run, activity: data.activity, slack: slack.state,
    directory: `${process.env.DAWNPROOF_STATE_ROOT ? '<private-root>' : '.omega/dawnproof'}/night/${name}` };
}
