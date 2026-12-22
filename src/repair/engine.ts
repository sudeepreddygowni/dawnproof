import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import type { LiveGrant } from '../boundary.js';
import { hash } from '../fixture.js';
import { receiptTime } from '../sonar.js';
import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, SqliteOmegaDurableTaskJournalStore,
  ToolRegistry, defineWorkflow, inputStep, outputStep, toolStep, workflowGraphFingerprint,
} from '@future-agi/omega-core';
import { tool } from '@future-agi/omega-sdk';
import { Ledger, type Outcome } from './ledger.js';
import { planRepair } from './plan.js';
import { assertion, blobs, reviewedSha256, source, taskDigest, validateTask, type Evidence, type RepairTask } from './task.js';
import { admitWorker, firstLight, supervise, usageConfirmed, type Control } from './worker.js';
import { Workspace } from './workspace.js';

export type EngineOptions = {
  namespace: string; task: RepairTask; evidence: Evidence; fresh: () => Promise<boolean>;
  signal?: AbortSignal; scenario?: Control['scenario']; progress?: (stage: string) => void;
  grant?: LiveGrant;
};

const pass = 'candidate_local_pass_remote_unverified';
type Receipt = Awaited<ReturnType<typeof supervise>> & { sourceHash: string | null; taskDigest: string; planDigest?: string };
type Claim = { session: string; taskDigest: string; deadlineMs: number | null; authorizationRef: string | null;
  executionLimits: typeof firstLight; plan?: ReturnType<typeof planRepair> };
type Checks = ReturnType<Workspace['check']>;

function passed(check: Checks['compile'] | null, command: string) {
  return check?.command === command && check.passed === true && check.exit === 0 && check.reproduced === false &&
    check.summary === 'passed' && Number.isSafeInteger(check.durationMs) && check.durationMs >= 0;
}

function reproduced(before: Checks | undefined) {
  return before?.sourceHash === reviewedSha256[source] && before.testHash === reviewedSha256[assertion] &&
    before.testBlob === blobs[assertion] && passed(before.compile, 'strict-compile') && before.regression === null &&
    before.test?.command === 'currency-assertions' && before.test.passed === false &&
    before.test.reproduced === true && before.test.exit === 1 &&
    before.test.summary === 'ERR_ASSERTION: three dollars must be 300 cents; 30 !== 300';
}

function verified(checks: Checks | undefined) {
  return checks?.testBlob === blobs[assertion] && checks.testHash === reviewedSha256[assertion] &&
    passed(checks.compile, 'strict-compile') && passed(checks.test, 'currency-assertions') &&
    checks.regression?.cases === 6 && passed(checks.regression, 'currency-boundaries');
}

function validReceipt(ledger: Ledger, task: RepairTask) {
  const claim = ledger.last<Claim>('launch.claimed');
  const receipt = ledger.last<Receipt>('receipt');
  const start = receiptTime(receipt?.startedAt), end = receiptTime(receipt?.endedAt);
  if (!claim || !receipt || receipt.ok !== true || receipt.classification !== 'success' || receipt.exit !== 0 ||
      !('provider' in receipt) || receipt.status !== 'candidate' || receipt.uncertainty !== 'local_checks_required' ||
      !(end >= start) || end - start > task.timeoutMs ||
      receipt.permissionDenied !== false || !receipt.sourceHash || claim.taskDigest !== taskDigest(task) ||
      claim.session !== task.attemptId.slice(0, 32) || receipt.taskDigest !== claim.taskDigest ||
      !receipt.supervisorId || receipt.supervisorId !== ledger.last<{ id: string }>('worker.started')?.id ||
      receipt.simulated !== (task.mode === 'fixture')) return false;
  if (!isDeepStrictEqual(claim.executionLimits, firstLight) || !/^[a-f0-9]{64}$/.test(receipt.sourceHash) ||
      receipt.durationMs === null || !Number.isFinite(receipt.durationMs) || receipt.durationMs < 0 ||
      receipt.durationMs > task.timeoutMs) return false;
  // Historical v2 receipts predate this projection. Never accept a half-bound or
  // caller-supplied plan, even if its digest is internally consistent.
  if (claim.plan !== undefined || receipt.planDigest !== undefined) {
    const plan = planRepair(task);
    if (!isDeepStrictEqual(claim.plan, plan) || receipt.planDigest !== hash(JSON.stringify(plan))) return false;
  }
  if (task.mode === 'fixture') return receipt.session === claim.session && receipt.modelSteps === 0 && receipt.usage === null &&
    receipt.provider === null && receipt.effectiveModel === null && claim.authorizationRef === null && claim.deadlineMs === null;
  const { usage } = receipt;
  return !!claim.authorizationRef && /^[a-f0-9]{64}$/.test(claim.authorizationRef) &&
    !!claim.deadlineMs && Number.isSafeInteger(claim.deadlineMs) && end < claim.deadlineMs &&
    start >= claim.deadlineMs - task.timeoutMs &&
    receipt.provider === 'openai_codex' && receipt.effectiveModel === 'gpt-6.3-astra' &&
    usage?.sessionId === receipt.session && usageConfirmed(usage, receipt.modelSteps);
}

