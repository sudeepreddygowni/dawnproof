import { replayEvidence } from '../src/repair/cli.js';
import { runRepair } from '../src/repair/engine.js';
import { buildTask } from '../src/repair/task.js';

const [namespace, boundary] = process.argv.slice(2);
if (!namespace?.startsWith('test-') || !boundary) throw new Error('Test only');
const evidence = replayEvidence();
await runRepair({ namespace, evidence, task: buildTask(evidence, 'fixture'), fresh: async () => true,
  scenario: boundary === 'running' ? 'hang' : boundary === 'modified' ? 'modified' : 'success',
  progress(stage) {
    if (stage.trim() === boundary) process.kill(process.pid, 'SIGKILL');
  },
});
