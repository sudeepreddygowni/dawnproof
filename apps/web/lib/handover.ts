import { branch, collected, duration, human, latest, source, stamp, type Report } from './evidence.ts';

export function summary(r: Report) {
  const a = r.activity;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  return `${a.completed} of ${a.scheduled} polls finished. ${count(a.failed, 'collection')} failed. ${count(a.discovered, 'new incident')} and ${a.carriedUnresolved} unresolved from earlier shifts. ${count(a.attempts, 'repair attempt')}, ${count(a.verified, 'candidate')} verified.`;
}
export function risks(r: Report) {
  const last = latest(r),
    failures = r.timeline.filter((e) => e.kind === 'api.http_failure');
  const gate = r.observations.findLast((o) => o.sonar?.gate)?.sonar;
  return [
    ...failures.map(
      (e) =>
        `HTTP ${e.ref ?? 'failure'} at ${stamp(e.at)}. Check provider limits before collecting again.`,
    ),
    !last?.head && 'No final head receipt. Collect fresh evidence before making a decision.',
    gate?.gate === 'ERROR' &&
      `Last collected quality gate failed (${stamp(gate.collected)}). Review the analysis and recheck after a separately approved publication.`,
    r.activity.missed > 0 && `${r.activity.missed} missed polls. Inspect the schedule.`,
    r.timing.interruptions.length > 0 && 'Continuity interrupted. Check the recorded gaps.',
    r.tirion.blocker,
  ].filter((v): v is string => typeof v === 'string');
}
export function handover(r: Report, local: boolean) {
  // No Markdown input, embedded HTML, links or worker prose. Identifiers are
  // restricted to the adapter's safe alphabet before interpolation.
  return [
    '# Morning Report',
    `${source(r, local)} · ${r.run.id} · ${r.schema} · ${r.run.mode}`,
    `${r.repository} / ${branch(r)} · Snapshot ${stamp(collected(r))} · Not live`,
    `${stamp(r.run.started)} → ${stamp(r.run.finished)} · ${human(r.run.status)}`,
    '## Executive summary',
    summary(r),
    `Active: ${duration(r.timing.observedActiveMs)} / planned ${duration(r.timing.targetMs)} · ${r.timing.samples} samples`,
    `Omega: ${r.omega.checkpoints} checkpoints, ${r.omega.resumes} resumes, ${r.omega.recovered} recovered polls. API: ${r.activity.apiReservations}/${r.config.limits.apiRequests}.`,
    ...r.timing.interruptions.map((g) => `${g.at}: ${g.reason}`),
    '## Human review',
    ...r.queue.map(
      (q) => `- P${q.priority} ${r.incidents.find((i) => i.id === q.incident)?.title}: ${q.action}`,
    ),
    '## Risks and next actions',
    ...risks(r).map((s) => `- ${s}`),
    '## Verification receipts',
    ...r.observations.map(
      (o) =>
        `- ${o.started} · ${o.head ?? 'No head'} · CI ${o.ci?.run ?? '—'} ${human(o.ci?.status)} · Sonar ${o.sonar?.analysis ?? '—'} ${human(o.sonar?.gate)} · local ${human(o.candidate?.status)} · verifier ${human(o.verification.state)}`,
    ),
    '## References',
    ...r.omega.workflows,
    ...r.incidents.map((i) => `${i.id}: ${i.reference ?? 'Unavailable'}`),
    '',
  ].join('\n\n');
}
export function download(r: Report, local: boolean, format: 'md' | 'json') {
  const body =
    format === 'md'
      ? handover(r, local)
      : JSON.stringify(
          { source: source(r, local), collectedAt: collected(r), freshness: 'snapshot_not_live', ...r },
          null,
          2,
        );
  const url = URL.createObjectURL(
    new Blob([body], { type: format === 'md' ? 'text/markdown' : 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = `${r.run.id}.${format}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
