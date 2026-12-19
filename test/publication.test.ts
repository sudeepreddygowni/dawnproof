import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, StatementSync, type SQLInputValue } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hash } from '../src/fixture.js';
import { planPublication, publishCandidate } from '../src/publication.js';
import { attemptIdentity } from '../src/repair/task.js';
import { sample, synthetic } from './publication-child.js';

const posts = ['/git/trees', '/git/commits', '/git/refs', '/pulls'];
function setup(t: TestContext, draft = true) {
  const instance = synthetic(`test-${randomUUID()}`, '', { ...sample(), draft });
  t.after(() => rmSync(instance.root, { force: true, recursive: true }));
  return instance;
}

test('only a non-simulated verified delta against the reviewed seed can enter a plan', () => {
  const input = sample();
  const plan = planPublication(input);
  assert.deepEqual(plan, planPublication(input));
  assert.match(plan.branch, /^dawnproof\/candidate-[0-9a-f]{24}$/);
  assert.match(plan.email, /@users\.noreply\.github\.com$/);
  assert.notEqual(plan.fingerprint, planPublication({ ...input, draft: false }).fingerprint);
  for (const local of [{ simulated: true }, { candidateId: attemptIdentity('fixture').attemptId },
    { candidateRevision: plan.sha }, { sourceRevision: 'a'.repeat(40) }, { testBlob: 'b'.repeat(40) },
    { compiled: false }, { originalPassed: false }, { protectedPathsIntact: false },
    { digest: hash('other') }, { sourceHash: hash('other') }]) {
    assert.throws(() => planPublication({ ...input, local: { ...input.local, ...local } }));
  }
  for (const change of [{ base: 'main' }, { diff: input.diff + '\n' }, { content: input.content + ' ' },
    { commitDate: 'invalid' }, { commitDate: '2099-01-01T00:00:00Z' }]) {
    assert.throws(() => planPublication({ ...input, ...change }));
  }
});

test('absent, expired, or different human decisions never issue POST; base is rechecked after approval', async t => {
  const { options, writes, marker } = setup(t);
  const { confirm, ...without } = options;
  assert.equal((await publishCandidate(without)).status, 'approval_required');
  for (const change of [{ challenge: 'old' }, { expiresAt: 0 }, { plan: planPublication({ ...options.review, draft: false }) }]) {
    const result = await publishCandidate({ ...options, confirm: request => confirm({ ...request, ...change }) });
    assert.equal(result.status, 'approval_required');
  }
  const stale = await publishCandidate({ ...options, confirm: async request => {
    marker.base = 'a'.repeat(40); return confirm(request);
  } });
  assert.equal(stale.status, 'quarantined');
  assert.deepEqual(writes(), []);
});

for (const interruption of ['expired', 'cancelled']) {
  test(`${interruption} immediately after publication intent: no POST or blind replay`, async t => {
    const { root, options, writes, plan } = setup(t);
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const run = StatementSync.prototype.run;
    let intents = 0;
    const mock = t.mock.method(StatementSync.prototype, 'run', function (this: StatementSync, ...args: SQLInputValue[]) {
      const result = Reflect.apply(run, this, args);
      if (this.sourceSQL.startsWith('INSERT INTO publication ')) {
        intents++;
        if (interruption === 'expired') t.mock.timers.tick(300_001);
        else writeFileSync(join(root, `cancel-${plan.candidateId}`), '', { flag: 'wx', mode: 0o600 });
      }
      return result;
    });
    const result = await publishCandidate(options);
    mock.mock.restore();
    assert.equal(intents, 1);
    assert.equal(result.status, 'quarantined');
    assert.equal((await publishCandidate(options)).status, 'quarantined');
    assert.deepEqual(writes(), []);
  });
}

test('branch-only approval sends no PR traffic and cannot be replayed to broaden scope', async t => {
  const { options, writes } = setup(t, false);
  const result = await publishCandidate({ ...options, transport: { contents: options.transport.contents } });
  assert.equal(result.status, 'published');
  assert.equal(result.synthetic, true);
  assert.equal(result.pr, null);
  assert.equal(result.evidence, null);
  await assert.rejects(publishCandidate({ ...options, review: { ...options.review, draft: true } }));
  assert.deepEqual(writes(), posts.slice(0, 3));
});

test('simultaneous publisher cannot enter the approval-to-effect gap', async t => {
  const { options, writes } = setup(t);
  const result = await publishCandidate({ ...options, confirm: async request => {
    await assert.rejects(publishCandidate(options), /locked/);
    assert.deepEqual(writes(), []);
    return options.confirm(request);
  } });
  assert.equal(result.status, 'published');
  assert.deepEqual(writes(), posts);
});

test('exact readback, no duplicate after restart or closed draft, moved head, changed content', async t => {
  const { options, marker, writes, plan } = setup(t);
  const first = await publishCandidate(options);
  assert.equal(first.status, 'published');
  assert.equal(first.pr, 4);
  assert.deepEqual(await publishCandidate(options), first);
  marker.closed = true;
  assert.equal((await publishCandidate(options)).status, 'quarantined');
  marker.closed = false;
  marker.head = plan.parent;
  assert.equal((await publishCandidate(options)).status, 'quarantined');
  marker.head = plan.sha;
  marker.wrongTree = true;
  assert.equal((await publishCandidate(options)).status, 'quarantined');
  assert.deepEqual(writes(), posts);
});

for (const crash of ['before:/git/refs', ...posts.map(path => `after:${path}`), 'evidence']) {
  test(`SIGKILL ${crash}: GET reconciliation, no repeated effect`, async t => {
    const { root, options, writes } = setup(t);
    const child = spawnSync(process.execPath, [fileURLToPath(new URL('./publication-child.js', import.meta.url)),
      options.namespace, crash], { timeout: 15_000, encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } });
    assert.equal(child.signal, 'SIGKILL', child.stderr);
    assert.equal(child.error, undefined);
    {
      using db = new DatabaseSync(join(root, 'publication.sqlite'));
      const pending = db.prepare('SELECT effect FROM publication WHERE receipt IS NULL').all();
      assert.equal(pending.length, crash === 'evidence' ? 0 : 1);
      if (crash === 'evidence') assert.ok(db.prepare('SELECT 1 FROM observation WHERE result IS NULL').get());
    }
    const prior = writes();
    const { confirm: _confirm, ...unapproved } = options;
    await publishCandidate(unapproved);
    assert.deepEqual(writes(), prior);
    const result = await publishCandidate(options);
    const absent = crash.startsWith('before:');
    assert.equal(result.status, absent ? 'quarantined' : 'published');
    assert.deepEqual(writes(), absent ? posts.slice(0, 2) : posts);
  });
}
