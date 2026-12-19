import { runConnected } from '../src/connected.js';
import { sixHours } from '../src/night-state.js';

const [workspace, start] = process.argv.slice(2);
if (!workspace || !/^test-[a-f\d-]{36}$/.test(workspace) || !start) throw new Error('Test only');
await runConnected(workspace, { repository: 'acme/widgets', repositoryId: 42, branch: 'main', workflowId: 123,
  project: 'acme_widgets', organization: 'acme' }, { ...sixHours, mode: 'monitor', zone: 'UTC', start,
  end: new Date(Date.parse(start) + sixHours.maxRuntimeMs).toISOString() }, {
  synthetic: true, signal: new AbortController().signal,
  progress(stage) { if (stage === 'discover.saved') process.kill(process.pid, 'SIGKILL'); },
});
