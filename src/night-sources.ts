import { GitHubHttp } from './github-http.js';
import { collectCI } from './hosted-ci.js';
import { collectSonar } from './sonar.js';
import type { Sources } from './night-workflow.js';
import { revision } from './verification.js';

// Public repository only. No token is exported from the interactive CLI.
export const mainSources: Sources = {
  async head(send) {
    const ref = await new GitHubHttp(undefined, send).json('/branches/main');
    if (!ref || typeof ref !== 'object' || !('name' in ref) || ref.name !== 'main' || !('commit' in ref)) return null;
    const commit = ref.commit;
    return commit && typeof commit === 'object' && 'sha' in commit && revision(commit.sha) ? commit.sha : null;
  },
  ci: (sha, send) => collectCI('main', sha, send),
  sonar: (sha, send) => collectSonar('main', sha, send),
};
