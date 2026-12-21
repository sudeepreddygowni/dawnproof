import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, defineWorkflow,
  inputStep, outputStep, toolStep, workflowGraphFingerprint, SqliteOmegaDurableTaskJournalStore,
} from '@future-agi/omega-core';
import { tool } from '@future-agi/omega-sdk';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { hash } from './fixture.js';
import { GitHubError } from './github-http.js';
import { admitted, type LiveGrant } from './boundary.js';
import { checkSeed, currentSeed, scheduledRepair, seedIncident } from './night-repair.js';
import { replayEvidence } from './repair/cli.js';
import { buildTask } from './repair/task.js';
import { seed } from './seeded.js';
import { stateDirectory } from './state-path.js';
import { patrol, verifyAssessment } from './patrol.js';
import type { Night, NightStore, Poll } from './night-state.js';
import { failedWorkflow, monitorIncidents, qualityIncidents, revision, verify, type Hosted, type Quality } from './verification.js';

export type Sources = {
  monitor?: Night['monitor'];
  head: (send: typeof fetch) => Promise<string | null>;
  ci: (sha: string, send: typeof fetch) => Promise<Hosted>;
  sonar: (sha: string, send: typeof fetch) => Promise<Quality>;
};
export type Controls = {
  now?: () => number; signal?: AbortSignal; transport?: typeof fetch; sources?: Sources;
  progress?: (stage: string) => void;
  grant?: LiveGrant;
};

export async function pollWorkflow(store: NightStore, run: Night, poll: Poll, options: Controls,
  send: typeof fetch, signal: AbortSignal, checkActive: () => void) {
  const now = options.now ?? Date.now;
  const { mode, id } = run.config;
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
            if (incident.category !== 'seeded_assertion' && incident.revision !== head) {
              incident.state = 'stale'; incident.eligibility = 'stale';
            }
          }
        }
      }
      const entries = run.monitor ? monitorIncidents(run.monitor.target, head, poll.ci, poll.sonar) :
        [...(poll.ci ? failedWorkflow(poll.ci, head) : []), ...(poll.sonar ? qualityIncidents(poll.sonar, head) : [])];
      if (mode === 'fixture') {
        entries.push(seedIncident(buildTask(replayEvidence(), mode), now()));
      } else if (mode === 'live' && options.grant && !run.used.repairs) {
        const task = buildTask(replayEvidence(), mode);
        if (admitted(options.grant, run.config, task)) {
          poll.seedCheck ??= await checkSeed(send, store, run, now);
          save('seed.collected');
          checkActive();
          if (currentSeed(poll.seedCheck, now())) entries.unshift(seedIncident(task, now()));
        }
      }
      store.discover(run, poll, entries, now());
    },
    async repair() {
      await scheduledRepair(store, run, poll, signal, now, send, options.grant);
    },
    async guardian() {
      if (!poll.verification) poll.verification = verify(null, run.monitor?.target.branch ?? 'main', now(), poll.ci, poll.sonar);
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
  const providers = new ProviderRegistry();
  const review = poll.patrol ? patrol(run, poll, providers, checkActive) : undefined;
  const { workflow } = defineWorkflow({ id: review ? 'night-patrol-v2' : 'night-v1', name: 'Dawnproof night',
    steps: [inputStep(), ...steps, ...review?.steps ?? [],
      outputStep('summary', { inputFrom: review ? 'nodes.diagnostician.content' : 'nodes.guardian.content' })] });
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
    if (review && cp.completedNodeIds.includes('diagnostician') && !verifyAssessment(run, poll)) {
      throw new Error('Missing patrol receipt');
    }
    if (cp.phase === 'finished' && end === path.length) return;
    if (cp.phase !== 'after_superstep') throw new Error('Invalid night checkpoint');
    store.save(run, now(), 'omega.resume', cp.id);
  }
  const journal = await SqliteOmegaDurableTaskJournalStore.open(join(stateDirectory(store.namespace), 'tools.sqlite'));
  try {
    // A recovery generation may repeat unfinished GETs. Completed observations
    // and the separate repair claim survive independently of tool journaling.
    const runtime = new OmegaRuntime({ tools, providers, autoTracing: false });
    const runner = new AgentWorkflowRunner({ runtime, agents: review?.agents ?? [], durability: 'sync',
      maxSupersteps: workflow.nodes.length, superstepBudget: 'cumulative',
      journal: { store: journal, runId: hash(`${input}:${run.events.length}`) },
      onCheckpoint(checkpoint, context) {
        if (checkpoint.phase === 'failed') return;
        if (!poll.checkpoint) store.save(run, now(), 'omega.workflow', context.workflowRunId);
        const node = checkpoint.completedNodeIds.at(-1);
        if (review && checkpoint.phase === 'after_superstep' && (node === 'watchtower' || node === 'diagnostician')) {
          if (node === 'diagnostician') {
            const nodes = checkpoint.state.nodes as Record<string, { content: string }>;
            poll.assessment = JSON.parse(nodes.diagnostician!.content);
            if (!verifyAssessment(run, poll)) throw new Error('Invalid assessment');
          }
          run.events.push({ at: now(), kind: `patrol.${node}`, ref: checkpoint.id });
        }
        poll.checkpoint = checkpoint;
        store.save(run, now(), 'omega.checkpoint', checkpoint.id);
        if (review && node === 'watchtower') options.progress?.('watchtower.committed');
      } });
    const result = cp ? await runner.resume(workflow, { input, signal }, { checkpoint: cp })
      : await runner.run(workflow, { input, signal });
    const expected = review ? JSON.stringify(verifyAssessment(run, poll)) : 'guardian';
    if (!expected || result.status !== 'succeeded' || result.output !== expected) throw new Error('Night workflow stopped');
  } finally { journal.close(); }
}
