import assert from 'node:assert/strict';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hash } from '../src/fixture.js';
import { repository, repositoryId } from '../src/github-http.js';
import { planPublication, publishCandidate, type PublicationApproval, type Review } from '../src/publication.js';
import { assertion, attemptIdentity, blobs, source, workflow } from '../src/repair/task.js';
import { seed } from '../src/seeded.js';
import { stateDirectory } from '../src/state-path.js';

// Synthetic live-shaped verifier receipts; never use an actual transport or repair database.
export function sample(): Review {
  const content = readFileSync('test/data/seed/currency.ts.txt', 'utf8').replace('* 10;', '* 100;');
  const diff = `diff --git a/original/src/currency.ts b/candidate/src/currency.ts
index b8d2e97..8496151 100644
--- a/original/src/currency.ts
+++ b/candidate/src/currency.ts
@@ -1,4 +1,4 @@
 // Seeded demonstration defect: convert whole dollars to cents.
 export function toCents(dollars: number): number {
-  return dollars * 10;
+  return dollars * 100;
 }
`;
  return { diff, content, commitDate: '2026-12-17T10:01:01Z', base: seed.branch, draft: true,
    local: { candidateId: attemptIdentity('live').attemptId, sourceRevision: seed.sha, candidateRevision: null,
      simulated: false, status: 'passed', digest: hash(diff), sourceHash: hash(content), testBlob: blobs[assertion],
      compiled: true, originalPassed: true, protectedPathsIntact: true } };
}

export function synthetic(namespace: `test-${string}`, crash = '', review = sample()) {
  const root = stateDirectory(namespace);
  const effects = join(root, 'mock-requests');
  const writes = () => existsSync(effects) ? readFileSync(effects, 'utf8').trim().split('\n') : [];
  const plan = planPublication(review);
  const repo = { id: repositoryId, full_name: repository };
  const marker = { base: plan.parent, head: plan.sha, closed: false, wrongTree: false };
  const ref = (name: string, sha: string) => ({ ref: `refs/heads/${name}`, object: { type: 'commit', sha } });
  const person = { name: plan.name, email: plan.email, date: plan.commitDate };
  const commit = { sha: plan.sha, tree: { sha: plan.tree }, parents: [{ sha: plan.parent }],
    message: plan.message, author: person, committer: person };
  const blob = '849615193accf40351ba4fb7ab92348cd6ff7606';
  const tree = { sha: plan.tree, truncated: false, tree: [source, workflow, assertion].map(path => ({
    path, mode: '100644', type: 'blob', sha: path === source ? blob : blobs[path as keyof typeof blobs],
  })) };
  const send: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://github.invalid');
    assert.equal(init?.redirect, 'error');
    const prefix = `/repos/${repository}`;
    assert.ok(url.pathname.startsWith(prefix));
    const path = url.pathname.slice(prefix.length);
    const draft = { head: { ref: plan.branch, sha: marker.head, repo }, base: { ref: plan.base, sha: marker.base, repo },
      number: 4, state: marker.closed ? 'closed' : 'open', draft: true, merged_at: null, title: plan.title, body: plan.body };
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      const branch = ref(plan.branch, plan.sha);
      const posts = new Map<string, [unknown, unknown]>([
        ['/git/trees', [{ base_tree: plan.baseTree, tree: [{ path: source, type: 'blob', mode: '100644', content: review.content }] }, tree]],
        ['/git/commits', [{ tree: plan.tree, parents: [plan.parent], message: plan.message, author: person, committer: person }, commit]],
        ['/git/refs', [{ ref: branch.ref, sha: plan.sha }, branch]],
        ['/pulls', [{ base: plan.base, head: plan.branch, title: plan.title, body: plan.body, draft: true, maintainer_can_modify: false }, draft]],
      ]);
      const values = posts.get(path);
      assert.ok(values);
      assert.deepEqual(body, values[0]);
      if (crash === `before:${path}`) process.kill(process.pid, 'SIGKILL');
      appendFileSync(effects, `${path}\n`, { mode: 0o600 });
      if (crash === `after:${path}`) process.kill(process.pid, 'SIGKILL');
      return Response.json(values[1], { status: 201 });
    }
    assert.equal(init?.method, 'GET');
    const posted = writes();
    if (!path) return Response.json(repo);
    if (path === `/git/ref/heads/${plan.base}`) return Response.json(ref(plan.base, marker.base));
    if (path === `/git/commits/${plan.parent}`) return Response.json({ sha: plan.parent, tree: { sha: plan.baseTree } });
    if (path === `/git/trees/${plan.tree}` && posted.includes('/git/trees')) return Response.json(tree);
    if (path === `/git/blobs/${blob}`) return Response.json({ sha: blob, encoding: 'base64',
      content: Buffer.from(marker.wrongTree ? 'unexpected' : review.content).toString('base64') });
    if (path === `/git/commits/${plan.sha}` && posted.includes('/git/commits')) return Response.json(commit);
    if (path === `/git/ref/heads/${plan.branch}` && posted.includes('/git/refs')) return Response.json(ref(plan.branch, marker.head));
    if (path === '/pulls') {
      assert.equal(url.searchParams.get('state'), 'all');
      assert.equal(url.searchParams.get('head'), `${plan.name}:${plan.branch}`);
      return Response.json(posted.includes('/pulls') ? [draft] : []);
    }
    return new Response(null, { status: 404 });
  };
  const confirm = async (body: PublicationApproval) => ({ body, signature: 'synthetic' });
  return { writes, marker, root, plan, options: { namespace, review, transport: { contents: send, pulls: send }, confirm } };
}

if (import.meta.main) {
  const { options } = synthetic(process.argv[2] as `test-${string}`, process.argv[3]);
  await publishCandidate({ ...options, readers: {
    async ci() { if (process.argv[3] === 'evidence') process.kill(process.pid, 'SIGKILL'); throw new Error('unexpected'); },
    async sonar() { throw new Error('unexpected'); },
  } });
  process.exitCode = 1; // Every requested crash must actually terminate this process.
}
