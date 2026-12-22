import { hash } from './fixture.js';
import { continuity, failedPoll } from './heartbeat.js';
import { verifyAssessment } from './patrol.js';
import { repository } from './github-http.js';
import type { Night } from './night-state.js';
import { candidateReport, tirionReport } from './repair-report.js';
import type { Incident, Phase } from './verification.js';
import { analysisKey, digest, revision, verify } from './verification.js';
import { handover, validateSnapshot, supportedCandidate, checkReceipt } from './handover.js';

const iso = (at: number | null) => at === null ? null : new Date(at).toISOString();
const safe = (v: unknown) => typeof v === 'string' && /^[\w.:-]{1,128}$/.test(v) &&
  !/gh[pousr]_|github_pat_|gsk_|sk-|secret|token|password|bearer/i.test(v) ? v : null;
const date = (v?: string | null) => v && Number.isFinite(Date.parse(v)) ? iso(Date.parse(v)) : null;
const metricNames = ['ncloc', 'coverage', 'lines_to_cover', 'uncovered_lines', 'bugs', 'vulnerabilities',
  'code_smells', 'violations', 'security_hotspots', 'duplicated_lines_density'];
function action(item: Incident) {
  if (item.state === 'stale') return 'Refresh the branch head and collect new evidence.';
  if (item.state === 'quarantined') return 'Reconcile the launch claim. Do not relaunch.';
  if (item.state === 'local_passed') return item.eligibility === 'fixture_only' ? 'Review the simulated patch only. No publication.'
    : 'Review the local candidate. Publication requires independent approval; no hosted pass yet.';
  if (item.eligibility === 'seed_review' && item.state === 'blocked') return 'Check containment, authorization and current seed evidence.';
  if (item.state === 'rejected') return 'Compare the failed verification with the original assertion and boundary checks before reconsidering the diagnosis.';
  if (item.source === 'sonar') return item.impact === 'VULNERABILITY'
    ? 'Assign the finding to a security reviewer. Confirm exposure at the cited revision before editing.'
    : 'Open the cited analysis, confirm the rule and affected location, and assign a reviewer. Automated edits are disabled.';
  if (item.category === 'workflow_failure') return 'Inspect the failed job and attempt at this revision. Rule out infrastructure, permissions and flaky tests before isolated reproduction. No repair authorized.';
  if (item.eligibility === 'diagnosis') return 'Review the evidence before authorizing diagnosis. Repair is disabled.';
  return 'Triage manually. This category or path is outside the autonomous repair policy.';
}