function candidateMatches(ledger: Ledger, task: RepairTask, workspace: Workspace) {
  if (!validReceipt(ledger, task)) return false;
  try {
    const expected = workspace.expectedPatch();
    const receipt = ledger.last<Receipt>('receipt');
    if (receipt?.sourceHash !== expected.sourceHash) return false;
    // A recovered checkpoint may repeat read-only observations, never a writer.
    // Check the entire ordered chain, not just the last value of each kind.
    const chain = ['task', 'before', 'launch.claimed', 'worker.started', 'receipt', 'patch', 'after', 'terminal'];
    let previous = -1;
    for (const { kind, detail, at } of ledger.report().events) {
      const index = chain.indexOf(kind);
      if (index < 0) continue;
      if (index !== previous + 1 && !(index === previous && ['before', 'patch', 'after'].includes(kind))) return false;
      if (kind === 'before' && !reproduced(detail)) return false;
      if (kind === 'launch.claimed' && !(receiptTime(at) <= receiptTime(receipt.startedAt))) return false;
      if (kind === 'receipt' && !(receiptTime(receipt.endedAt) <= receiptTime(at))) return false;
      if (kind === 'patch' && !isDeepStrictEqual(detail, expected)) return false;
      if (kind === 'after' && (!verified(detail) || detail.sourceHash !== expected.sourceHash)) return false;
      previous = index;
    }
    return previous >= chain.indexOf('after');
  } catch { return false; }
}

// Reconciliation by either scheduler or CLI preserves the historical terminal
// event without presenting altered bytes as a currently verified candidate.
export function reconcileRepair(ledger: Ledger) {
  const recovered = ledger.reconcile();
  const { task } = ledger;
  if (recovered?.outcome === pass && task.version === 2 &&
      !candidateMatches(ledger, task, new Workspace(ledger.root, task))) {
    return ledger.report('policy_rejected');
  }
  return recovered;
}

