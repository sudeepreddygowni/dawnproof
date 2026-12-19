import fs from 'node:fs';
import { once } from 'node:events';
import { observe } from '../src/heartbeat.js';
import { NightStore } from '../src/night-state.js';
import { start, window } from './night-fixtures.js';

const [namespace, phase] = process.argv.slice(2);
if (!namespace?.startsWith('test-') || !['crash', 'race'].includes(phase!)) throw new Error('Expected synthetic namespace');
using store = new NightStore(namespace);
const run = store.start(window, start);
let now = start;
using observer = observe(store, run, () => now, () => now - start, start + 60_000);
if (phase === 'crash') {
  fs.renameSync = () => { process.kill(process.pid, 'SIGKILL'); };
} else {
  process.send!('ready');
  await once(process, 'message');
}
for (let i = 1; i <= 64; i++) {
  run.used.apiRequests = i;
  now = start + i;
  observer.pulse();
}
