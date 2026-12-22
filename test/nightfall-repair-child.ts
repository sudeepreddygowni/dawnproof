import { replayEvidence } from '../src/repair/cli.js';
import { runRepair } from '../src/repair/engine.js';
import { buildTask } from '../src/repair/task.js';

const namespace = process.argv[2];
if (!namespace?.startsWith('test-')) throw new Error('Test only');
const evidence = replayEvidence();
await runRepair({ namespace, evidence, task: buildTask(evidence, 'fixture'), fresh: async () => true,
  scenario: 'wrong', progress(stage) {
    if (stage === 'checks-recorded') process.kill(process.pid, 'SIGKILL');
  } });
