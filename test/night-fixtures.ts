import { sixHours, type Window } from '../src/night-state.js';
import type { Sources } from '../src/night-workflow.js';

export const start = Date.parse(sixHours.start);
export const window: Window = { ...sixHours, id: 'test-night', mode: 'monitor' };
export const sha = 'b'.repeat(40);
export const transport: typeof fetch = async () => new Response(null, { status: 204 });
export function observations(progress?: (name: string) => void): Sources {
  return {
    async head() { return sha; },
    async ci(revision, send) {
      await send('https://api.github.com', { method: 'GET' });
      progress?.('during-get');
      return { source: 'github', branch: 'main', sha: revision, status: 'failed', reason: 'required_checks_failed',
        collectedAt: new Date(start).toISOString(), runId: 91, attempt: 1, workflowId: 17 };
    },
    async sonar(revision, send) {
      await send('https://sonarcloud.io', { method: 'GET' });
      return { source: 'sonar', branch: 'main', sha: revision, collectedAt: new Date(start).toISOString(),
        status: 'failed', reason: 'gate_error', analysisId: 'example', gate: 'ERROR', projectKey: 'sudeepreddygowni_dawnproof',
        organization: 'sudeepreddygowni', metrics: { ncloc: 200 }, issues: [{ key: 'one', path: 'src/auth.ts',
          rule: 'typescript:S1481', severity: 'MINOR', type: 'CODE_SMELL' }] };
    },
  };
}
