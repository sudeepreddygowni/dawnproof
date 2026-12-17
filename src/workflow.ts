import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry,
  agentStep, defineWorkflow, inputStep, outputStep, toolStep,
  type AgentWorkflowRunnerOptions,
} from '@future-agi/omega-core';
import { scriptedModel } from '@future-agi/omega-core/testing';
import { agent, tool } from '@future-agi/omega-sdk';
import { checkConversion, diagnosis, localVerdict, reproduce, type Receipt } from './fixture.js';

export const graphVersion = 'fixture-v1:omega-1.4.0';

type Hooks = Pick<AgentWorkflowRunnerOptions, 'onCheckpoint' | 'onEvent' | 'journal'> & {
  repair: () => Promise<Receipt>;
  beforeVerify?: () => Promise<void>;
};

export function fixtureWorkflow({ repair, beforeVerify, ...hooks }: Hooks) {
  const model = scriptedModel({ id: 'fixture-only', turns: [diagnosis] });
  const diagnostician = agent({
    id: 'diagnostician', name: 'Fixture diagnostician', model: model.id, tools: [],
    instructions: 'Identify the conversion error in this local fixture.',
  });
  const tools = new ToolRegistry();
  tools.register(tool({
    name: 'reproduce', description: 'Prove the original assertion fails', inputSchema: {},
    annotations: { readOnly: true }, execute: reproduce,
  }));
  tools.register(tool({
    name: 'simulate_repair', description: 'Run the supervised simulated worker',
    // The host reconciles the durable receipt before any repeated invocation.
    inputSchema: { reason: 'string' }, annotations: { idempotent: true },
    execute: async ({ reason }) => {
      if (reason !== diagnosis) throw new Error('Unsupported diagnosis');
      return repair();
    },
  }));
  tools.register(tool({
    name: 'verify', description: 'Check the simulated candidate with the original assertion',
    inputSchema: { rate: 'number' }, annotations: { readOnly: true },
    execute: async ({ rate }) => {
      if (typeof rate !== 'number') throw new Error('Missing candidate');
      await beforeVerify?.();
      checkConversion(rate);
      return localVerdict;
    },
  }));
  const { workflow } = defineWorkflow({
    id: 'dawnproof-fixture', name: 'Simulated repair only',
    steps: [
      inputStep(), toolStep('reproduce', 'reproduce', { arguments: {} }),
      agentStep('diagnose', diagnostician, { input: '{{nodes.reproduce.content}}' }),
      toolStep('repair', 'simulate_repair', { arguments: { reason: '{{nodes.diagnose.content}}' } }),
      toolStep('verify', 'verify', { arguments: { rate: '{{nodes.repair.content.centsPerDollar}}' } }),
      outputStep('final', { inputFrom: 'nodes.verify.content' }),
    ],
  });
  const runtime = new OmegaRuntime({
    tools, providers: new ProviderRegistry().register(model), autoTracing: false,
  });
  const runner = new AgentWorkflowRunner({
    runtime, agents: [diagnostician.spec], durability: 'sync', ...hooks,
  });
  return { runner, workflow };
}
