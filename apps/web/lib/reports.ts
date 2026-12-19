import type { Incident, Summary, Target } from './control.ts';
import { morningFor, type Report } from './evidence.ts';
import { Problem } from './errors.ts';
import { synthetic } from './database.ts';
import type { Identity } from './identity.ts';
import { digest, missing, owned, transition, type Space, type Ticket } from './store.ts';

function invalid(): never {
  throw new Problem(422, 'Report did not match this monitoring shift.');
}
function validate(cmd: Ticket, raw: unknown, now: number) {
  const parsed = morningFor(cmd.target, synthetic()).safeParse(raw);
  if (!parsed.success) invalid();
  const r = parsed.data;
  const { run, config, activity } = r;
  const { zone, intervalMs, incidents, apiRequests } = cmd.limits;
  if (
    run.id !== cmd.id ||
    run.mode !== 'monitor' ||
    !run.finished ||
    !run.stoppedBy ||
    run.status === 'incomplete' ||
    Date.parse(run.started) < cmd.start ||
    Date.parse(run.started) >= cmd.end ||
    Date.parse(run.finished) > now + 30000 ||
    Date.parse(run.finished) - Date.parse(run.started) !== run.elapsedMs ||
    Date.parse(config.start) !== cmd.start ||
    Date.parse(config.end) !== cmd.end ||
    config.zone !== zone ||
    config.intervalMs !== intervalMs ||
    config.limits.incidents !== incidents ||
    config.limits.apiRequests !== apiRequests ||
    config.used.incidents > incidents ||
    config.used.apiRequests > apiRequests ||
    [config.limits, config.used].some((c) => c.repairs || c.diagnoses || c.modelRequests) ||
    activity.attempts ||
    activity.generated ||
    activity.verified ||
    activity.diagnoses ||
    r.observations.some(
      (p) =>
        p.candidate ||
        p.verification.state !== 'not_started' ||
        (p.ci?.run && p.ci.workflow !== cmd.target.workflowId) ||
        (p.ci?.status === 'passed' && (!p.head || p.ci.sha !== p.head || !p.ci.run)) ||
        (p.sonar?.status === 'passed' &&
          (!p.head ||
            p.sonar.revision !== p.head ||
            !p.sonar.analysis ||
            !p.sonar.analyzed ||
            !p.sonar.collected ||
            Date.parse(p.sonar.analyzed) > Date.parse(p.sonar.collected) ||
            p.sonar.gate !== 'OK')),
    )
  )
    invalid();
  const report: Summary = {
    run: { ...run, finished: run.finished, elapsedMs: run.elapsedMs, stoppedBy: run.stoppedBy },
    activity,
    timing: r.timing,
    omega: r.omega,
    observations: r.observations.map(({ head, completed, ci, sonar }) => ({
      head,
      completed,
      ci,
      sonar: sonar && {
        ...sonar,
        metrics: Object.fromEntries(Object.entries(sonar.metrics).map(([k, v]) => [k, v ?? null])),
      },
    })),
    timeline: r.timeline.map(({ kind, at, ref }) => ({
      kind: kind ?? 'unavailable',
      at,
      ref: kind?.startsWith('heartbeat') ? null : ref,
    })),
  };
  return { report, issues: r.incidents };
}
type Archive = { source: string; target: Target; report: Summary; incidents: Incident[] };
async function merge(
  space: Space,
  cmd: Ticket,
  issues: Report['incidents'][number][],
  report: Summary,
) {
  const { id, db } = space;
  const rows = await db('SELECT id,body FROM incidents WHERE workspace=$1', [id]);
  const prior = new Map(rows.map((r) => [r.id, JSON.parse(String(r.body)) as Incident]));
  const result: Incident[] = [];
  const { repository, branch } = cmd.target;
  for (const item of issues) {
    if (
      !item.discovered ||
      item.diagnosis ||
      !['review', 'blocked', 'stale', 'resolved'].includes(item.final)
    )
      invalid();
    const key = digest(
      JSON.stringify([
        cmd.target.repositoryId,
        branch,
        cmd.target.project,
        cmd.target.workflowId,
        item.id,
      ]),
    );
    const old = prior.get(key);
    const duplicate = report.timeline.findLast(
      (e) => e.kind === 'incident.duplicate' && e.ref === item.id,
    );
    const issue: Incident = {
      id: key,
      source: item.source,
      title: item.title,
      severity: item.severity ?? null,
      reference: item.reference,
      originalRevision: item.originalRevision,
      discovered: item.discovered,
      lastSeen: duplicate?.at ?? old?.lastSeen ?? item.discovered,
      final: item.final,
      action: item.action,
      diagnosis: null,
      prior: item.prior,
      noLongerObserved: item.noLongerObserved,
      acknowledged: old?.acknowledged ?? null,
      shift: cmd.id,
      repository,
      branch,
    };
    if (
      old &&
      (old.originalRevision !== issue.originalRevision ||
        old.source !== issue.source ||
        old.discovered !== issue.discovered)
    )
      invalid();
    await db(
      'INSERT INTO incidents(workspace,id,body) VALUES($1,$2,$3) ON CONFLICT(workspace,id) DO UPDATE SET body=excluded.body',
      [id, key, JSON.stringify(issue)],
    );
    await db(
      'INSERT INTO incident_history(workspace,incident,command,observed,disposition) VALUES($1,$2,$3,$4,$5)',
      [id, key, cmd.id, space.now, issue.final],
    );
    result.push(issue);
  }
  return result;
}
export async function finish(space: Space, cmd: Ticket, raw: unknown) {
  const { report, issues } = validate(cmd, raw, space.now);
  const incidents = await merge(space, cmd, issues, report);
  const archive: Archive = {
    source: synthetic()
      ? 'Synthetic inputs · native Omega'
      : 'Runner observation · monitoring only',
    target: cmd.target,
    report,
    incidents,
  };
  await space.db('INSERT INTO reports(workspace,command,body) VALUES($1,$2,$3)', [
    space.id,
    cmd.id,
    JSON.stringify(archive),
  ]);
  transition(
    cmd,
    report.run.status === 'stopped' ? 'stopped' : 'completed',
    space.now,
    report.run.status,
  );
}
function markdown({ source, target, report: r, incidents }: Archive) {
  return [
    '# Morning Report',
    source,
    `${target.repository} / ${target.branch} · ${r.run.id}`,
    `${r.run.started} → ${r.run.finished} · ${r.run.status} · ${r.run.stoppedBy}`,
    `Elapsed ${r.run.elapsedMs} ms · observed active (ms): ${r.timing.observedActiveMs ?? 'not sampled'}`,
    `Longest observed segment (ms): ${r.timing.longestSegmentMs ?? 'not sampled'}`,
    '## Activity',
    ...Object.entries(r.activity).map(([k, v]) => `- ${k}: ${v}`),
    `Omega: ${r.omega.checkpoints} checkpoints · ${r.omega.resumes} resumes · ${r.omega.recovered} recovered`,
    ...r.omega.workflows,
    '## Review · diagnosis and repair disabled',
    ...incidents.map((i) => `- ${i.title} · ${i.reference ?? i.id} · ${i.final}: ${i.action}`),
    '## Observations',
    ...r.observations.map(
      (o) =>
        `- ${o.head ?? 'Unknown revision'} · CI ${o.ci?.run ?? '—'} ${o.ci?.status ?? 'unavailable'} · Sonar ${o.sonar?.analysis ?? '—'} ${o.sonar?.status ?? 'unavailable'} ${o.sonar?.gate ?? '—'}`,
    ),
    '## Timeline',
    ...r.timing.interruptions.map((g) => `- ${g.at} ${g.reason}`),
    ...r.timeline.map((e) => `- ${e.at} ${e.kind} ${e.ref ?? ''}`),
    '',
  ].join('\n\n');
}
export async function download(identity: Identity, shift: string, format: string | null) {
  if (!/^s-[a-f0-9]{32}$/.test(shift) || !['json', 'markdown'].includes(format ?? '')) missing();
  const archive: Archive = await owned(identity, async ({ db, id }) => {
    const [row] = await db('SELECT body FROM reports WHERE workspace=$1 AND command=$2', [
      id,
      shift,
    ]);
    if (!row) missing();
    return JSON.parse(String(row.body));
  });
  const json = format === 'json';
  return new Response(json ? JSON.stringify(archive, null, 2) : markdown(archive), {
    headers: {
      'Content-Type': json ? 'application/json' : 'text/markdown; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="${shift}.${json ? 'json' : 'md'}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
