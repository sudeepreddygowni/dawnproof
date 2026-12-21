import type { Morning } from './reporter.js';

const text = (value: unknown) => value == null ? 'unavailable' : String(value);
const code = (value: unknown) => value == null ? 'unavailable' : `\`${value}\``;

// No model or wall clock. The JSON and this projection share one evidence snapshot.
export function markdown(data: Morning) {
  const { run, activity, config, omega, tirion, handover: h } = data;
  const latest = data.observations.at(-1);
  const problems: string[] = [];
  if (activity.apiFailures) problems.push(`${activity.apiFailures} failed API calls, including ${activity.networkFailures} network failures.`);
  if (activity.missed || activity.interrupted || data.timing.interruptions.length) {
    problems.push(`${activity.missed} missed slots, ${activity.interrupted} incomplete polls and ${data.timing.interruptions.length} recorded interruptions. Do not count gaps as coverage.`);
  }
  if (run.stoppedBy !== 'window' && run.stoppedBy !== 'once') problems.push(`Stop reason: ${text(run.stoppedBy)}. Check the timeline before resuming.`);
  for (const source of ['ci', 'sonar'] as const) {
    const failed = data.observations.filter(p => p.binding[source] === 'failed').length;
    const unknown = data.observations.filter(p => p.binding[source] === 'unconfirmed').length;
    if (failed || unknown) problems.push(`${source === 'ci' ? 'CI' : 'SonarQube'}: ${failed} failed, ${unknown} unconfirmed. See per-poll receipts.`);
  }
  if (activity.rejected || h.portfolio.quarantined.length || h.portfolio.failed.length) {
    problems.push(`Repair: ${activity.rejected} rejected, ${h.portfolio.failed.length} failed, ${h.portfolio.quarantined.length} quarantined. Do not retry ambiguous work.`);
  }
  const lines = [
    '# Dawnproof · Morning Report', '',
    `**${run.status.replaceAll('_', ' ').toUpperCase()}** · ${code(run.id)} · ${code(run.provenance)}`, '',
    `**Evidence: ${h.evidence}.** ${code(data.repository)} · ${code(h.branch)} · Mode: ${code(run.mode)} · Unattended: **${run.unattended === null ? 'not attested' : 'no'}**`, '',
    '## Executive briefing', '',
    ...h.claims.map(c => `- ${c.key === 'first' ? '**First action:** ' : ''}${c.text} [${c.key}]`), '',
    '## What went wrong', '',
    ...(problems.length ? problems.map(p => `- ${p}`) : ['No check or transport failure recorded. This is not a security clearance.']), '',
    `Repair boundary: ${tirion.blocker} Credential safety and model failures are not independently measured here.`, '',
    '## Limits and safety', '', ...h.limitations.map(line => `- ${line}`), '',
    `Window: ${config.start} → ${config.end} · Possible slots: ${h.metrics.plannedSlots}. Snapshot generated ${text(h.generatedAt)}. Evidence through ${text(h.snapshotAt)}.`, '',
    `Started ${text(run.started)} · Finished ${text(run.finished)} · Elapsed: ${run.elapsedMs === null ? 'unavailable' : `${run.elapsedMs} ms`}`,
    '', `Stop: ${text(run.stoppedBy)} · Schedule: ${config.zone}, ${config.intervalMs / 1000}s interval.`, '',
    '> No model usage or cost inferred. A branch check does not verify an unpublished patch.', '',
    '## Prioritized morning actions', '',
  ];
  if (!data.queue.length) lines.push('No incident decisions recorded. Missing remote evidence is not a pass.', '');
  for (const [index, decision] of h.actions.entries()) {
    if (h.actions[index - 1]?.priority !== decision.priority) lines.push('', `### ${['', 'Immediate attention', 'Recommended review', 'Optional follow-up'][decision.priority]}`, '');
    const item = data.incidents.find(entry => entry.id === decision.incident)!;
    lines.push(`${index + 1}. **P${decision.priority} · ${item.title}** · ${item.location ?? item.source} · ${item.prior ? 'carried forward' : 'new'} · ${item.final}. ${decision.action} ${decision.decision}. Evidence: ${code(decision.dependency)} (${code(decision.evidence)}).`);
  }
  if (run.continuousMonitoring) {
    const timing = data.timing;
    lines.push('', '## Continuity', '',
      `Target: ${timing.targetMs} ms · observed active: ${text(timing.observedActiveMs)} ms · longest segment: ${text(timing.longestSegmentMs)} ms.`, '',
      `${timing.samples} observations · ${timing.interruptions.length} interruptions. Gaps are excluded. Presence or sleep of a person is not measured.`, '');
    for (const gap of timing.interruptions) lines.push(`- ${gap.at} · ${gap.reason}`);
  }
  lines.push('', '## Activity', '', '| Evidence | Count |', '| --- | ---: |',
    `| Polls completed / scheduled | ${activity.completed} / ${activity.scheduled} |`,
    `| Collection failures / interrupted / missed slots | ${activity.failed} / ${activity.interrupted} / ${activity.missed} |`,
    `| API reservations / failed transports or responses | ${activity.apiReservations} / ${activity.apiFailures} |`,
    `| Confirmed transport attempts / responses / uncertain reservations | ${h.metrics.transportAttemptsConfirmed} / ${h.metrics.responses} / ${h.metrics.unconfirmedReservations} |`,
    `| Actual network requests (not injected calls) | ${text(h.metrics.actualNetworkRequests)} |`,
    `| New incidents / previously unresolved | ${activity.discovered} / ${activity.carriedUnresolved} |`,
    `| Repeated observations / duplicate work suppressed | ${activity.repeatedObservations} / ${activity.duplicates} |`,
    `| Resolved with evidence / no longer observed | ${activity.resolved} / ${activity.noLongerObserved} |`,
    `| New diagnoses / repair attempts | ${activity.diagnoses} / ${activity.attempts} |`,
    `| Repair reservations / genuine starts / simulated starts | ${activity.repairReservations} / ${activity.genuineAttempts} / ${activity.simulatedAttempts} |`,
    `| Candidates generated / fully verified | ${activity.generated} / ${activity.verified} |`,
    `| Rejected / pending decisions | ${activity.rejected} / ${activity.decisions} |`, '',
    '## Agent activity', '', ...h.agents.map(row => `- **${row.agent}** — ${row.summary}`), '',
    '## Independent verification', '',
    'Each check shows its binding to the poll first. A raw result in parentheses is not independent verification.', '',
    run.mode === 'fixture' ? `Pinned historical input: ${code(latest?.head)}. No branch was polled.` :
      `Latest observed branch head: ${code(data.observations.findLast(row => row.head)?.head)}. No hosted result applies beyond its observed revision.`, '',
    '| Poll (UTC) | Hosted CI | SonarQube | Candidate |', '| --- | --- | --- | --- |');
  for (const row of data.observations) {
    const { ci, sonar } = row;
    lines.push(`| ${row.started} | ${ci ? `${row.binding.ci} (${ci.status} · ${text(ci.run)} / ${text(ci.attempt)} · ${text(ci.reason)})` : 'unavailable'} | ${sonar ? `${row.binding.sonar} (${sonar.status} · ${text(sonar.gate)} · ${text(sonar.reason)})` : 'unavailable'} | ${row.verification.state} |`);
  }
  if (!latest) lines.push('', 'No poll receipts.');
  if (data.observations.some(row => row.verification.state === 'remote_unavailable')) {
    lines.push('', 'Hosted verification unavailable. Reconcile the candidate with a separate publication receipt, checkout and analysis before accepting it.');
  }
  if (latest?.ci) lines.push('', `Workflow ${code(latest.ci.workflow)} · ${code(latest.ci.sha)} · observed ${text(latest.ci.collected)}.`);
  const quality = latest?.sonar;
  if (quality) {
    lines.push('', `**${quality.project}** · ${quality.branch} · analysis ${code(quality.analysis)}`,
      '', `Revision ${code(quality.revision)} · analyzed ${text(quality.analyzed)} · collected ${text(quality.collected)}.`, '',
      `Non-comment lines: ${text(quality.metrics.ncloc)} · Coverage: ${quality.metrics.coverage == null ? 'unavailable' : `${quality.metrics.coverage}%`} · Open issues: ${text(quality.openIssues)}.`, '',
      `Reported vulnerabilities: ${text(quality.metrics.vulnerabilities)} · security hotspots: ${text(quality.metrics.security_hotspots)}. These are analysis metrics, not a security clearance.`);
  }
  if (quality && latest?.binding.sonar !== 'unconfirmed') {
    lines.push('', '### Quality gate evidence', '',
      `Reliability / security / maintainability (1 best, 5 worst): ${text(quality.metrics.reliability_rating)} / ${text(quality.metrics.security_rating)} / ${text(quality.metrics.sqale_rating)}.`, '',
      `Analysis age at collection: ${Date.parse(quality.collected!) - Date.parse(quality.analyzed!)} ms. Branch evidence only.`, '');
    for (const c of quality.conditions ?? []) {
      lines.push(`- ${code(c.metricKey)}: ${c.status} · ${c.actualValue} (fails if ${c.comparator === 'GT' ? 'above' : 'below'} ${c.errorThreshold})`);
    }
    if (!quality.conditions?.length) lines.push('No supported condition breakdown available.');
  }
  const reviews = data.observations.flatMap(o => o.assessment ? [o.assessment] : []);
  if (reviews.length) {
    lines.push('', '## Read-only investigation', '',
      'Watchtower → Diagnostician · deterministic Omega policies. No LLM inference or root cause asserted. Persistence compares consecutive bound snapshots; absence is not resolution.', '',
      '| UTC | Gate before → now | Open / persistent | Next check |', '| --- | --- | --- | --- |');
    for (const { selection: s, action } of reviews) {
      lines.push(`| ${new Date(s.at).toISOString()} | ${text(s.priorGate)} → ${s.sonar} | ${text(s.findings)} / ${text(s.persistent)} | ${action.replaceAll('_', ' ')} |`);
    }
  }
  for (const change of data.revisionChanges) lines.push('', `Head at ${code(change.epoch)}: ${code(change.from)} → ${code(change.to)}.`);
  lines.push('', '## Incident evidence', '');
  if (!data.incidents.length) lines.push('No new incident records.', '');
  for (const item of data.incidents) {
    lines.push(`### ${item.title}`, '', `${code(item.id)} · ${text(item.discovered)} · ${item.source}`,
      '', `Original: ${code(item.originalRevision)} · Last recorded: ${code(item.lastSeenRevision)} at ${text(item.lastSeenAt)} · Poll: ${code(item.epoch)} · Evidence: ${code(item.reference)}`,
      '', `Impact: ${text(item.impact)} · Severity: ${text(item.severity)} · Location: ${code(item.location)}`,
      '', `Diagnosis: ${text(item.diagnosis)} · Policy: ${item.decision} · Authorized scope: ${item.scope.join(', ') || 'none'}.`,
      '', `Repeated ${item.repeated} times. Final: **${item.final}**. ${item.action}`,
      item.resolution ? `Resolution receipt: ${code(item.resolution.reference)} · ${item.resolution.at}` : '');
  }
  lines.push('', '## Repair portfolio', '', '| Disposition | Count |', '| --- | ---: |',
    ...Object.entries(h.portfolio).map(([key, ids]) => `| ${key.replace(/[A-Z]/g, c => ` ${c.toLowerCase()}`)} | ${ids.length} |`), '',
    'Failures and rejections can overlap. Withheld means an open incident without an accepted candidate.', '');
  for (const candidate of data.candidates) {
    lines.push(`### ${candidate.simulated ? 'Simulated' : 'Live'} candidate · ${text(candidate.outcome)}`, '',
      `Attempt ${code(candidate.candidateId)} · supervisor ${code(candidate.supervisor)} · ${text(candidate.durationMs)} ms`, '',
      `Strategy: restore the intentionally seeded currency behavior within the source-only scope. Base ${code(candidate.sourceRevision)}.`, '',
      `Patch ${code(candidate.digest)} · source ${code(candidate.sourceHash)} · test blob ${code(candidate.testBlob)}`, '',
      `Files: ${candidate.files.join(', ') || 'none'} · publication: ${candidate.publication}.`, '',
      `Original failure reproduced: ${text(candidate.reproduced)} · compiled: ${candidate.compiled} · original assertions: ${candidate.originalPassed} · protected paths: ${candidate.protectedPathsIntact}.`, '',
      `Boundary regressions: ${text(candidate.regression)} · cases: ${text(candidate.cases)}.`, '',
      `Repair checkpoints: ${text(candidate.checkpoints)} · resumes: ${text(candidate.resumes)}.`, '');
    lines.push(`Plan digest: ${code(candidate.planDigest)} · candidate check processes: ${text(candidate.checkMs)} ms.`, '');
    if (candidate.feedback) lines.push(`Decision: ${code(candidate.feedback.action)} · ${code(candidate.feedback.reason)}. Next: ${code(candidate.feedback.next)}. No retry.`, '',
      `Failed checks recorded: ${candidate.feedback.failedChecks.join(', ') || 'none'} · repair ledger sequences: ${candidate.feedback.events.join(', ')}.`, '');
    if (candidate.patch) lines.push('```diff', candidate.patch.trimEnd(), '```', '');
  }
  lines.push('## Execution and recovery', '',
    `Omega: ${omega.workflows.length} poll workflows, ${omega.checkpoints} checkpoints, ${omega.resumes} resume events, ${omega.recovered} recovery attempts, ${h.metrics.completedRecoveredPolls} distinct recovered polls completed.`, '',
    `Tirion: **${tirion.outcome}** · ${tirion.runtimeAttempts} genuine attempts · ${activity.simulatedAttempts} simulated attempts · tools: ${tirion.permittedTools.map(code).join(', ')}.`, '',
    `Session ${code(tirion.session)} · provider ${code(tirion.provider)} · model ${code(tirion.model)} · exit ${text(tirion.exit)}.`, '',
    `Requests: ${text(tirion.modelRequests)} · tokens in/out: ${text(tirion.inputTokens)} / ${text(tirion.outputTokens)} · estimated USD micros: ${text(tirion.cost)}.`, '',
    '| Budget | Reserved / limit |', '| --- | ---: |');
  for (const key of Object.keys(config.limits) as (keyof typeof config.limits)[]) {
    lines.push(`| ${key} | ${config.used[key]} / ${config.limits[key]} |`);
  }
  lines.push('', `Budget events: ${omega.budgetEvents}. Runtime ceiling: ${config.runtimeLimitMs} ms.`, '',
    '### Workflow and recovery references', '');
  for (const event of data.timeline.filter(e => !e.kind?.startsWith('api.res') && e.kind !== 'omega.checkpoint' && e.kind !== 'heartbeat')) {
    lines.push(`- #${event.sequence} · ${event.at} · ${code(event.kind)}${event.ref ? ` · ${code(event.ref)}` : ''}`);
  }
  lines.push('', '### Evidence index', '', `Report ${code(h.id)} · ${code(h.schema)} · envelope ${code(data.schema)}.`, '',
    'Paths point into the full Morning Report JSON. Timeline numbers follow durable write order, even across clock changes.', '',
    ...h.claims.map(c => `- [${c.key}] ${c.refs.map(code).join(', ')}`), '',
    'Checkpoint IDs and budget events: `/timeline`. Per-poll receipts: `/observations`. Usage and session: `/tirion`.', '');
  return lines.join('\n');
}
