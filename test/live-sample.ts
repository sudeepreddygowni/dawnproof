// Opt-in only. Never part of the ordinary test glob or GitHub Actions.
import { randomUUID } from 'node:crypto';
import { groq, modelId } from '../src/groq.js';
import { WatchStore } from '../src/watch-store.js';
import { diagnose, discover } from '../src/watchtower.js';
import { mockGitHub } from './github-fixtures.js';

process.umask(0o077);
try {
  using store = new WatchStore(Date.now, `test-${randomUUID()}`);
  const { github } = mockGitHub();
  await discover(store, github);
  const result = await diagnose(store, github, () => groq(1024));
  console.log(JSON.stringify({ at: new Date().toISOString(), github: 'synthetic', provider: modelId,
    inference: 'live', cap: 1024, result }, null, 2));
  if (!('classification' in result) || result.classification !== 'typescript' || !result.support.length) {
    process.exitCode = 1;
  }
} catch {
  console.error('Synthetic-case live diagnosis failed');
  process.exitCode = 1;
}