export async function runRepair(options: EngineOptions) {
  const { namespace, evidence, fresh, progress } = options;
  const task = validateTask(options.task, evidence, namespace === 'repair' ? 'live' : 'fixture');
  using ledger = new Ledger(namespace, task);
  // Ambiguous writers are quarantined without even starting a session lookup.
  const recovered = reconcileRepair(ledger);
  if (recovered) return recovered;
  if (ledger.last('receipt') && !validReceipt(ledger, task)) return ledger.finish('quarantined');
  await using admitted = task.mode === 'live' ? admitWorker(task, options.grant) : null;
  const previous = ledger.last<Claim>('launch.claimed');
  if (task.mode === 'live' && (!admitted || options.scenario !== undefined ||
      (previous && (previous.authorizationRef !== admitted.authorizationRef || previous.deadlineMs !== admitted.deadlineMs)))) {
    ledger.add('blocked.isolation_or_approval');
    return ledger.report('blocked');
  }
  const workspace = new Workspace(ledger.root, task);
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, ...(options.signal ? [options.signal] : [])]);
  const cancelled = () => signal.aborted || (admitted !== null && Date.now() >= admitted.deadlineMs) ||
    existsSync(join(ledger.root, `cancel-${task.attemptId}`));
  const journal = await SqliteOmegaDurableTaskJournalStore.open(join(ledger.root, 'tools.sqlite'));
  const tools = new ToolRegistry();
  let failure: Outcome = 'blocked';
  const stop = (reason: Outcome): never => { failure = reason; throw new Error(reason); };
  const eligible = async () => {
    if (cancelled()) stop('blocked');
    if (await fresh() !== true) stop('stale');
    if (cancelled()) stop('blocked');
  };
  const steps: Record<string, () => Promise<void>> = {
    async policy() {
      await eligible();
      validateTask(task, evidence, task.mode);
      ledger.add('policy.accepted', { sha: task.sha, diagnosisId: task.diagnosisId, taskDigest: taskDigest(task) });
    },
    async prepare() {
      if (!ledger.last('prepared')) {
        if (ledger.last('preparing') || existsSync(workspace.root)) stop('quarantined');
        ledger.add('preparing');
        workspace.create();
        progress?.('created');
        ledger.add('prepared', { workspace: task.attemptId });
      }
      workspace.inspect();
    },
    async reproduce() {
      const before = workspace.check(false);
      ledger.add('before', before);
      if (!reproduced(before)) stop('reproduction_failed');
    },
    async worker() {
      if (validReceipt(ledger, task)) return;
      if (ledger.last('launch.claimed') || ledger.last('receipt')) stop('quarantined');
      progress?.('before-launch');
      await eligible();
      validateTask(task, evidence, task.mode);
      workspace.inspect();
      if (!reproduced(ledger.last<Checks>('before'))) stop('reproduction_failed');
      const plan = planRepair(task);
      ledger.add('launch.claimed', { session: task.attemptId.slice(0, 32), taskDigest: taskDigest(task), plan,
        authorizationRef: admitted?.authorizationRef ?? null, deadlineMs: admitted?.deadlineMs ?? null,
        executionLimits: firstLight });
      failure = 'quarantined';
      progress?.('claimed');
      if (cancelled()) stop('blocked');
      workspace.inspect();
      const control: Control = { signal, started: id => ledger.add('worker.started', { id }),
        ...(progress ? { progress } : {}), ...(options.scenario ? { scenario: options.scenario } : {}) };
      const receipt = admitted ? await admitted.run(workspace.work, control) : await supervise(task, workspace.work, control);
      // Capture the candidate bytes with the receipt before a crash can expose
      // a gap where a later substitution could be credited to this worker.
      const sourceHash = receipt.ok ? hash(workspace.inspect(true)) : null;
      ledger.add('receipt', { ...receipt, taskDigest: taskDigest(task), planDigest: hash(JSON.stringify(plan)), sourceHash });
      progress?.('receipt');
      if (!receipt.ok) stop('repair_failed');
      failure = 'blocked';
    },
    async collect() {
      await eligible();
      failure = 'policy_rejected';
      const patch = workspace.patch();
      if (!validReceipt(ledger, task) || patch.sourceHash !== ledger.last<Receipt>('receipt')?.sourceHash) stop('policy_rejected');
      ledger.add('patch', patch);
      progress?.('collected');
      failure = 'blocked';
    },
    async verify() {
      progress?.('verification');
      failure = 'verification_failed';
      const patch = ledger.last<ReturnType<Workspace['patch']>>('patch');
      if (!patch) return stop('policy_rejected');
      const prior = ledger.last<Checks>('after');
      const after = prior ?? workspace.check(patch.sourceHash);
      if (!prior) {
        ledger.add('after', after);
        progress?.('checks-recorded');
      }
      if (!verified(after)) stop('verification_failed');
      progress?.('verified');
      failure = 'blocked';
    },
  };
  const timer = setInterval(() => { if (cancelled()) controller.abort(); }, 100);
  try {
    const graph = Object.entries(steps).map(([name, action]) => {
      tools.register(tool({ name, description: `Seeded repair: ${name}`, inputSchema: {},
        annotations: { idempotent: true }, async execute() {
          if (cancelled()) stop('blocked');
          await action();
          return name;
        } }));
      return toolStep(name, name, { arguments: {} });
    });
    const { workflow } = defineWorkflow({ id: 'repair-v2', name: 'Repair Engineer',
      steps: [inputStep(), ...graph, outputStep('final', { inputFrom: 'nodes.verify.content' })] });
    const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry(), autoTracing: false });
    const runner = new AgentWorkflowRunner({ runtime, agents: [], durability: 'sync',
      journal: { store: journal, runId: task.attemptId },
      onEvent: event => ledger.add(event.kind, { node: event.nodeId, run: event.workflowRunId }),
      onCheckpoint: (cp, context) => ledger.save(cp, context.workflowRunId),
    });
    const fingerprint = workflowGraphFingerprint(workflow);
    if (!fingerprint) return ledger.finish('blocked');
    const saved = ledger.restore(fingerprint, workflow.nodes.map(node => node.id));
    if (saved?.phase !== 'finished') {
      const input = { input: task.attemptId };
      const result = saved ? await runner.resume(workflow, input, { checkpoint: saved }) : await runner.run(workflow, input);
      if (cancelled()) ledger.add('cancelled');
      if (result.status !== 'succeeded' || result.output !== 'verify') return ledger.finish(failure);
    }
    if (cancelled()) return ledger.finish('blocked');
    if (await fresh() !== true) return ledger.finish('stale');
    if (!candidateMatches(ledger, task, workspace)) return ledger.finish('policy_rejected');
    if (cancelled()) return ledger.finish('blocked');
    return ledger.finish(pass);
  } finally { clearInterval(timer); journal.close(); }
}