// Project only typed evidence. Never return SQLite snapshots, model prose,
// provider errors, tool arguments, issue messages, credentials or raw logs.
function project(run: Night) {
  validateSnapshot(run);
  const { config, polls, events } = run;
  const timeline = events.map((event, index) => ({ sequence: index + 1, at: iso(event.at),
    kind: safe(event.kind), ref: safe(event.ref) }));
  const count = (kind: string) => timeline.filter(event => event.kind === kind).length;
  const observations = polls.map(p => {
    const { ci, sonar, verification } = p;
    const candidate = supportedCandidate(run, p) ? verification?.candidate : null;
    const binding = checkReceipt(run, p);
    // Night runs never publish. A saved phase cannot substitute for a separate
    // publication receipt, even if the monitored branch happens to be green.
    const evaluated = date(verification?.verifiedAt);
    const replay = evaluated ? verify(candidate ?? null, 'main', Date.parse(evaluated)) : null;
    const unsupported = !!verification && (!replay || !!(verification.candidate && !candidate) ||
      verification.state !== replay.state || JSON.stringify(verification.phases) !== JSON.stringify(replay.phases));
    const metrics = Object.fromEntries(metricNames.map(key => {
      const value = sonar?.metrics[key];
      return [key, typeof value === 'number' && Number.isFinite(value) ? value : null];
    }));
    const assessment = verifyAssessment(run, p);
    for (const rating of ['reliability_rating', 'security_rating', 'sqale_rating']) {
      if (binding.sonar !== 'unconfirmed' && sonar?.metrics[rating] !== undefined) metrics[rating] = sonar.metrics[rating];
    }
    return { ...(assessment && { assessment }), epoch: safe(p.epoch), binding, started: iso(p.started), completed: iso(p.completed), head: revision(p.head) ? p.head : null,
      ci: ci ? { run: ci.runId, attempt: ci.attempt, workflow: ci.workflowId, sha: revision(ci.sha) ? ci.sha : null,
        collected: date(ci.collectedAt), status: ci.status, reason: safe(ci.reason) } : null,
      sonar: sonar ? { project: run.monitor?.target.project ?? 'sudeepreddygowni_dawnproof', branch: run.monitor?.target.branch ?? 'main',
        analysis: analysisKey(sonar.analysisId) ? safe(sonar.analysisId) : null, analyzed: date(sonar.analyzedAt),
        revision: revision(sonar.sha) ? sonar.sha : null, collected: date(sonar.collectedAt),
        gate: safe(sonar.gate), status: sonar.status, reason: safe(sonar.reason), metrics,
        ...(binding.sonar !== 'unconfirmed' && sonar.conditions && { conditions: sonar.conditions }),
        openIssues: ['gate_error', 'gate_ok', 'neutral_gate', 'no_code'].includes(sonar.reason) ? sonar.issues.length : null } : null,
      seedCheck: p.seedCheck ? { run: p.seedCheck.runId, attempt: p.seedCheck.attempt, status: p.seedCheck.status,
        reason: safe(p.seedCheck.reason), collected: date(p.seedCheck.collectedAt) } : null,
      candidate: candidate && !unsupported ? { ...candidateReport(p, candidate), supervisor: safe(p.repair?.supervisorId),
        outcome: safe(p.repair?.outcome), checkpoints: p.repair?.checkpoints ?? null, resumes: p.repair?.resumed ?? null } : null,
      verification: unsupported ? { state: 'remote_unavailable' as Phase, phases: ['remote_unavailable'] as Phase[], evaluated: null }
        : { state: verification?.state ?? 'not_started' as Phase, phases: verification?.phases ?? [],
          evaluated: date(verification?.verifiedAt) } };
  });
  const carried = run.carried ?? [];
  const completeScans = polls.filter(p => p.decision && p.sonar && p.sonar.sha === p.head &&
    ['gate_error', 'gate_ok', 'neutral_gate', 'no_code'].includes(p.sonar.reason));
  const latestScan = completeScans.at(-1)?.sonar;
  const repeated = new Map<string, number>();
  for (const event of events) {
    if (event.kind === 'incident.duplicate' && event.ref) repeated.set(event.ref, (repeated.get(event.ref) ?? 0) + 1);
  }
  const incidents = [...run.incidents, ...carried].map(item => {
    const receipt = observations.find(p => p.candidate?.candidateId === item.key) ??
      observations.findLast(p => p.head === item.revision && (item.source === 'sonar'
        ? p.sonar?.analysis && item.reference.startsWith(`analysis:${p.sonar.analysis}:`)
        : p.ci && item.reference === `workflow:${p.ci.workflow}:run:${p.ci.run}:attempt:${p.ci.attempt}`));
    const prior = carried.includes(item);
    // A resumed run can inherit decisions discovered after its last scan.
    // Older evidence cannot establish that a newer finding disappeared.
    const observed = item.source === 'sonar' && latestScan && Date.parse(latestScan.collectedAt) >= Date.parse(item.discoveredAt)
      ? latestScan.issues.some(issue => item.reference.endsWith(`:issue:${hash(issue.key)}`)) : null;
    const lastSighting = item.source === 'sonar' ? completeScans.findLast(scan =>
      Date.parse(scan.sonar!.collectedAt) >= Date.parse(item.discoveredAt) &&
      scan.sonar!.issues.some(issue => item.reference.endsWith(`:issue:${hash(issue.key)}`))) : null;
    const noLongerObserved = observed === false;
    const resolution = item.resolution ? { at: date(item.resolution.at), reference: safe(item.resolution.reference) } : null;
    const localProof = receipt?.candidate?.candidateId === item.key && receipt.candidate.status === 'passed';
    const unproven = item.state === 'local_passed' && !localProof;
    const priority = item.state === 'quarantined' || item.impact === 'BUG' || item.impact === 'VULNERABILITY' ||
      ['CRITICAL','BLOCKER','HIGH'].includes(item.severity ?? '') || item.category === 'workflow_failure' ? 1
      : noLongerObserved ? 3 : 2;
    return { id: item.key, source: item.source, originalRevision: item.revision, discovered: date(item.discoveredAt),
      prior, repeated: repeated.get(item.key) ?? 0, noLongerObserved, resolution, priority,
      lastSeenRevision: lastSighting?.sonar?.sha ?? item.revision,
      lastSeenAt: item.category === 'seeded_assertion' ? date(item.discoveredAt) :
        date(lastSighting?.sonar?.collectedAt) ?? (item.source === 'github' ? receipt?.ci?.collected : null) ?? date(item.discoveredAt),
      title: item.category === 'seeded_assertion' ? `Seeded currency assertion (${item.eligibility === 'fixture_only' ? 'fixture' : 'controlled target'})` : item.source === 'sonar'
        ? `SonarQube ${safe(item.category) ?? 'finding'}` : run.monitor ? 'Monitored workflow failed' : 'Workflow failure reported',
      reference: /^analysis:[\w-]{1,128}:issue:[a-f0-9]{64}$/.test(item.reference) && analysisKey(item.reference.split(':')[1])
        ? item.reference : safe(item.reference), severity: safe(item.severity), impact: safe(item.impact),
      location: item.location && /^src\/(github|evidence|currency|calculation)\.ts(:\d+)?$/.test(item.location) ? item.location : null,
      scope: item.scope.filter(path => path === 'src/currency.ts'), decision: item.eligibility,
      diagnosis: item.eligibility === 'fixture_only' ? 'Historical test classification; replay only' :
        item.eligibility === 'seed_review' ? 'Reviewed historical test classification; medium confidence, not a new inference' : null,
      epoch: lastSighting ? safe(lastSighting.epoch) : receipt?.epoch ?? null,
      category: safe(item.category), final: resolution ? 'resolved' : unproven ? 'review' : item.state,
      action: resolution ? 'Confirmed by a later successful attempt of the same run and revision.'
        : unproven ? 'Reconcile the original verification receipt before accepting this candidate.'
        : noLongerObserved ? 'Not seen in the latest complete analysis. Confirm disposition; no repair inferred.' : action(item) };
  });
  const candidates = observations.flatMap(row => row.candidate ? [row.candidate] : []);
  const queue = incidents.filter(row => !row.resolution).map(row => ({ incident: row.id, action: row.action, priority: row.priority }))
    .sort((a, b) => a.priority - b.priority || a.incident.localeCompare(b.incident));
  const remote = config.mode === 'monitor' || config.mode === 'live';
  const failures = remote ? polls.filter(p => p.completed !== null && failedPoll(p)).length : 0;
  const heartbeats = (run.beats ?? []).map(beat => ({ run: config.id, at: iso(beat.at), next: iso(beat.next),
    instance: safe(beat.instance), elapsedMs: beat.elapsedMs, state: beat.state, lastCompleted: safe(beat.lastCompleted),
    completed: beat.completed, failed: beat.failed, incidents: beat.incidents, remainingRequests: beat.remainingRequests,
    blockers: beat.blockers.map(safe).filter(value => value !== null), interruption: beat.interruption }));
  const timing = continuity(run);
  const heads = observations.flatMap((p, index) => p.head && index && p.head !== observations[index - 1]?.head
    && observations[index - 1]?.head ? [{ epoch: p.epoch, from: observations[index - 1]?.head, to: p.head }] : []);
  const interrupted = polls.filter(p => p.completed === null).length;
  const tirion = tirionReport(config.mode === 'live', polls);
  const review = tirion.outcome === 'ambiguous' || interrupted > 0 || (remote && !polls.length) || queue.length > 0 || failures > 0 ||
    count('poll.missed') > 0 || timing.interruptions.length > 0 || run.stop === 'budget' || count('repair.blocked') > 0 ||
    count('head.unavailable') > 0 || observations.some(p => (p.ci && p.ci.status !== 'passed') ||
      p.verification.state === 'remote_unavailable' || (p.sonar && p.sonar.status !== 'passed'));
  const status = run.finished === null ? 'incomplete' : run.stop === 'shutdown' || run.stop === 'runtime' ? 'stopped'
    : review ? 'review_required' : 'completed';
  return {
    schema: config.mode === 'live' ? 'dawnproof.morning.v3' as const : 'dawnproof.morning.v2' as const,
    repository: run.monitor?.target.repository ?? repository, timing, heartbeats, revisionChanges: heads,
    run: { id: config.id, mode: config.mode, status, started: iso(run.started), finished: iso(run.finished),
      elapsedMs: run.finished === null || run.finished < run.started ? null : run.finished - run.started, stoppedBy: run.stop,
      unattended: run.beats ? null : false, continuousMonitoring: !!run.beats,
      // Legacy consumers strip the handover block. A mixed or injected shift
      // must not become a public observation after that projection.
      provenance: config.mode === 'monitor' && (run.monitor?.synthetic || run.inputs === 'injected' || run.inputs === 'mixed')
        ? 'synthetic_monitoring' :
        config.mode === 'fixture' ? 'synthetic_repair_historical_input' :
        config.mode === 'dry-run' ? 'offline_dry_run' : config.mode === 'live' ? 'bounded_seed_policy' : 'read_only_monitoring' },
    activity: { scheduled: polls.length, completed: polls.filter(p => p.completed !== null).length,
      failed: failures, missed: count('poll.missed'), interrupted,
      apiReservations: run.used.apiRequests, apiFailures: count('api.http_failure') + count('api.network_failure'),
      networkFailures: count('api.network_failure'), discovered: run.incidents.length,
      carriedUnresolved: incidents.filter(i => i.prior && !i.resolution).length,
      repeatedObservations: incidents.reduce((n, item) => n + item.repeated, 0),
      resolved: incidents.filter(i => i.resolution).length, noLongerObserved: incidents.filter(i => i.noLongerObserved).length,
      duplicates: run.duplicates, diagnoses: run.used.diagnoses,
      repairReservations: run.used.repairs, attempts: polls.filter(p => p.repair?.workerStarted).length,
      simulatedAttempts: config.mode === 'fixture' ? polls.filter(p => p.repair?.workerStarted).length : 0,
      genuineAttempts: tirion.runtimeAttempts,
      generated: candidates.filter(c => c.digest).length, verified: observations.filter(p => p.verification.state === 'verified').length,
      rejected: incidents.filter(i => i.final === 'rejected').length, decisions: queue.length },
    config: { zone: config.zone, start: config.start, end: config.end, intervalMs: config.intervalMs,
      concurrency: config.concurrency, runtimeLimitMs: config.maxRuntimeMs, limits: config.limits, used: run.used,
      nextEligible: run.finished === null ? iso(Math.max(run.nextAt, run.cooldown)) : null },
    omega: { workflows: timeline.filter(e => e.kind === 'omega.workflow').map(e => e.ref),
      checkpoints: count('omega.checkpoint'), resumes: count('omega.resume'), recovered: count('poll.recovered'),
      budgetEvents: timeline.filter(e => e.kind?.startsWith('budget.')).length },
    tirion,
    incidents, observations, candidates, timeline, queue,
  };
}

export type Projection = ReturnType<typeof project>;
export function report(run: Night) {
  const data = project(run);
  return { ...data, handover: handover(run, data) };
}

// Always rebuild from the independent ledger, not a digest supplied by an exporter.
export function validateReport(snapshot: Night, value: unknown) {
  const expected = report(snapshot);
  if (!digest(expected.handover.id) || JSON.stringify(expected) !== JSON.stringify(value)) {
    throw new Error('Report does not match the evidence snapshot');
  }
  return expected;
}
export type Morning = ReturnType<typeof report>;
export type Dashboard = Omit<Morning, 'timeline' | 'heartbeats'>;
