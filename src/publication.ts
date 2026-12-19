import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { verifyOperator, type Signed } from './boundary.js';
import { hash } from './fixture.js';
import { repository, repositoryId } from './github-http.js';
import { collectCI } from './hosted-ci.js';
import { reconcileRepair } from './repair/engine.js';
import { Ledger } from './repair/ledger.js';
import { assertion, attemptIdentity, blobs, reviewedSha256, source, taskDigest } from './repair/task.js';
import type { Workspace } from './repair/workspace.js';
import { seed } from './seeded.js';
import { emptyPublicationSchema, stateDirectory } from './state-path.js';
import { verify, type Local } from './verification.js';
import { candidateReaders, collectCandidate, type CandidateReaders } from './candidate.js';
import { publicationGitHub, type PublicationTransport } from './publication-github.js';

// These are independent review pins, not defaults supplied by the worker. The
// canonical git diff --no-index is the one hashed by Workspace.patch().
const patch = '120cfea84d79b236dfa385205bcf1f6e9321da87044cdf0a116e1e2dca65a1b4';
const code = 'dcc8581e76b01eeacbd36b36cb96a3a28e10e9d9699c41c23a57edb4651aab06';
const baseTree = '20d27cd67d4b23b912457ef34597620f1472b374';
const tree = '1a0579713de2e33ec126ba3c8ecc4af7b7cff649';
const message = 'Correct the seeded currency conversion (demonstration only)';
const email = '316568618+sudeepreddygowni@users.noreply.github.com';

export type Review = {
  local: Local; diff: string; content: string; base: string; commitDate: string; draft: boolean;
};

function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw new Error('Publication scope mismatch');
}

// Hash only. No writable index, object database, local commit, checkout or hooks.
function commitId(date: string) {
  const person = `sudeepreddygowni <${email}> ${Date.parse(date) / 1000} +0000`;
  const input = `tree ${tree}\nparent ${seed.sha}\nauthor ${person}\ncommitter ${person}\n\n${message}\n`;
  return execFileSync('/usr/bin/git', ['hash-object', '--no-filters', '-t', 'commit', '--stdin'], {
    cwd: '/', env: { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }, input,
    encoding: 'utf8', timeout: 3000, maxBuffer: 1024, stdio: ['pipe', 'pipe', 'ignore'],
  }).trim();
}

export function planPublication({ local, base, commitDate, diff, content, draft }: Review) {
  requireMatch(verify(local, base, Date.now()).state === 'human_review' && local.simulated === false &&
    local.candidateRevision === null && local.candidateId === attemptIdentity('live').attemptId &&
    base === seed.branch && local.sourceRevision === seed.sha && local.testBlob === blobs[assertion] &&
    local.digest === patch && local.sourceHash === code && typeof draft === 'boolean' &&
    typeof diff === 'string' && diff.length < 2048 && hash(diff) === patch &&
    typeof content === 'string' && content.length < 2048 && hash(content) === code);
  requireMatch(typeof commitDate === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(commitDate) &&
    Number.isFinite(Date.parse(commitDate)) && new Date(commitDate).toISOString() === commitDate.replace('Z', '.000Z') &&
    Date.parse(commitDate) <= Date.now() && Date.parse(commitDate) >= Date.parse('2026-12-17T09:56:12Z'));
  const candidateId = local.candidateId;
  const branch = `dawnproof/candidate-${hash(`${repositoryId}:${seed.sha}:${candidateId}:${patch}`).slice(0, 24)}`;
  const scope = {
    repository, repositoryId, seeded: true, candidateId, base, parent: seed.sha, baseTree, tree,
    path: source, patch, code, testBlob: blobs[assertion], branch, sha: commitId(commitDate),
    message: `${message}\n`, name: 'sudeepreddygowni', email, commitDate, draft,
    title: `[Seeded demonstration] ${message}`,
    body: `Local checks passed. Remote verification pending. Human review only; do not merge.\n\nPatch: ${patch}`,
  };
  return Object.freeze({ ...scope, fingerprint: hash(JSON.stringify(scope)) });
}
export type PublicationPlan = ReturnType<typeof planPublication>;

