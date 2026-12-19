import { randomUUID } from 'node:crypto';
import { markdown } from './markdown.js';
import { continuous } from './continuous.js';
export { runAutonomous } from './boundary.js';
import { NightStore, sixHours, type Mode, type Window } from './night-state.js';
import { mainSources } from './night-sources.js';
import { report } from './reporter.js';
import { schedule, type Options } from './scheduler.js';

export function renderSaved(id: string, namespace = 'night', progress?: (stage: string) => void) {
  using store = new NightStore(namespace);
  const run = store.read(id);
  if (!run) throw new Error('Unknown run');
  const result = report(run);
  progress?.('report.snapshot');
  return result;
}

export async function runAndReport(config: Window, options: Options = {}) {
  const run = await schedule(config, options);
  return report(run);
}

function onePoll(mode: Mode, id: string): Window {
  const start = Date.now();
  return { ...sixHours, mode, id, zone: 'UTC', start: new Date(start).toISOString(),
    end: new Date(start + 180_000).toISOString(), maxRuntimeMs: 180_000,
    limits: { incidents: 20, diagnoses: 0, modelRequests: 0, repairs: mode === 'fixture' ? 1 : 0,
      apiRequests: mode === 'monitor' ? 24 : 0 } };
}

// Continuous mode only permits the fixed read-only monitoring graph.
async function main() {
  const [operation = 'dry-run', id = `night-${randomUUID()}`, format = 'json', ...rest] = process.argv.slice(2);
  if (operation === 'continuous') {
    const controller = new AbortController();
    const shutdown = () => controller.abort();
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    try { return await continuous(process.argv.slice(3), { signal: controller.signal }); }
    finally { process.off('SIGINT', shutdown); process.off('SIGTERM', shutdown); }
  }
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(id) || !['json', 'markdown'].includes(format) || rest.length) {
    throw new Error('Invalid arguments');
  }
  if (operation === 'report') return renderSaved(id);
  if (operation !== 'dry-run' && operation !== 'fixture' && operation !== 'monitor') throw new Error('Unsupported mode');
  let config: Window;
  {
    using store = new NightStore('night');
    config = store.read(id)?.config ?? onePoll(operation, id);
    if (config.mode !== operation || config.maxRuntimeMs !== 180_000) throw new Error('Different run policy');
  }
  const controller = new AbortController();
  const shutdown = () => controller.abort();
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  try {
    return await runAndReport(config, { drive: 'once', signal: controller.signal, sources: mainSources });
  } finally { process.off('SIGINT', shutdown); process.off('SIGTERM', shutdown); }
}

if (import.meta.main) {
  process.umask(0o077);
  try {
    const data = await main();
    if (process.argv[2] === 'continuous') {
      console.log(JSON.stringify({ run: data.run, activity: data.activity, directory: `${process.env.DAWNPROOF_STATE_ROOT ? '<private-root>' : '.omega/dawnproof'}/night/report-${data.run.id}` }));
    } else console.log(process.argv[4] === 'markdown' ? markdown(data).trimEnd() : JSON.stringify(data, null, 2));
  } catch {
    console.error('Night stopped. Check arguments, ownership and persisted run state before retrying.');
    process.exitCode = 1;
  }
}
