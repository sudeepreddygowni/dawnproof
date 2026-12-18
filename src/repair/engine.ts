import { join } from 'node:path';
import { existsSync } from 'node:fs';
import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, SqliteOmegaDurableTaskJournalStore,
  ToolRegistry, defineWorkflow, inputStep, outputStep, toolStep, workflowGraphFingerprint,
} from '@future-agi/omega-core';
import { tool } from '@future-agi/omega-sdk';
import { Ledger, type Outcome } from './ledger.js';
import { validateTask, type Evidence, type RepairTask } from './task.js';
import { firstLight, lookupSession, supervise, type Control, type IsolatedRunner } from './worker.js';
import { Workspace } from './workspace.js';

export type EngineOptions = {
  namespace: string; task: RepairTask; evidence: Evidence; fresh: () => Promise<boolean>;
  signal?: AbortSignal; scenario?: Control['scenario']; progress?: (stage: string) => void;
  isolation?: IsolatedRunner; approved?: string;
};

const pass = 'candidate_local_pass_remote_unverified';
type Receipt = Awaited<ReturnType<typeof supervise>>;

export async function runRepair(options: EngineOptions) {
  const { namespace, evidence, fresh, progress } = options;
  const task = validateTask(options.task, evidence, namespace === 'repair' ? 'live' : 'fixture');
  using ledger = new Ledger(namespace, task);
  if (task.mode === 'live' && options.isolation && ledger.last('launch.claimed') &&
      !ledger.last('receipt') && !ledger.last('terminal')) {
    const work = new Workspace(ledger.root, task).work;
    try {
      const usage = await lookupSession(options.isolation, work, task.attemptId.slice(0, 32));
      ledger.add('session.lookup', { usage });
    } finally { await options.isolation.sandbox.dispose(); }
  }
  const recovered = ledger.reconcile();
  if (recovered) return recovered;
  if (task.mode === 'live' && (!options.isolation || options.approved !== task.attemptId)) {
    ledger.add('blocked.isolation_or_approval');
    return { ...ledger.report(), outcome: 'blocked' };
  }
  const workspace = new Workspace(ledger.root, task);
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, ...(options.signal ? [options.signal] : [])]);
  const cancelled = () => signal.aborted || existsSync(join(ledger.root, `cancel-${task.attemptId}`));
  const journal = await SqliteOmegaDurableTaskJournalStore.open(join(ledger.root, 'tools.sqlite'));
  const tools = new ToolRegistry();
  let failure: Outcome = 'blocked';
  const stop = (reason: Outcome): never => { failure = reason; throw new Error(reason); };
  const eligible = async () => {
    if (cancelled()) stop('blocked');
    if (!await fresh()) stop('stale');
  };
  const steps: Record<string, () => Promise<void>> = {
    async policy() {
      await eligible();
      validateTask(task, evidence, task.mode);
      ledger.add('policy.accepted', { sha: task.sha, diagnosisId: task.diagnosisId });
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
      if (!before.compile.passed || !before.test.reproduced) stop('reproduction_failed');
    },
    async worker() {
      if (ledger.last<Receipt>('receipt')?.ok) return;
      await eligible();
      workspace.inspect();
      if (ledger.last('launch.claimed')) stop('quarantined');
      progress?.('before-launch');
      if (cancelled()) stop('blocked');
      ledger.add('launch.claimed', { session: task.attemptId.slice(0, 32), approval: options.approved ?? 'fixture',
        ...(task.mode === 'live' ? { executionLimits: firstLight } : {}) });
      failure = 'quarantined';
      progress?.('claimed');
      const receipt = await supervise(task, workspace.work, {
        signal, started: id => ledger.add('worker.started', { id }),
        ...(progress ? { progress } : {}), ...(options.scenario ? { scenario: options.scenario } : {}),
      }, options.isolation);
      ledger.add('receipt', receipt);
      progress?.('receipt');
      if (!receipt.ok) stop('repair_failed');
      failure = 'blocked';
    },
    async collect() {
      await eligible();
      failure = 'policy_rejected';
      ledger.add('patch', workspace.patch());
      progress?.('collected');
      failure = 'blocked';
    },
    async verify() {
      progress?.('verification');
      failure = 'verification_failed';
      const patch = ledger.last<ReturnType<Workspace['patch']>>('patch');
      if (!patch) return stop('policy_rejected');
      const after = workspace.check(patch.sourceHash);
      ledger.add('after', after);
      if (!after.test.passed || !after.compile.passed) stop('verification_failed');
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
    const { workflow } = defineWorkflow({ id: 'repair-v1', name: 'Repair Engineer',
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
    if (!await fresh()) return ledger.finish('stale');
    const checks = ledger.last<ReturnType<Workspace['check']>>('after');
    const patch = ledger.last<ReturnType<Workspace['patch']>>('patch');
    const before = ledger.last<typeof checks>('before');
    let final;
    try { final = workspace.patch(); } catch { return ledger.finish('policy_rejected'); }
    if (cancelled() || !ledger.last<Receipt>('receipt')?.ok || !checks?.compile.passed || !checks.test.passed ||
        !before?.compile.passed || !before.test.reproduced || before.testBlob !== checks.testBlob ||
        final.digest !== patch?.digest || checks.sourceHash !== patch.sourceHash || final.sourceHash !== patch.sourceHash) {
      return ledger.finish('policy_rejected');
    }
    return ledger.finish(pass);
  } finally { clearInterval(timer); journal.close(); }
}
