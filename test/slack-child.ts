import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { deliverSlack } from '../src/slack.js';
import { stateDirectory } from '../src/state-path.js';

// Accept only a report directory inside this test's isolated state namespace.
const arg = process.argv[2] ?? '';
const namespace = basename(dirname(arg)), name = basename(arg);
if (!/^test-[a-f0-9-]{36}$/.test(namespace) || !/^report-[a-z][a-z0-9-]{0,47}$/.test(name)) {
  throw new Error('Unexpected report directory');
}
const dir = join(stateDirectory(namespace), name);
const stat = lstatSync(dir);
if (dir !== arg || realpathSync.native(dir) !== dir || !stat.isDirectory() || stat.uid !== process.getuid?.()) {
  throw new Error('Unsafe report directory');
}
globalThis.fetch = async () => {
  // The request may have reached Slack; no acknowledgement can be persisted.
  process.kill(process.pid, 'SIGKILL');
  throw new Error('Expected process termination');
};
await deliverSlack(JSON.parse(readFileSync(join(dir, 'morning-report.json'), 'utf8')), dir);
