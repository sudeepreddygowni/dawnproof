import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, defineWorkflow,
  inputStep, outputStep, toolStep, workflowGraphFingerprint, SqliteOmegaDurableTaskJournalStore,
} from '@future-agi/omega-core';
import { tool } from '@future-agi/omega-sdk';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { hash } from './fixture.js';
import { GitHubError, repository } from './github-http.js';
import { replayEvidence } from './repair/cli.js';
import { runRepair } from './repair/engine.js';
import { buildTask, source } from './repair/task.js';
import { seed } from './seeded.js';
import { stateDirectory } from './state-path.js';
import type { Night, NightStore, Poll } from './night-state.js';
import { failedWorkflow, qualityIncidents, revision, verify, type Hosted, type Quality, type Local } from './verification.js';

export type Sources = {
  head: (send: typeof fetch) => Promise<string | null>;
  ci: (sha: string, send: typeof fetch) => Promise<Hosted>;
  sonar: (sha: string, send: typeof fetch) => Promise<Quality>;
};
export type Controls = {
  now?: () => number; signal?: AbortSignal; transport?: typeof fetch; sources?: Sources;
  progress?: (stage: string) => void;
};

// Fixture only. Use the existing repair ledger and verifier, never synthesize
// the outcome from the requested scenario or count it as a Tirion session.
async function fixture(run: Night, poll: Poll, signal: AbortSignal, at: () => number) {
  const evidence = replayEvidence();
  const task = buildTask(evidence, 'fixture');
  const report = await runRepair({ task, evidence, namespace: run.fixtureNamespace, fresh: async () => true, signal });
  const detail = (kind: string) => report.events.findLast(e => e.kind === kind)?.detail;
  const before = detail('before'), after = detail('after'), patch = detail('patch'), receipt = detail('receipt');
  const passed = report.outcome === 'candidate_local_pass_remote_unverified';
  const local: Local = { candidateId: task.attemptId, sourceRevision: task.sha, candidateRevision: null,
    simulated: true, status: passed ? 'passed' : 'failed', digest: patch?.digest ?? null,
    sourceHash: patch?.sourceHash ?? null, testBlob: after?.testBlob ?? null,
    compiled: after?.compile?.passed === true, originalPassed: after?.test?.passed === true,
    protectedPathsIntact: passed && before?.testBlob === after?.testBlob && patch?.sourceHash === after?.sourceHash };
  poll.verification = verify(local, task.branch, at());
  const entry = run.incidents.find(item => item.key === task.attemptId);
  if (!entry) throw new Error('Missing fixture incident');
  entry.state = passed ? 'local_passed' : report.outcome === 'quarantined' ? 'quarantined' : 'rejected';
  poll.repair = { incident: entry.key, outcome: report.outcome, supervisorId: receipt?.supervisorId ?? null,
    durationMs: receipt?.durationMs ?? null, patch: passed && hash(patch.diff) === patch.digest ? patch.diff : null,
    checkpoints: report.events.filter(e => e.kind === 'checkpoint').length,
    resumed: report.events.filter(e => e.kind === 'resume').length, workerStarted: !!detail('worker.started') };
}

