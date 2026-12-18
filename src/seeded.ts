import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { GitHubHttp, repository } from './github-http.js';
import { GitHubActions } from './github.js';
import { WatchStore } from './watch-store.js';
import { diagnose, discover } from './watchtower.js';
import { groq } from './groq.js';
import { hash } from './fixture.js';

export const seed = {
  sha: '9fde94430f3e36207758b3e9e5d869bc6afd6564', runId: 50025877050, attempt: 1,
  branch: 'demo/seeded-currency', workflow: 457734781, job: 154210817266,
};

// Use existing gh authentication for exactly one GET. No token export and no
// raw log on the terminal. All other requests are standard public API reads.
const transport: typeof fetch = async (url, init) => {
  const endpoint = `repos/${repository}/actions/jobs/${seed.job}/logs`;
  if (String(url) !== `https://api.github.com/${endpoint}`) return fetch(url, init);
  // Never search a checkout-controlled PATH for an authenticated command.
  const locations = process.platform === 'darwin' ? ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'] : ['/usr/bin/gh', '/usr/local/bin/gh'];
  const cli = locations.find(path => existsSync(path));
  if (!cli) throw new Error('GitHub CLI not found in a supported installation directory');
  const data = execFileSync(cli, ['api', '--hostname', 'github.com', '--method', 'GET',
    '--allow-escape-sequences', endpoint], { timeout: 8000, maxBuffer: 131072, stdio: ['ignore', 'pipe', 'ignore'] });
  return new Response(data);
};

export class SeededActions extends GitHubActions {
  constructor() { super(repository, new GitHubHttp(undefined, transport)); }
  override async list() {
    const batch = await super.list();
    const runs = batch.runs.filter(run => run.workflow === seed.workflow && run.branch === hash(seed.branch));
    return { ...batch, runs };
  }
  async eligible(run: Parameters<GitHubActions['current']>[0]) {
    if (run.runId !== seed.runId || run.sha !== seed.sha || run.attempt !== seed.attempt ||
        run.workflow !== seed.workflow || run.branch !== hash(seed.branch) || !run.failed) return false;
    const batch = await this.list();
    // Only the single seeded run is authorized. A newer run on the same SHA
    // supersedes it too. Incomplete listings cannot prove this negative.
    return !batch.truncated && batch.runs.length === 1 && batch.runs[0]?.runId === run.runId &&
      batch.runs[0].attempt === run.attempt && batch.runs[0].sha === run.sha && batch.runs[0].failed &&
      await this.current(run);
  }
  override async collect(run: Parameters<GitHubActions['collect']>[0]) {
    if (run.sha !== seed.sha || run.runId !== seed.runId || run.attempt !== seed.attempt) return undefined;
    return super.collect(run);
  }
}

if (import.meta.main) {
  process.umask(0o077);
  using store = new WatchStore(Date.now, 'seeded-ci');
  const github = new SeededActions();
  const command = process.argv[2];
  if (command === 'discover') {
    const poll = await discover(store, github);
    const duplicate = await discover(store, github);
    const { incidents, events } = store.inspect();
    const incident = incidents.find(item => item.failure.runId === seed.runId);
    if (!incident || incident.failure.sha !== seed.sha || duplicate.due) throw new Error('Missing seed');
    console.log(JSON.stringify({ seeded: true, poll, duplicate, incident,
      commits: events.filter(e => e.kind === 'committed' && e.id === poll.epoch) }, null, 2));
  } else if (command === 'diagnose' && process.argv[3] === seed.sha) {
    const item = store.inspect().incidents[0];
    if (item?.failure.sha !== seed.sha || item.failure.runId !== seed.runId || item.failure.attempt !== 1) {
      throw new Error('Missing exact seed');
    }
    const result = await diagnose(store, github, () => groq(1024));
    console.log(JSON.stringify({ seeded: true, result,
      events: store.inspect().events.filter(e => e.id === item.id) }, null, 2));
  } else throw new Error('Unsupported seeded operation');
}
