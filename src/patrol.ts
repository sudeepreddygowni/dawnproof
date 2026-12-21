import { agent } from '@future-agi/omega-sdk';
import { agentStep, type ModelProvider, type ProviderRegistry } from '@future-agi/omega-core';
import { hash } from './fixture.js';
import { repository } from './github-http.js';
import { checkReceipt } from './handover.js';
import type { Night, Poll } from './night-state.js';
import { analysisKey, revision } from './verification.js';

// Two local Omega policy agents. No external inference, prompt text from a
// repository, tool authority, or discretionary approval of repairs.
function select(run: Night, p: Poll) {
  const at = Date.parse(p.verification?.verifiedAt ?? '');
  if (run.config.mode !== 'monitor' || run.monitor || !p.decision || !Number.isFinite(at) ||
      !p.patrol || !['injected', 'public', 'mixed'].includes(p.patrol) ||
      (run.inputs !== 'mixed' && run.inputs !== p.patrol) || !/^[\w.:-]{1,128}$/.test(p.epoch)) {
    throw new Error('Missing patrol evidence');
  }
  const binding = checkReceipt(run, { ...p, completed: at });
  const scan = binding.sonar === 'unconfirmed' ? undefined : p.sonar;
  const previous = run.polls[run.polls.indexOf(p) - 1];
  const prior = previous && checkReceipt(run, previous).sonar !== 'unconfirmed' ? previous.sonar : undefined;
  const seen = new Set(prior?.issues.map(issue => issue.key));
  const findings = scan?.issues.map(issue => ({ id: hash(issue.key),
    security: issue.type === 'VULNERABILITY', reliability: issue.type === 'BUG',
    persisted: prior ? seen.has(issue.key) : null }));
  return { shift: run.config.id, epoch: p.epoch, repository, revision: revision(p.head) ? p.head : null,
    at, source: p.patrol, ...binding, ciRun: binding.ci === 'unconfirmed' ? null : p.ci!.runId,
    analysis: analysisKey(scan?.analysisId) ? scan!.analysisId : null,
    priorAnalysis: prior?.analysisId ?? null, priorGate: prior?.gate ?? null,
    failedConditions: scan?.conditions?.filter(c => c.status === 'ERROR').map(c => c.metricKey) ?? null,
    findings: findings?.length ?? null, evidenceDigest: findings ? hash(JSON.stringify(findings)) : null,
    security: findings?.filter(i => i.security).length ?? null,
    reliability: findings?.filter(i => i.reliability).length ?? null,
    persistent: prior && findings ? findings.filter(i => i.persisted).length : null,
    authorization: 'read-only' as const, modelRequests: 0, repairs: 0 };
}

type Selection = ReturnType<typeof select>;
function investigate(input: Selection) {
  const { ci, sonar, security, reliability } = input;
  const action = security ? 'security_review' : ci === 'failed' && sonar === 'failed' ? 'compare_independent_failures' :
    ci === 'failed' ? 'inspect_failed_job' : sonar === 'failed' ? 'inspect_gate_conditions' :
    reliability ? 'review_reliability' : ci === 'unconfirmed' || sonar === 'unconfirmed' ? 'refresh_missing_receipts' :
    input.findings ? 'review_open_findings' : 'continue_observing';
  return { selection: input, action, rootCause: 'not_established' as const };
}
export type Assessment = ReturnType<typeof investigate>;

export function verifyAssessment(run: Night, poll: Poll) {
  const receipt = poll.assessment;
  if (!receipt && (!poll.patrol || poll.completed === null)) return undefined;
  if (!poll.patrol || !receipt || JSON.stringify(receipt) !== JSON.stringify(investigate(select(run, poll)))) {
    throw new Error('Inconsistent patrol evidence');
  }
  return receipt;
}

export function patrol(run: Night, poll: Poll, providers: ProviderRegistry, active: () => void) {
  const watch = agent({ id: 'watchtower', name: 'Watchtower', model: 'patrol-intake', tools: [],
    instructions: 'Bind checks to this poll and compare complete analyses.' });
  const diagnosis = agent({ id: 'diagnostician', name: 'Diagnostician', model: 'patrol-review', tools: [],
    instructions: 'Route evidence for review or abstain. No repair authority.' });
  const input = `${run.config.id}:${poll.epoch}`;
  function provider(id: string, handle: (text: string) => Selection | Assessment): ModelProvider {
    return { id, supports: ['text'], async generate(request) {
      active();
      const text = request.messages.findLast(m => m.role === 'user')?.content;
      if (typeof text !== 'string') throw new Error('Invalid patrol input');
      return { content: JSON.stringify(handle(text)) };
    } };
  }
  providers.register(provider('patrol-intake', text => {
    if (text !== input) throw new Error('Wrong poll');
    return select(run, poll);
  }));
  providers.register(provider('patrol-review', text => {
    if (text !== JSON.stringify(select(run, poll))) throw new Error('Mismatched patrol handoff');
    return investigate(JSON.parse(text));
  }));
  return { agents: [watch.spec, diagnosis.spec], steps: [
    agentStep('watchtower', watch, { input: '{{input}}' }),
    agentStep('diagnostician', diagnosis, { input: '{{nodes.watchtower.content}}' }),
  ] };
}