// Production also requires the independent live repair ledger. A caller cannot
// promote a fixture just by flipping simulated, or replay a stored authorization.
function requireLive(plan: PublicationPlan, root: string) {
  requireMatch(process.platform === 'linux' && process.env.DAWNPROOF_STATE_ROOT && stateDirectory('repair') === root &&
    existsSync(join(root, 'repairs.sqlite')) && !existsSync(join(root, `cancel-${plan.candidateId}`)));
  using ledger = new Ledger('repair', plan.candidateId);
  type Checks = ReturnType<Workspace['check']>;
  const receipt = ledger.last<{ ok: boolean; simulated: boolean; sourceHash: string; taskDigest: string }>('receipt');
  const change = ledger.last<ReturnType<Workspace['patch']>>('patch');
  const before = ledger.last<Checks>('before'), after = ledger.last<Checks>('after');
  requireMatch(ledger.task.version === 2 && ledger.task.sha === plan.parent && ledger.task.branch === plan.base &&
    ledger.last('terminal') && reconcileRepair(ledger)?.outcome === 'candidate_local_pass_remote_unverified' && receipt?.ok === true &&
    receipt.simulated === false && receipt.sourceHash === code && receipt.taskDigest === taskDigest(ledger.task) &&
    change?.digest === patch && hash(change.diff) === patch && change.sourceHash === code &&
    before?.sourceHash === reviewedSha256[source] && before.test.reproduced && before.compile.passed &&
    after?.sourceHash === code && after.testBlob === plan.testBlob && before.testBlob === after.testBlob &&
    after.testHash === reviewedSha256[assertion] && before.testHash === after.testHash &&
    after.compile.passed && after.test.passed && after.regression?.passed && after.regression.cases === 6);
}

export type PublicationApproval = Readonly<{
  schema: 'dawnproof.publication.v1'; plan: PublicationPlan; challenge: string; expiresAt: number;
}>;
export type PublicationOptions = {
  review: Review;
  confirm?: (request: PublicationApproval) => Promise<Signed<PublicationApproval> | null>;
} & ({ namespace: `test-${string}`; transport: PublicationTransport; readers?: CandidateReaders } |
  { namespace?: never; credentials: { contents: () => string; pulls?: () => string }; collect?: boolean });

function authenticated(credential: () => string): typeof fetch {
  return (url, init) => {
    const token = credential();
    requireMatch(typeof token === 'string' && /^[A-Za-z0-9_]{20,255}$/.test(token));
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return fetch(url, { ...init, headers });
  };
}

type Effect = 'tree' | 'commit' | 'branch' | 'draft';

function initialize(db: DatabaseSync) {
  db.exec(`PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE; PRAGMA locking_mode=EXCLUSIVE;
    BEGIN EXCLUSIVE;
    ${emptyPublicationSchema.replaceAll('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS ')}
    COMMIT;`);
}

