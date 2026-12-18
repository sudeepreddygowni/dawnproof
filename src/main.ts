import { GitHubActions } from './github.js';
import { GitHubError, GitHubHttp, repository } from './github-http.js';
import { groq } from './groq.js';
import { WatchStore } from './watch-store.js';
import { morningReport } from './morning-report.js';
import { diagnose, discover } from './watchtower.js';

process.umask(0o077);
try {
  const [command, name = repository] = process.argv.slice(2);
  if (name !== repository) throw new GitHubError('denied');
  using store = new WatchStore();
  const github = () => new GitHubActions(name, new GitHubHttp(process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN));
  const result = command === 'discover' ? await discover(store, github())
    : command === 'diagnose' ? await diagnose(store, github(), () => groq(1024))
    : command === 'inspect' ? store.inspect()
    : command === 'morning' ? morningReport(store) : null;
  if (!result) throw new Error('Unknown command');
  console.log(JSON.stringify({ at: new Date().toISOString(), repository, command, result }));
} catch (error) {
  const reason = error instanceof GitHubError ? error.kind : 'operation_stopped';
  console.error(JSON.stringify({ reason, action: 'Check credentials, limits and local inspection state.' }));
  process.exitCode = 1;
}