export async function pollWorkflow(store: NightStore, run: Night, poll: Poll, options: Controls,
  send: typeof fetch, signal: AbortSignal, checkActive: () => void) {
  const now = options.now ?? Date.now;
  const { mode, id, limits } = run.config;
  const remote = mode === 'monitor' || mode === 'live';
  const sources = options.sources;
  const save = (kind: string) => store.save(run, now(), kind, poll.epoch);
  // A secondary limit can be visible only after a collector reads the body.
  function cooldown(until?: number) {
    if (until !== undefined && until > run.cooldown) {
      run.cooldown = until;
      store.save(run, now(), 'api.cooldown', new Date(until).toISOString());
    }
  }
  async function readHead() {
    try { return await sources!.head(send); }
    catch (error) {
      if (error instanceof GitHubError) cooldown(error.retryAt);
      return null;
    }
  }
  const stages: Record<string, () => Promise<void>> = {
    async head() {
      if (poll.head !== undefined) return;
      if (remote) {
        poll.head = await readHead();
        if (!revision(poll.head)) poll.head = null;
      } else poll.head = mode === 'fixture' ? seed.sha : null;
      save(remote && !poll.head ? 'head.unavailable' : 'head.checked');
    },
    async hosted() {
      if (!remote || !poll.head || poll.ci) return;
      poll.ci = await sources!.ci(poll.head, send);
      cooldown(poll.ci.retryAt);
      save('github.collected');
    },
    async quality() {
      if (!remote || !poll.head || poll.sonar) return;
      poll.sonar = await sources!.sonar(poll.head, send);
      cooldown(poll.sonar.retryAt);
      save('sonar.collected');
    },
    async discover() {
      if (poll.decision) return;
      let head = poll.head ?? '';
      if (remote && head) {
        const current = await readHead();
        checkActive();
        if (head !== current) {
          head = '';
          for (const check of [poll.ci, poll.sonar]) {
            if (check && check.status !== 'unavailable') {
              check.status = current ? 'stale' : 'unavailable';
              check.reason = current ? 'head_changed' : 'head_unconfirmed';
            }
          }
        } else {
          for (const incident of run.incidents) {
            if (incident.revision !== head) { incident.state = 'stale'; incident.eligibility = 'stale'; }
          }
        }
      }
      const entries = [...(poll.ci ? failedWorkflow(poll.ci, head) : []),
        ...(poll.sonar ? qualityIncidents(poll.sonar, head) : [])];
      if (mode === 'fixture') {
        const task = buildTask(replayEvidence(), 'fixture');
        entries.push({ key: task.attemptId, repository, source: 'github', revision: seed.sha,
          discoveredAt: new Date(now()).toISOString(), reference: `historical:run:${seed.runId}:job:${seed.job}`,
          category: 'seeded_assertion', severity: null, scope: [source], eligibility: 'fixture_only', state: 'blocked' });
      }
      store.discover(run, poll, entries, now());
    },
    async repair() {
      if (mode !== 'fixture') {
        if (mode === 'live' || run.incidents.some(item => item.state === 'blocked')) save('repair.blocked');
        return;
      }
      if (!run.incidents.length || run.polls.some(p => p.repair)) return;
      // Charge once, before entering the independently crash-safe repair graph.
      if (!run.used.repairs) {
        if (!limits.repairs) { save('budget.repairs'); return; }
        run.used.repairs++;
        save('fixture.reserved');
      }
      await fixture(run, poll, signal, now);
      save('fixture.receipt');
    },
    async guardian() {
      if (!poll.verification) poll.verification = verify(null, 'main', now(), poll.ci, poll.sonar);
      save('verification.recorded');
    },
  };
  const tools = new ToolRegistry();
  const steps = Object.entries(stages).map(([name, execute]) => {
    tools.register(tool({ name, description: `Night: ${name}`, inputSchema: {}, annotations: { idempotent: true },
      async execute() {
        checkActive();
        options.progress?.(name);
        checkActive();
        await execute();
        options.progress?.(`${name}.saved`);
        return name;
      } }));
    return toolStep(name, name, { arguments: {} });
  });
  const { workflow } = defineWorkflow({ id: 'night-v1', name: 'Dawnproof night',
    steps: [inputStep(), ...steps, outputStep('summary', { inputFrom: 'nodes.guardian.content' })] });
  const input = `${id}:${poll.epoch}`;
  const fingerprint = workflowGraphFingerprint(workflow);
  if (!fingerprint) throw new Error('Unidentified workflow');
  const cp = poll.checkpoint;
  if (cp) {
    const path = workflow.nodes.map(node => node.id);
    const end = cp.superstep + 1;
    if (fingerprint !== cp.graphFingerprint || cp.state.input !== input || !Number.isInteger(end) || end < 1 || end > path.length ||
        !isDeepStrictEqual(cp.completedNodeIds, path.slice(0, end)) || !isDeepStrictEqual(cp.nextNodeIds, path.slice(end, end + 1))) {
      throw new Error('Invalid night recovery frontier');
    }
    if (cp.phase === 'finished' && end === path.length) return;
    if (cp.phase !== 'after_superstep') throw new Error('Invalid night checkpoint');
    store.save(run, now(), 'omega.resume', cp.id);
  }
  const journal = await SqliteOmegaDurableTaskJournalStore.open(join(stateDirectory(store.namespace), 'tools.sqlite'));
  try {
    // A recovery generation may repeat unfinished GETs. Completed observations
    // and the separate repair claim survive independently of tool journaling.
    const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry(), autoTracing: false });
    const runner = new AgentWorkflowRunner({ runtime, agents: [], durability: 'sync',
      journal: { store: journal, runId: hash(`${input}:${run.events.length}`) },
      onCheckpoint(checkpoint, context) {
        if (checkpoint.phase === 'failed') return;
        if (!poll.checkpoint) store.save(run, now(), 'omega.workflow', context.workflowRunId);
        poll.checkpoint = checkpoint;
        store.save(run, now(), 'omega.checkpoint', checkpoint.id);
      } });
    const result = cp ? await runner.resume(workflow, { input, signal }, { checkpoint: cp })
      : await runner.run(workflow, { input, signal });
    if (result.status !== 'succeeded' || result.output !== 'guardian') throw new Error('Night workflow stopped');
  } finally { journal.close(); }
}
