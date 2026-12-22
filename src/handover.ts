import { hash } from './fixture.js';
import { repository } from './github-http.js';
import { validateWindow, type Night, type Poll } from './night-state.js';
import type { Projection } from './reporter.js';
import { assertion, attemptIdentity, blobs } from './repair/task.js';
import { seed } from './seeded.js';
import { organization, projectKey, receiptTime, validConditions, validMeasures } from './sonar.js';
import { analysisKey, consistentJob, digest, distinctFindings, revision } from './verification.js';

function requireFact(condition: unknown): asserts condition {
  if (!condition) throw new Error('Inconsistent night evidence');
}
const count = (value: number) => Number.isSafeInteger(value) && value >= 0;
const instant = (value: number) => Number.isSafeInteger(value) && Number.isFinite(new Date(value).getTime());
const positive = (value: number | null) => value !== null && count(value) && value > 0;

// Reject corrupt identities and arithmetic. A clock reversal is a real recovery
// event: it must remain visible, not become a fabricated positive duration.
export function validateSnapshot(run: Night) {
  validateWindow(run.config);
  requireFact(instant(run.started) && (run.finished === null || instant(run.finished)) && count(run.duplicates));
  for (const key of Object.keys(run.config.limits) as (keyof Night['used'])[]) {
    requireFact(count(run.used[key]) && run.used[key] <= run.config.limits[key]);
  }
  requireFact(Object.keys(run.used).length === Object.keys(run.config.limits).length &&
    (run.reportAt === undefined || instant(run.reportAt)) &&
    (run.stop === null || ['window', 'runtime', 'shutdown', 'once', 'budget'].includes(run.stop)));
  const epochs = new Set<string>();
  for (const p of run.polls) {
    requireFact(typeof p.epoch === 'string' && p.epoch.length > 0 && !epochs.has(p.epoch) && instant(p.started) &&
      (p.completed === null || instant(p.completed)));
    epochs.add(p.epoch);
    if (p.repair) requireFact(count(p.repair.checkpoints) && count(p.repair.resumed) && typeof p.repair.workerStarted === 'boolean');
    for (const check of [p.ci, p.sonar, p.seedCheck]) {
      if (check) requireFact(['passed', 'failed', 'unavailable', 'pending', 'stale'].includes(check.status));
    }
    for (const check of [p.ci, p.seedCheck]) {
      if (check) requireFact([check.runId, check.workflowId, check.attempt].every(id => id === null || positive(id)));
    }
  }
  const keys = new Set<string>();
  for (const item of [...run.incidents, ...run.carried ?? []]) {
    requireFact(digest(item.key) && !keys.has(item.key) && revision(item.revision) &&
      item.repository === (run.monitor?.target.repository ?? repository) && Number.isFinite(Date.parse(item.discoveredAt)));
    requireFact(['github', 'sonar'].includes(item.source) && ['blocked','review','stale','local_passed','rejected','quarantined'].includes(item.state) &&
      ['diagnosis','human_review','unsupported','stale','fixture_only','seed_review'].includes(item.eligibility));
    keys.add(item.key);
    if (item.resolution) {
      const match = /^(workflow:\d+:run:\d+:attempt:)(\d+)$/.exec(item.reference);
      const ref = item.resolution.reference;
      requireFact(item.source === 'github' && match && ref.startsWith(match[1]!) && /^\d+$/.test(ref.slice(match[1]!.length)) &&
        Number(ref.slice(match[1]!.length)) > Number(match[2]) && Date.parse(item.resolution.at) >= Date.parse(item.discoveredAt));
    }
  }
  for (const e of run.events) requireFact(instant(e.at));
  for (const beat of run.beats ?? []) requireFact(beat.run === run.config.id && instant(beat.at) &&
    [beat.elapsedMs, beat.completed, beat.failed, beat.incidents, beat.remainingRequests].every(count) && beat.failed <= beat.completed &&
    ['waiting', 'polling', 'terminal'].includes(beat.state) &&
    (beat.interruption === null || ['restart', 'execution_gap', 'clock_change', 'sleep_or_clock_jump'].includes(beat.interruption)));
}

