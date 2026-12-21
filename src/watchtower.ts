import {
  AgentWorkflowRunner, InMemoryOmegaDurableTaskJournalStore, OmegaRuntime, ProviderRegistry,
  ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep, toolStep, workflowGraphFingerprint,
  type AgentWorkflow, type ModelProvider, type ToolDefinition,
} from '@future-agi/omega-core';
import { agent, tool } from '@future-agi/omega-sdk';
import { diagnostician, humanReview, instructions, prompt, readDiagnosis, triage } from './diagnosis.js';
import { latest, type Failure } from './evidence.js';
import { GitHubError } from './github-http.js';
import type { GitHubActions } from './github.js';
import { incidentKey } from './store.js';
import type { Discovery, WatchStore } from './watch-store.js';

type Role = ReturnType<typeof agent>;

async function execute(store: WatchStore, id: string, workflow: AgentWorkflow, role: Role,
  model: ModelProvider, definitions: ToolDefinition[], afterDiagnosis?: () => void) {
  const tools = new ToolRegistry();
  for (const definition of definitions) tools.register(definition);
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model), autoTracing: false });
  const hooks = store.hooks(id);
  const runner = new AgentWorkflowRunner({
    runtime, agents: [role.spec], durability: 'sync', onEvent: hooks.onEvent,
    // Read-only tools can be repeated before a checkpoint. Never replay a paid
    // model turn on an ambiguous outcome: the durable claim guards that call.
    journal: { store: new InMemoryOmegaDurableTaskJournalStore(), runId: id },
    onCheckpoint(cp, context) {
      hooks.onCheckpoint(cp, context);
      if (cp.completedNodeIds.at(-1) === 'diagnose') afterDiagnosis?.();
    },
  });
  const fingerprint = workflowGraphFingerprint(workflow);
  if (!fingerprint) throw new Error('Missing graph fingerprint');
  const saved = store.restore(id, fingerprint, workflow.nodes.map(node => node.id));
  if (saved?.phase === 'finished') {
    const nodes = saved.state.nodes;
    if (nodes && typeof nodes === 'object' && !Array.isArray(nodes)) return nodes.final;
    throw new Error('Missing terminal output');
  }
  const result = saved ? await runner.resume(workflow, { input: id }, { checkpoint: saved })
    : await runner.run(workflow, { input: id });
  if (result.status !== 'succeeded') throw new Error('Omega workflow stopped');
  return result.output;
}

// Deterministic local policy provider, not an LLM. Watchtower never needs a
// paid request, and the policy cannot add repositories or execute log text.
const selector: ModelProvider = {
  id: 'watchtower-policy', supports: ['text'],
  async generate(request) {
    const text = request.messages.findLast(message => message.role === 'user')?.content;
    if (typeof text !== 'string') throw new Error('Expected normalized runs');
    const batch: Awaited<ReturnType<GitHubActions['list']>> = JSON.parse(text);
    return { content: JSON.stringify({ ...batch, runs: latest(batch.runs) }) };
  },
};

export function discover(store: WatchStore, github: GitHubActions) {
  return store.exclusive(() => poll(store, github));
}

