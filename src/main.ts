import { GitHubActions } from './github.js';
import { GitHubError, GitHubHttp, repository } from './github-http.js';
import { groq } from './groq.js';
import { WatchStore } from './watch-store.js';
import { diagnose, discover } from './watchtower.js';

process.umask(0o077);
try {
  const [command, name = repository] = process.argv.slice(2);
  const github = new GitHubActions(name, new GitHubHttp(process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN));
  using store = new WatchStore();
  const result = command === 'discover' ? await discover(store, github)
    : command === 'diagnose' ? await diagnose(store, github, () => groq(1024))
    : command === 'inspect' ? store.inspect() : null;
  if (!result) throw new Error('Unknown command');
  console.log(JSON.stringify({ at: new Date().toISOString(), repository, command, result }));
} catch (error) {
  const reason = error instanceof GitHubError ? error.kind : 'operation_stopped';
  console.error(JSON.stringify({ reason, action: 'Check credentials, limits and local inspection state.' }));
  process.exitCode = 1;
}