// A phase alone is not a verifier receipt. A Night candidate is never published.
export function supportedCandidate(run: Night, p: Poll) {
  const c = p.verification?.candidate, r = p.repair;
  const mode = run.config.mode;
  if (!c || !r || (mode !== 'fixture' && mode !== 'live') || c.simulated !== (mode === 'fixture') ||
      r.simulated !== c.simulated || c.sourceRevision !== seed.sha || c.candidateRevision !== null ||
      c.candidateId !== attemptIdentity(mode).attemptId || r.incident !== c.candidateId ||
      !run.incidents.some(i => i.key === c.candidateId && i.category === 'seeded_assertion' && i.revision === seed.sha) ||
      !run.used.repairs || (!c.simulated && (p.reservation?.attempt !== c.candidateId || !digest(p.reservation.authorizationRef)))) return false;
  if (c.status === 'failed') return r.outcome !== 'candidate_local_pass_remote_unverified';
  return c.status === 'passed' && r.workerStarted === true && r.outcome === 'candidate_local_pass_remote_unverified' &&
    r.reproduced === true && r.regression === true && r.cases === 6 && c.protectedPathsIntact === true &&
    c.compiled === true && c.originalPassed === true && digest(c.sourceHash) && c.testBlob === blobs[assertion] &&
    !!r.patch && hash(r.patch) === c.digest && p.verification?.phases.includes('local_passed');
}

// An observation is about the collected revision, never an attestation of the current branch or a candidate.
export function checkReceipt(run: Night, p: Poll) {
  const target = run.monitor?.target;
  const { ci, sonar } = p;
  const branch = target?.branch ?? 'main';
  const timely = (at: string) => p.completed !== null && p.decision && revision(p.head) &&
    receiptTime(at) >= p.started && receiptTime(at) <= p.completed && p.completed - receiptTime(at) <= 300_000;
  const workflow = !!ci && ci.source === 'github' && ci.branch === branch && ci.sha === p.head &&
    ci.headSha === p.head && ci.workflowId === (target?.workflowId ?? 457728724) && positive(ci.runId) &&
    positive(ci.attempt) && ci.retryAt === undefined && timely(ci.collectedAt) &&
    (ci.checkoutSha === undefined || ci.checkoutSha === p.head) && (target || (consistentJob(ci) && ci.runId !== seed.runId && ci.workflowPath === '.github/workflows/ci.yml' && ci.seeded === false)) &&
    ((ci.status === 'passed' && ci.reason === (target ? 'workflow_passed' : 'required_checks_passed')) ||
      (ci.status === 'failed' && ci.reason === (target ? 'workflow_failed' : 'required_checks_failed')));
  const gate = !!sonar && sonar.source === 'sonar' && sonar.sha === p.head && sonar.branch === branch &&
    !!sonar.projectKey && sonar.projectKey === (target?.project ?? projectKey) &&
    sonar.organization === (target?.organization ?? organization) && timely(sonar.collectedAt) && analysisKey(sonar.analysisId) &&
    sonar.retryAt === undefined && validConditions(sonar.gate, sonar.conditions) && distinctFindings(sonar.issues) && !!sonar.analyzedAt && receiptTime(sonar.analyzedAt) <= receiptTime(sonar.collectedAt) && validMeasures(sonar.metrics) &&
    ((sonar.status === 'passed' && sonar.gate === 'OK' && sonar.reason === 'gate_ok' && (sonar.metrics.ncloc ?? 0) > 0) ||
      (sonar.status === 'failed' && sonar.gate === 'ERROR' && sonar.reason === 'gate_error'));
  return { ci: workflow ? ci.status : 'unconfirmed', sonar: gate ? sonar.status : 'unconfirmed' } as const;
}

