import { scriptedModel } from '@future-agi/omega-core/testing';
import { WatchStore } from '../src/watch-store.js';
import { diagnose, discover } from '../src/watchtower.js';
import { mockGitHub } from './github-fixtures.js';

const namespace = process.argv[2];
if (!namespace?.startsWith('test-')) throw new Error('Missing test namespace');
using store = new WatchStore(Date.now, namespace);
const { github } = mockGitHub();
await discover(store, github);
const id = store.inspect().incidents[0]?.id;
const kill = () => { process.kill(process.pid, 'SIGKILL'); };
if (process.argv[3] === 'before') kill();
await diagnose(store, github, () => scriptedModel({ id: 'test', turns: [() => {
  if (process.argv[3] === 'calling') kill();
  return JSON.stringify({ incident: id, support: ['job:77:line:1:0'], contradictions: [],
    classification: 'typescript', confidence: 'high' });
}] }), () => { if (process.argv[3] === 'completed') kill(); });
if (process.argv[3] === 'persisted') kill();