// No queued writer: a second process cannot overlap the inspection/request gap.
// Intent and receipt are separate FULL-synchronous autocommits; never hold a
// transaction across HTTP. An interrupted intent can ONLY be resolved by GET.
export async function publishCandidate(options: PublicationOptions) {
  const review = structuredClone(options.review);
  const plan = planPublication(review);
  const synthetic = options.namespace !== undefined;
  const namespace = options.namespace ?? 'repair';
  requireMatch(!synthetic || namespace.startsWith('test-'));
  const root = stateDirectory(namespace);
  if (!synthetic) requireLive(plan, root);
  const transport = synthetic ? options.transport : { contents: authenticated(options.credentials.contents),
    ...(options.credentials.pulls && plan.draft ? { pulls: authenticated(options.credentials.pulls) } : {}) };
  const readers = synthetic ? options.readers : options.collect ? candidateReaders(fetch, fetch) : null;
  const remote = publicationGitHub(plan, review.content, transport, synthetic);
  using db = new DatabaseSync(join(root, 'publication.sqlite'));
  initialize(db);
  const key = plan.candidateId;
  const scope = JSON.stringify(plan);
  requireMatch(!db.prepare('SELECT 1 FROM publication WHERE candidate=? AND plan<>?').get(key, scope));
  const effects: Effect[] = ['tree', 'commit', 'branch'];
  if (plan.draft) effects.push('draft');
  let approval: PublicationApproval | null = null;
  let authorization: string | null = null;
  let pr: number | null = null;
  const result = { synthetic, plan };
  for (const effect of effects) {
    const prior = db.prepare('SELECT receipt FROM publication WHERE candidate=? AND effect=?').get(key, effect);
    try {
      await remote.base();
      let found = await remote.inspect(effect);
      if (prior && (!found || (prior.receipt !== null && found !== prior.receipt))) {
        return { ...result, status: 'quarantined' as const, effect };
      }
      if (!prior) {
        // Content-addressed immutable objects may already exist. Ref and PR
        // ownership, in contrast, must never be inferred from a matching name.
        if (found && (effect === 'branch' || effect === 'draft')) return { ...result, status: 'conflict' as const, effect };
        if (!found) {
          if (!approval) {
            const request: PublicationApproval = Object.freeze({ schema: 'dawnproof.publication.v1', plan,
              challenge: randomUUID(), expiresAt: Date.now() + 300_000 });
            const packet = structuredClone(await options.confirm?.(request) ?? null);
            if (!packet || JSON.stringify(packet.body) !== JSON.stringify(request) ||
                !(synthetic ? packet.signature === 'synthetic' : verifyOperator(packet))) {
              return { ...result, status: 'approval_required' as const, effect };
            }
            approval = request;
            authorization = hash(JSON.stringify(packet));
          }
          if (!synthetic) {
            const current = await collectCI(plan.base, plan.parent, fetch, seed.runId);
            requireMatch(current.seeded === true && current.status === 'failed' && current.attempt === seed.attempt);
          }
          await remote.before(effect);
          if (!synthetic) requireLive(plan, root);
          if (approval.expiresAt <= Date.now()) return { ...result, status: 'approval_required' as const, effect };
        }
        db.prepare('INSERT INTO publication VALUES(?,?,?,?,?,?)').run(key, effect, scope, Date.now(), found ? null : authorization, found);
        if (!found) {
          // FULL sync or host suspension can outlive an approval. Keep the
          // committed intent for read-only reconciliation; never POST on expiry.
          requireMatch(approval && !existsSync(join(root, `cancel-${key}`)) && Date.now() < approval.expiresAt);
          const response = await remote.create(effect);
          found = await remote.inspect(effect);
          requireMatch(found && found === response);
        }
      }
      if (prior?.receipt == null) db.prepare('UPDATE publication SET receipt=? WHERE candidate=? AND effect=?')
        .run(found, key, effect);
      if (effect === 'draft') pr = Number(found);
    } catch {
      return { ...result, status: 'quarantined' as const, effect };
    }
  }
  const row = db.prepare('INSERT INTO observation VALUES(?,?,NULL)').run(scope, Date.now());
  try {
    const evidence = readers ? await collectCandidate(plan, review.local, readers) : null;
    await remote.base();
    requireMatch(await remote.inspect('branch') === plan.sha && (!pr || await remote.inspect('draft') === String(pr)));
    const summary = evidence && { state: evidence.state, verifiedAt: evidence.verifiedAt, run: evidence.ciRun,
      attempt: evidence.ci.attempt, analysis: evidence.analysis };
    db.prepare('UPDATE observation SET result=? WHERE rowid=?').run(JSON.stringify({ pr, summary }), row.lastInsertRowid);
    return { ...result, status: 'published' as const, pr, evidence };
  } catch {
    return { ...result, status: 'quarantined' as const, effect: 'evidence' as const };
  }
}