export function handover(run: Night, data: Projection) {
  const { activity: a, observations, queue, candidates, timeline, incidents, tirion, timing } = data;
  const latest = observations.at(-1);
  const branch = run.config.mode === 'fixture' ? seed.branch : run.monitor?.target.branch ?? 'main';
  const evidence = run.config.mode === 'fixture' ? 'synthetic worker · historical seeded failure' :
    run.config.mode === 'dry-run' ? 'offline dry run' : run.monitor?.synthetic || run.inputs === 'injected' ?
      'synthetic or injected inputs' : run.inputs === 'public' ? 'public observations · no unattended attestation' :
        'mixed or unknown inputs';
  const monitored = ['live', 'monitor'].includes(run.config.mode);
  const ci = latest?.binding.ci ?? 'unconfirmed';
  const sonar = latest?.binding.sonar ?? 'unconfirmed';
  const needsSonar = !run.monitor || !!run.monitor.target.project;
  const health = !monitored ? 'not monitored' : ci === 'failed' || sonar === 'failed' ? 'failure observed' :
    ci !== 'passed' || (needsSonar && sonar !== 'passed') ? 'inconclusive' : 'observed checks passed';
  const countEvents = (kind: string) => timeline.filter(e => e.kind === kind).length;
  const responses = countEvents('api.response');
  const attempts = responses + a.networkFailures + countEvents('api.aborted');
  requireFact(attempts <= a.apiReservations && a.repeatedObservations <= a.duplicates &&
    a.duplicates === countEvents('incident.duplicate'));
  if (run.reportAt !== undefined) requireFact(a.discovered === run.used.incidents &&
    countEvents('api.reserved') === a.apiReservations && a.scheduled === countEvents('poll.scheduled') &&
    a.completed === countEvents('poll.completed'));
  const local = candidates.filter(c => c.status === 'passed');
  const pending = incidents.filter(i => !i.resolution);
  const quarantined = pending.filter(i => i.final === 'quarantined');
  const ambiguous = tirion.outcome === 'ambiguous' || quarantined.length > 0;
  const gaps = !!(a.failed || a.interrupted || a.missed || timing.interruptions.length || data.run.stoppedBy === 'budget');
  const actions = queue.map(row => {
    const index = incidents.findIndex(i => i.id === row.incident);
    const item = incidents[index]!;
    return { ...row, evidence: `/incidents/${index}`, reason: `${item.title} · ${item.final}`,
      decision: item.final === 'quarantined' ? 'Reconcile writer ownership' : item.final === 'local_passed' ?
        'Accept for review or reject; no publication' : 'Assign investigation or document disposition',
      dependency: item.reference ?? 'Recover the original receipt' };
  });
  const first = ambiguous ? 'Reconcile the private worker ledger before any retry.' : actions[0]?.action ??
    (gaps || health === 'inconclusive' || data.run.status === 'incomplete' ? 'Confirm the last completed poll and restore missing observations.' :
      health === 'failure observed' ? 'Inspect the failed check for the observed SHA before scheduling more work.' :
        'No incident decision recorded. Keep the snapshot for comparison.');
  const limitations = [tirion.blocker, 'No candidate publication, remote verification or automatic merge in this workflow.',
    'Containment and credential isolation are not established by this report.',
    ...(run.config.mode === 'fixture' ? ['Synthetic worker; not a Tirion session or production repair.'] : []),
    ...(monitored && (ci === 'unconfirmed' || sonar === 'unconfirmed') ? ['Incomplete check binding. Do not infer branch health from raw statuses.'] : []),
    ...(gaps ? ['Coverage is incomplete. Elapsed time does not measure continuous monitoring.'] : []),
    ...(ambiguous ? ['An effect may be outstanding. Do not relaunch.'] : []),
    ...(a.apiReservations > attempts ? ['Some reservations have no transport receipt; actual dispatch count is unknown.'] : [])];
  const portfolio = { remotelyVerified: [] as string[], localOnly: local.filter(c => !c.simulated).map(c => c.candidateId),
    simulatedLocal: local.filter(c => c.simulated).map(c => c.candidateId),
    failed: candidates.filter(c => c.status === 'failed' && c.digest).map(c => c.candidateId),
    rejected: pending.filter(i => i.final === 'rejected').map(i => i.id),
    withheld: pending.filter(i => ['blocked', 'review', 'stale'].includes(i.final)).map(i => i.id),
    quarantined: quarantined.map(i => i.id) };
  const metrics = { plannedSlots: Math.ceil(timing.targetMs / data.config.intervalMs),
    repositoriesObserved: Number(monitored && observations.some(o => o.head)), uniqueIncidents: incidents.length,
    responses, transportAttemptsConfirmed: attempts, unconfirmedReservations: a.apiReservations - attempts,
    actualNetworkRequests: run.inputs === 'public' && !run.monitor?.synthetic && attempts === a.apiReservations ? attempts : null,
    modelReservations: run.used.modelRequests, workerRequests: tirion.modelRequests, localPasses: local.length,
    remotePasses: a.verified, completedRecoveredPolls: new Set(timeline.filter(e => e.kind === 'poll.recovered' && e.ref &&
      observations.some(p => p.epoch === e.ref && p.completed)).map(e => e.ref)).size };
  const phrase = (n: number, noun: string, plural = `${noun}s`) => `${n} ${n === 1 ? noun : plural}`;
  const claims = [
    { key: 'health', text: monitored ? `Last poll: ${health}. CI: ${ci}. SonarQube: ${sonar}. This is not a current-head guarantee.` : 'Branch health was not measured. No hosted check ran.',
      refs: [latest ? `/observations/${observations.length - 1}` : '/observations'] },
    { key: 'changes', text: `${phrase(data.revisionChanges.length, 'observed head change')}; ${phrase(a.discovered, 'new incident')}, ${a.carriedUnresolved} carried, ${phrase(a.decisions, 'open decision')}.`, refs: ['/revisionChanges','/incidents','/queue'] },
    { key: 'repair', text: `Candidates: ${a.generated}. Local passes: ${portfolio.simulatedLocal.length} simulated, ${portfolio.localOnly.length} live. Hosted passes: ${a.verified}.`, refs: ['/candidates','/observations','/tirion'] },
    { key: 'coverage', text: `Polls completed: ${a.completed}/${a.scheduled}. Collection failures: ${a.failed}. Missed slots: ${a.missed}. Unfinished: ${a.interrupted}.`, refs: ['/observations','/timeline','/timing','/run'] },
    { key: 'first', text: first, refs: ['/queue','/tirion','/observations','/timing','/run'] },
  ];
  const agents = [
    { agent: 'Watchtower', summary: `Scheduled intake: ${phrase(a.discovered, 'discovery', 'discoveries')}; ${phrase(a.duplicates, 'duplicate observation')} suppressed. No log investigation implied.`, refs: ['/incidents','/timeline'] },
    { agent: 'Diagnostician', summary: `${a.diagnoses} new diagnoses. Scheduled monitoring does not run model investigations; historical labels are not root causes.`, refs: ['/config/used','/incidents'] },
    { agent: 'Tirion', summary: `Worker receipts: ${a.genuineAttempts} live-mode, ${a.simulatedAttempts} stand-in. Tirion status: ${tirion.outcome.replaceAll('_', ' ')}.`, refs: ['/tirion','/observations'] },
    { agent: 'Verifier', summary: `Local passes: ${local.length}. Rejections: ${a.rejected}. No hosted candidate claim.`, refs: ['/candidates','/incidents'] },
    { agent: 'Reporter', summary: `${phrase(observations.length, 'poll record')} and ${phrase(timeline.length, 'event')}. Deterministic projection; no narrative inference.`, refs: ['/observations','/timeline'] },
  ];
  const watch = countEvents('patrol.watchtower'), triaged = countEvents('patrol.diagnostician');
  if (watch || triaged || observations.some(o => o.assessment)) {
    requireFact(watch <= observations.length && triaged <= watch && triaged === observations.filter(o => o.assessment).length);
    for (const [index, event] of timeline.entries()) {
      if (event.kind === 'patrol.watchtower' || event.kind === 'patrol.diagnostician') {
        const next = timeline[index + 1];
        requireFact(event.ref && next?.kind === 'omega.checkpoint' && next.ref === event.ref);
      }
    }
    agents[0]!.summary += ` ${watch} checkpointed Omega intake decisions.`;
    agents[1]!.summary += ` ${triaged} deterministic Omega review routes, not model diagnoses.`;
    agents[1]!.refs.push('/observations', '/timeline');
  }
  const snapshotAt = timeline.at(-1)?.at ?? data.run.finished ?? data.run.started;
  const generatedAt = run.reportAt === undefined ? null : new Date(run.reportAt).toISOString();
  const body = { schema: 'dawnproof.handover.v2', branch, evidence, snapshotAt, generatedAt, health, claims, agents, actions,
    portfolio, metrics, limitations };
  return { ...body, id: hash(JSON.stringify([data,body])) };
}
