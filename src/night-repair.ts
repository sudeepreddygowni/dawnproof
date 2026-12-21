import { admitted, bindReservation, type LiveGrant } from './boundary.js';
import { hash } from './fixture.js';
import { repository } from './github-http.js';
import { collectCI } from './hosted-ci.js';
import type { Night, NightStore, Poll } from './night-state.js';
import { controlAttempt, replayEvidence } from './repair/cli.js';
import { runRepair } from './repair/engine.js';
import { buildTask, source, type RepairTask } from './repair/task.js';
import { seed } from './seeded.js';
import { verify, type Hosted, type Incident, type Local } from './verification.js';

export function seedIncident(task: RepairTask, at: number): Incident {
  return { key: task.attemptId, repository, source: 'github', revision: seed.sha,
    discoveredAt: new Date(at).toISOString(), reference: `historical:run:${seed.runId}:job:${seed.job}`,
    category: 'seeded_assertion', severity: null, scope: [source],
    eligibility: task.mode === 'fixture' ? 'fixture_only' : 'seed_review', state: 'blocked' };
}

export function currentSeed(receipt: Hosted, now: number) {
  const age = now - Date.parse(receipt.collectedAt);
  return age >= 0 && age <= 60_000 && receipt.source === 'github' && receipt.status === 'failed' &&
    receipt.reason === 'seeded_demonstration_failure' && receipt.seeded === true && receipt.branch === seed.branch &&
    receipt.workflowId === seed.workflow && receipt.workflowPath === '.github/workflows/seeded.yml' &&
    receipt.runId === seed.runId && receipt.attempt === seed.attempt && receipt.sha === seed.sha && receipt.headSha === seed.sha;
}

// Independent of main monitoring. The collector pins the job and failed step,
// rereads head and latest attempt, and uses only the scheduler's metered GETs.
export async function checkSeed(send: typeof fetch, store: NightStore, run: Night, now: () => number) {
  const receipt = await collectCI(seed.branch, seed.sha, send, seed.runId);
  if (receipt.retryAt !== undefined && receipt.retryAt > run.cooldown) {
    run.cooldown = receipt.retryAt;
    store.save(run, now(), 'api.cooldown', new Date(receipt.retryAt).toISOString());
  }
  return receipt;
}

type Result = Awaited<ReturnType<typeof runRepair>>;
function record(poll: Poll, entry: Incident, task: RepairTask, report: Result, at: number) {
  const detail = (kind: string) => report.events.findLast(e => e.kind === kind)?.detail;
  const before = detail('before'), after = detail('after'), patch = detail('patch'), receipt = detail('receipt');
  const simulated = task.mode === 'fixture';
  const usage = receipt?.usage;
  const passed = report.outcome === 'candidate_local_pass_remote_unverified' && report.simulated === simulated &&
    receipt?.simulated === simulated && receipt.ok === true && before?.test?.reproduced === true &&
    after?.regression?.passed === true && typeof patch?.diff === 'string' && hash(patch.diff) === patch.digest;
  const local: Local = { candidateId: task.attemptId, sourceRevision: task.sha, candidateRevision: null,
    simulated, status: passed ? 'passed' : 'failed', digest: patch?.digest ?? null,
    sourceHash: patch?.sourceHash ?? null, testBlob: after?.testBlob ?? null,
    compiled: after?.compile?.passed === true, originalPassed: after?.test?.passed === true,
    protectedPathsIntact: passed && before?.testBlob === after?.testBlob && patch?.sourceHash === after?.sourceHash };
  poll.verification = verify(local, task.branch, at);
  entry.state = poll.verification.phases.includes('local_passed') ? 'local_passed' :
    report.outcome === 'quarantined' ? 'quarantined' : report.outcome === 'blocked' ? 'blocked' : 'rejected';
  const durations = [after?.compile?.durationMs, after?.test?.durationMs, after?.regression?.durationMs];
  poll.repair = { incident: entry.key, outcome: report.outcome, simulated, supervisorId: receipt?.supervisorId ?? null,
    feedback: report.feedback, planDigest: receipt?.planDigest ?? null,
    checkMs: durations.every(ms => Number.isSafeInteger(ms) && ms >= 0) ? durations.reduce((a, b) => a + b, 0) : null,
    durationMs: receipt?.durationMs ?? null, patch: entry.state === 'local_passed' ? patch.diff : null,
    checkpoints: report.events.filter(e => e.kind === 'checkpoint').length,
    resumed: report.events.filter(e => e.kind === 'resume').length, workerStarted: !!detail('worker.started'),
    reproduced: before?.test?.reproduced === true, regression: after?.regression?.passed ?? null,
    cases: after?.regression?.cases ?? null,
    worker: { classification: receipt?.classification ?? 'unconfirmed', session: receipt?.session ?? usage?.sessionId ?? null,
      provider: receipt?.provider ?? null, model: receipt?.effectiveModel ?? null, exit: receipt?.exit ?? null,
      started: receipt?.startedAt ?? null, ended: receipt?.endedAt ?? null, modelSteps: receipt?.modelSteps ?? null,
      requests: usage?.providerCalls ?? null, inputTokens: usage?.inputTokens ?? null, outputTokens: usage?.outputTokens ?? null,
      estimatedUsdMicros: usage?.estimatedUsdMicros ?? null, subscriptionCoveredUsdMicros: usage?.subscriptionCoveredUsdMicros ?? null } };
}

