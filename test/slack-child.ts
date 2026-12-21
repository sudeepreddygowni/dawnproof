import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deliverSlack } from '../src/slack.js';

const dir = process.argv[2]!;
globalThis.fetch = async () => {
  // The request may have reached Slack; no acknowledgement can be persisted.
  process.kill(process.pid, 'SIGKILL');
  throw new Error('Expected process termination');
};
await deliverSlack(JSON.parse(readFileSync(join(dir, 'morning-report.json'), 'utf8')), dir);
