import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import {
  SqliteOmegaDurableTaskJournalStore, workflowGraphFingerprint,
  type AgentWorkflowCheckpoint, type JsonValue,
} from '@future-agi/omega-core';
import { checkConversion, incident, localVerdict, simulateRepair, type Receipt } from './fixture.js';
import { stateDirectory } from './state-path.js';
import { IncidentStore } from './store.js';
import { fixtureWorkflow } from './workflow.js';

type Barriers = { workerReady?: () => void; verifying?: () => Promise<void> };

function content(value: JsonValue | undefined): JsonValue | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value.content : undefined;
}

function checkEvidence(cp: AgentWorkflowCheckpoint, receipt: Receipt | undefined, path: string[]): void {
  // This fixture is strictly linear. A checksum alone does not prove a valid frontier.
  const completed = path.slice(0, cp.superstep + 1);
  const steps = cp.state.steps;
  if (cp.superstep < 0 || cp.superstep >= path.length ||
      !isDeepStrictEqual(cp.completedNodeIds, completed) ||
      !isDeepStrictEqual(cp.nextNodeIds, path.slice(completed.length, completed.length + 1)) ||
      !Array.isArray(steps) || steps.length !== completed.length ||
      !steps.every((step, index) => step && typeof step === 'object' && !Array.isArray(step) &&
        step.nodeId === completed[index] && step.status === 'succeeded')) {
    throw new Error('Invalid checkpoint frontier');
  }
  const nodes = cp.state.nodes;
  if (!nodes || typeof nodes !== 'object' || Array.isArray(nodes)) throw new Error('Missing node evidence');
  if (cp.completedNodeIds.includes('repair') && (!receipt || !isDeepStrictEqual(content(nodes.repair), receipt))) {
    throw new Error('Checkpoint does not match simulated repair receipt');
  }
  if (cp.completedNodeIds.includes('verify')) {
    if (!receipt || content(nodes.verify) !== localVerdict) throw new Error('Missing local evidence');
    checkConversion(receipt.centsPerDollar);
  }
  if (cp.phase === 'finished' && (!completed.includes('final') || nodes.final !== localVerdict)) {
    throw new Error('Incomplete fixture');
  }
}

export async function runFixture(namespace = 'fixture', barriers: Barriers = {}) {
  const root = stateDirectory(namespace);
  using db = new DatabaseSync(join(root, 'incidents.sqlite'));
  const store = new IncidentStore(db, incident);
  const journal = await SqliteOmegaDurableTaskJournalStore.open(join(root, 'tools.sqlite'));
  try {
    const { runner, workflow } = fixtureWorkflow({
      journal: { store: journal, runId: store.key },
      repair: () => store.repair(started => simulateRepair(root, barriers.workerReady, started)),
      async beforeVerify() {
        store.record('verification.entered');
        await barriers.verifying?.();
      },
      onEvent(event) {
        store.event(event);
        if (event.kind === 'workflow.superstep.started') store.record('host.heartbeat');
      },
      onCheckpoint(cp, context) {
        if (cp.phase !== 'failed') checkEvidence(cp, store.reconcile(), path);
        store.save(cp, context.workflowRunId);
      },
    });
    const path = workflow.nodes.map(node => node.id);
    const fingerprint = workflowGraphFingerprint(workflow);
    if (!fingerprint) throw new Error('Missing workflow fingerprint');
    const saved = store.acquire(fingerprint);
    const receipt = store.reconcile();
    if (saved) {
      if (saved.phase === 'failed') throw new Error('Failed checkpoint requires review');
      checkEvidence(saved, receipt, path);
      if (saved.phase === 'finished') {
        store.record('incident.duplicate');
        return { simulated: true, status: 'duplicate', checkpoint: saved.id, verdict: localVerdict };
      }
      store.record('workflow.resuming', { next: saved.nextNodeIds }, undefined, undefined, saved.id);
    }
    const result = saved
      ? await runner.resume(workflow, { input: incident }, { checkpoint: saved })
      : await runner.run(workflow, { input: incident });
    if (result.status !== 'succeeded' || result.output !== localVerdict) throw new Error('Fixture workflow failed');
    return { simulated: true, status: saved ? 'resumed' : 'completed',
      checkpoint: result.checkpoints.at(-1)?.id, verdict: localVerdict };
  } finally {
    journal.close();
  }
}

if (import.meta.main) {
  process.umask(0o077);
  try {
    console.log(JSON.stringify(await runFixture()));
  } catch {
    console.error('Fixture stopped; inspect private incident state before retrying.');
    process.exitCode = 1;
  }
}