async function poll(store: WatchStore, github: GitHubActions) {
  const plan = store.schedule();
  if (!plan.due) return plan;
  const role = agent({ id: 'watchtower', name: 'Watchtower', model: selector.id, tools: [],
    instructions: 'Select the most recent run and attempt per repository, workflow and branch.' });
  let fault: unknown;
  const list = tool({ name: 'list_runs', description: 'List scoped runs', annotations: { readOnly: true },
    inputSchema: {}, async execute() {
      try { return JSON.stringify(await github.list()); } catch (error) { fault = error; throw error; }
    } });
  const collect = tool({ name: 'collect', description: 'Collect typed evidence for fresh failures',
    annotations: { readOnly: true }, inputSchema: { selection: 'string' },
    async execute({ selection }) {
      if (typeof selection !== 'string') throw new Error('Invalid selection');
      const batch: Awaited<ReturnType<GitHubActions['list']>> = JSON.parse(selection);
      const failures: Failure[] = [];
      const skipped: Discovery['skipped'] = [];
      const pending = batch.runs.filter(run => run.failed && !store.known(incidentKey(run)));
      for (const run of pending.slice(0, 3)) {
        try {
          const failure = await github.collect(run);
          if (failure) failures.push(failure);
          else skipped.push({ run, state: 'superseded' });
        } catch (error) {
          if (error instanceof GitHubError && error.kind === 'not_found') {
            skipped.push({ run, state: 'blocked' });
            continue;
          }
          fault = error;
          throw error;
        }
      }
      return JSON.stringify({ latest: batch.runs, failures, skipped, scanned: batch.scanned,
        truncated: batch.truncated || pending.length > 3 });
    },
  });
  const { workflow } = defineWorkflow({ id: 'watch-v1', name: 'Watchtower', steps: [
    inputStep(), toolStep('runs', 'list_runs', { arguments: {} }),
    agentStep('select', role, { input: '{{nodes.runs.content}}' }),
    toolStep('evidence', 'collect', { arguments: { selection: '{{nodes.select.content}}' } }),
    outputStep('final', { inputFrom: 'nodes.evidence.content' }),
  ] });
  try {
    const output = await execute(store, plan.epoch, workflow, role, selector, [list, collect]);
    if (typeof output !== 'string') throw new Error('Invalid discovery');
    const result: Discovery = JSON.parse(output);
    store.publishLocally(plan.epoch, result);
    return { ...plan, scanned: result.scanned, discovered: result.failures.length, truncated: result.truncated };
  } catch (error) {
    store.failPoll(plan.epoch, fault ?? error);
    throw fault ?? error;
  }
}

async function freshness(github: GitHubActions, failure: Failure) {
  try {
    const batch = await github.list();
    const head = latest(batch.runs).find(run => run.repoId === failure.repoId &&
      run.workflow === failure.workflow && run.branch === failure.branch);
    if (!head || head.number < failure.number ||
        (head.number === failure.number && head.attempt < failure.attempt)) return 'unknown';
    if (!head.failed || incidentKey(head) !== incidentKey(failure)) return 'superseded';
    return await github.current(failure) ? 'current' : 'superseded';
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'not_found') return 'unknown';
    throw error;
  }
}

export function diagnose(store: WatchStore, github: GitHubActions,
  provider: () => ModelProvider, afterDiagnosis?: () => void) {
  return store.exclusive(async () => {
    try { return await diagnoseOne(store, github, provider, afterDiagnosis); }
    catch (error) { store.rememberLimit(error); throw error; }
  });
}

async function diagnoseOne(store: WatchStore, github: GitHubActions,
  provider: () => ModelProvider, afterDiagnosis?: () => void) {
  if (store.coolingDown()) return { status: 'cooldown' };
  const next = store.next();
  if (!next) return { status: 'idle' };
  const { failure, finishing } = next;
  const id = incidentKey(failure);
  async function recheck() {
    const state = await freshness(github, failure);
    if (state === 'current') return undefined;
    const review = state === 'unknown' ? humanReview(failure, 'Current run or branch could not be confirmed') : undefined;
    store.finish(id, review);
    return review ?? { status: 'superseded' };
  }
  if (!finishing) {
    const stopped = await recheck();
    if (stopped) return stopped;
    const review = triage(failure, store.history(failure));
    if (review) {
      store.finish(id, review);
      return review;
    }
  }
  const model = diagnostician(provider(), failure, () => store.begin(id));
  const role = agent({ id: 'diagnostician', name: 'Diagnostician', tools: [], model: model.id, instructions });
  const { workflow } = defineWorkflow({ id: 'diagnose-v1', name: 'Read-only diagnosis', steps: [
    inputStep(), agentStep('diagnose', role, { input: prompt(failure) }),
    outputStep('final', { inputFrom: 'nodes.diagnose.content' }),
  ] });
  try {
    const output = await execute(store, id, workflow, role, model, [], afterDiagnosis);
    if (typeof output !== 'string') throw new Error('Missing diagnosis');
    // Rebuild history locally, including after resume. It is not part of the
    // provider prompt, checkpointed instructions, or authority decision.
    const result = readDiagnosis(failure, output, store.history(failure));
    const stopped = await recheck();
    if (stopped) return stopped;
    store.finish(id, result);
    return result;
  } catch (error) {
    store.block(id);
    throw error;
  }
}