export async function scheduledRepair(store: NightStore, run: Night, poll: Poll, signal: AbortSignal,
  now: () => number, send: typeof fetch, grant?: LiveGrant) {
  const { mode, limits } = run.config;
  const save = (kind: string) => store.save(run, now(), kind, poll.epoch);
  if (run.polls.some(p => p.repair)) return;
  if (mode !== 'fixture' && mode !== 'live') {
    if (run.incidents.some(item => item.state === 'blocked')) save('repair.blocked');
    return;
  }
  const evidence = replayEvidence();
  const task = buildTask(evidence, mode);
  const entry = run.incidents.find(item => item.key === task.attemptId);
  if (!entry) { if (mode === 'live') save('repair.blocked'); return; }
  if (mode === 'fixture') {
    if (!run.used.repairs) {
      if (!limits.repairs) { save('budget.repairs'); return; }
      run.used.repairs++;
      save('fixture.reserved');
    }
    const result = await runRepair({ task, evidence, namespace: run.fixtureNamespace, fresh: async () => true, signal });
    record(poll, entry, task, result, now());
    save('fixture.receipt');
    return;
  }
  // A restart cannot reissue a capability. Reconcile a committed result only;
  // missing, unfinished and conflicting evidence require operator review.
  if (run.used.repairs || poll.reservation) {
    entry.state = 'quarantined';
    if (store.namespace === 'night' && poll.reservation?.attempt === task.attemptId) {
      try {
        const prior = controlAttempt('reconcile', task.attemptId);
        if ('events' in prior && prior.outcome !== 'pending' && prior.events.some(e => e.kind === 'launch.claimed' &&
            e.detail.authorizationRef === poll.reservation?.authorizationRef)) record(poll, entry, task, prior, now());
      } catch { /* Never relaunch to repair an incomplete receipt. */ }
    }
    save(poll.repair ? 'repair.reconciled' : 'repair.ambiguous');
    return;
  }
  if (!grant || store.namespace !== 'night' || !admitted(grant, run.config, task) || !poll.seedCheck ||
      !currentSeed(poll.seedCheck, now()) || entry.state !== 'blocked' || entry.eligibility !== 'seed_review' ||
      run.used.modelRequests + task.maxRequests > limits.modelRequests || limits.repairs !== 1 || signal.aborted) {
    save('repair.blocked');
    return;
  }
  run.used.repairs++;
  run.used.modelRequests += task.maxRequests;
  poll.reservation = { attempt: task.attemptId, authorizationRef: grant.authorizationRef, deadlineMs: grant.deadlineMs };
  save('repair.reserved');
  bindReservation(grant, store, run.config.id, poll.epoch, task);
  const fresh = async () => !signal.aborted && now() < grant.deadlineMs &&
    currentSeed(await checkSeed(send, store, run, now), now());
  const result = await runRepair({ namespace: 'repair', task, evidence, fresh, signal, grant });
  const claim = result.events.find(e => e.kind === 'launch.claimed');
  if (claim && (claim.detail.authorizationRef !== grant.authorizationRef || claim.detail.deadlineMs !== grant.deadlineMs)) {
    entry.state = 'quarantined';
    save('repair.ambiguous');
    return;
  }
  record(poll, entry, task, result, now());
  save('repair.receipt');
}
