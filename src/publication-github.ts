import { hash } from './fixture.js';
import { githubRetryAt, repository, repositoryId } from './github-http.js';
import { seed } from './seeded.js';
import { assertion, blobs, source, workflow } from './repair/task.js';
import type { PublicationPlan } from './publication.js';

// Trusted host supplies repository-scoped transports, not ambient credentials.
// The optional PR capability is never used for a branch-only publication.
export type PublicationTransport = { contents: typeof fetch; pulls?: typeof fetch };
type Effect = 'tree' | 'commit' | 'branch' | 'draft';
type Row = Record<string, unknown>;
function check(ok: unknown): asserts ok { if (!ok) throw new Error('Unconfirmed GitHub publication'); }
function row(value: unknown): Row {
  check(value && typeof value === 'object' && !Array.isArray(value));
  return value as Row;
}
function sameRepository(value: unknown) {
  check(row(value).id === repositoryId && row(value).full_name === repository);
}

async function decode(response: Response) {
  const reader = response.body?.getReader();
  check(reader);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    bytes += next.value.length;
    if (bytes > 256_000) { void reader.cancel().catch(() => {}); throw new Error('Response limit'); }
    chunks.push(next.value);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) as unknown;
}

// Internal adapter. No arbitrary routes, hosted dispatch, ref update/delete,
// PATCH, merge, redirects or automatic retries (including transient errors).
export function publicationGitHub(plan: PublicationPlan, content: string, transport: PublicationTransport, synthetic: boolean) {
  const { contents, pulls } = transport;
  check((!plan.draft || pulls) && plan.base === seed.branch && plan.parent === seed.sha &&
    /^dawnproof\/candidate-[0-9a-f]{24}$/.test(plan.branch) && hash(content) === plan.code);
  const host = synthetic ? 'https://github.invalid' : 'https://api.github.com';
  const origin = `${host}/repos/${repository}`;
  const ref = `refs/heads/${plan.branch}`;
  const author = { name: plan.name, email: plan.email, date: plan.commitDate };
  let budget = 60;
  async function request(path: string, body?: object, absent = false) {
    const send = path.startsWith('/pulls') ? pulls : contents;
    check(send && --budget >= 0 && !path.includes('..') && !path.includes('#'));
    const response = await send(origin + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
      headers: { accept: 'application/vnd.github+json', 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    check(!response.redirected && !response.headers.has('content-range') && !response.headers.has('link') &&
      githubRetryAt(response, Date.now()) === undefined);
    if (absent && !body && response.status === 404) { await response.body?.cancel(); return null; }
    check(response.status === (body ? 201 : 200));
    const result = await decode(response);
    check(result !== null);
    return result;
  }
  function branch(raw: unknown, name: string, sha: string) {
    const target = row(row(raw).object);
    check(row(raw).ref === `refs/heads/${name}` && target.type === 'commit' && target.sha === sha);
    return sha;
  }
  async function base() {
    sameRepository(await request(''));
    branch(await request(`/git/ref/heads/${plan.base}`), plan.base, plan.parent);
    const commit = row(await request(`/git/commits/${plan.parent}`));
    check(commit.sha === plan.parent && row(commit.tree).sha === plan.baseTree);
  }
  function draft(raw: unknown) {
    const pr = row(raw), head = row(pr.head), base = row(pr.base);
    sameRepository(head.repo);
    sameRepository(base.repo);
    check(pr.draft === true && pr.state === 'open' && pr.merged_at === null && pr.title === plan.title &&
      pr.body === plan.body && head.ref === plan.branch && head.sha === plan.sha && base.ref === plan.base &&
      base.sha === plan.parent && typeof pr.number === 'number' && Number.isSafeInteger(pr.number) && pr.number > 0);
    return String(pr.number);
  }
  async function tree(raw: unknown) {
    const data = row(raw);
    check(data.sha === plan.tree && data.truncated === false && Array.isArray(data.tree));
    const files = data.tree.map(row).filter(file => file.type !== 'tree');
    check(files.length === 3);
    for (const path of [assertion, workflow, source] as const) {
      const file = files.find(file => file.path === path);
      check(file && file.mode === '100644' && file.type === 'blob');
      if (path !== source) check(file.sha === blobs[path]);
      else {
        check(file.sha === '849615193accf40351ba4fb7ab92348cd6ff7606');
        const blob = row(await request(`/git/blobs/${file.sha}`));
        check(blob.sha === file.sha && blob.encoding === 'base64' && typeof blob.content === 'string' &&
          blob.content.replaceAll('\n', '') === Buffer.from(content).toString('base64'));
      }
    }
    return plan.tree;
  }
  function commit(raw: unknown) {
    const data = row(raw);
    check(data.sha === plan.sha && row(data.tree).sha === plan.tree && data.message === plan.message &&
      Array.isArray(data.parents) && data.parents.length === 1 && row(data.parents[0]).sha === plan.parent);
    for (const person of [row(data.author), row(data.committer)]) {
      check(person.name === author.name && person.email === author.email && person.date === author.date);
    }
    return plan.sha;
  }
  async function inspect(effect: Effect) {
    if (effect === 'draft') {
      check(plan.draft);
      const query = new URLSearchParams({ state: 'all', head: `${plan.name}:${plan.branch}`, per_page: '2' });
      const rows = await request(`/pulls?${query}`);
      check(Array.isArray(rows) && rows.length <= 1);
      return rows.length ? draft(rows[0]) : null;
    }
    const paths = { tree: `/git/trees/${plan.tree}?recursive=1`, commit: `/git/commits/${plan.sha}`,
      branch: `/git/ref/heads/${plan.branch}` };
    const raw = await request(paths[effect], undefined, true);
    if (!raw) return null;
    if (effect === 'tree') return tree(raw);
    return effect === 'commit' ? commit(raw) : branch(raw, plan.branch, plan.sha);
  }
  async function before(effect: Effect) {
    await base();
    check(await inspect('branch') === (effect === 'draft' ? plan.sha : null));
    if (plan.draft) check(await inspect('draft') === null);
  }
  async function create(effect: Effect) {
    if (effect === 'tree') {
      const result = row(await request('/git/trees', { base_tree: plan.baseTree,
        tree: [{ path: source, type: 'blob', mode: '100644', content }] }));
      check(result.sha === plan.tree);
      return plan.tree;
    }
    if (effect === 'commit') return commit(await request('/git/commits', {
      tree: plan.tree, parents: [plan.parent], message: plan.message, author, committer: author,
    }));
    if (effect === 'branch') return branch(await request('/git/refs', { ref, sha: plan.sha }), plan.branch, plan.sha);
    check(plan.draft);
    return draft(await request('/pulls', { base: plan.base, head: plan.branch, title: plan.title,
      body: plan.body, draft: true, maintainer_can_modify: false }));
  }
  return { base, inspect, before, create };
}
