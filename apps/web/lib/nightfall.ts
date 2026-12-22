// Server-only adapter for connected monitoring. The standalone web deployment cannot
// import the engine. Accept only its deterministic monitor vocabulary, never prose
// supplied by the runner, even when the runner has recomputed the source digest.
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Target } from './control.ts';
import { collected, stale, type Finding, type Poll, type Report } from './evidence.ts';
import { Problem } from './errors.ts';
import { digest } from './store.ts';

function requireReceipt(ok: unknown): asserts ok {
  if (!ok) throw new Problem(422, 'Inconsistent monitoring handover.');
}
const date = z.iso.datetime({ precision: 3 });
const outcome = z.enum(['unconfirmed', 'passed', 'failed']);
const binding = z.object({ ci: outcome, sonar: outcome });
export type Binding = z.infer<typeof binding>;
const zero = z.literal(0);
const blocker = 'No attested live grant. Live repair and publication disabled.';
const supplement = z.object({
  handover: z.object({ id: z.string().regex(/^[a-f0-9]{64}$/), generatedAt: date.nullable() }),
  activity: z.object({
    networkFailures: z.int().nonnegative(),
    repairReservations: zero,
    simulatedAttempts: zero,
    genuineAttempts: zero,
    rejected: zero,
  }),
  candidates: z.tuple([]),
  tirion: z.object({
    blocker: z.literal(blocker),
    modelRequests: z.null(),
    session: z.null(),
    model: z.null(),
    provider: z.null(),
    started: z.null(),
    ended: z.null(),
    exit: z.null(),
    durationMs: z.null(),
    modelSteps: z.null(),
    inputTokens: z.null(),
    outputTokens: z.null(),
    cost: z.null(),
  }),
  observations: z.array(z.object({ binding, seedCheck: z.null() })).max(1500),
  incidents: z
    .array(
      z.object({
        lastSeenAt: date,
        resolution: z
          .object({
            at: date,
            reference: z.string().regex(/^workflow:\d{1,16}:run:\d{1,16}:attempt:\d{1,16}$/),
          })
          .nullable(),
      }),
    )
    .max(500),
});

function checkPoll(p: Poll, b: Binding, target: Target, r: Report) {
  const { ci, sonar, completed, started, head } = p;
  const timely = (at: string | null) =>
    at && completed && Date.parse(at) >= Date.parse(started) && !stale(at, Date.parse(completed));
  requireReceipt(
    p.epoch &&
      Date.parse(started) >= Date.parse(r.run.started) &&
      Date.parse(started) <= Date.parse(r.run.finished!) &&
      (!completed ||
        (Date.parse(completed) >= Date.parse(started) &&
          Date.parse(completed) <= Date.parse(r.run.finished!))) &&
      (!ci || ci.workflow === target.workflowId) &&
      (!ci ||
        !['passed', 'failed'].includes(ci.status) ||
        (head && ci.sha === head && ci.attempt && ci.run && ci.reason === `workflow_${ci.status}`)),
  );
  if (b.ci !== 'unconfirmed')
    requireReceipt(
      ci &&
        head &&
        ci.status === b.ci &&
        ci.sha === head &&
        ci.run &&
        ci.attempt &&
        ci.reason === `workflow_${b.ci}` &&
        timely(ci.collected),
    );
  // morningFor has already bound passed/failed Sonar receipts to this branch,
  // project, revision, analysis, gate and non-future analysis time.
  if (b.sonar !== 'unconfirmed')
    requireReceipt(target.project && sonar?.status === b.sonar && timely(sonar.collected));
}

const staleAction = 'Refresh the branch head and collect new evidence.';
const resolvedAction = 'Confirmed by a later successful attempt of the same run and revision.';
const workflowAction =
  'Inspect the failed job and attempt at this revision. Rule out infrastructure, permissions and flaky tests before isolated reproduction. No repair authorized.';
const securityAction =
  'Assign the finding to a security reviewer. Confirm exposure at the cited revision before editing.';
const reviewAction =
  'Open the cited analysis, confirm the rule and affected location, and assign a reviewer. Automated edits are disabled.';
const absentAction =
  'Not seen in the latest complete analysis. Confirm disposition; no repair inferred.';
// Historical monitoring reports predate the handover templates. Preserve known
// labels and actions but never promote arbitrary runner prose to a review instruction.
export function legacyFinding(item: Finding): Finding {
  const title =
    item.source === 'github'
      ? 'Monitored workflow failed'
      : /^SonarQube (?:typescript:S\d{1,6}|unsupported)$/.test(item.title)
        ? item.title
        : 'SonarQube finding';
  const known = [
    staleAction,
    workflowAction,
    reviewAction,
    securityAction,
    absentAction,
    'Triage manually. This category or path is outside the autonomous repair policy.',
  ];
  return {
    ...item,
    title,
    action: known.includes(item.action)
      ? item.action
      : 'Review the original evidence. No repair authorized.',
  };
}
function checkIncident(
  item: Finding,
  details: z.infer<typeof supplement>['incidents'][number],
  target: Target,
  r: Report,
) {
  const { resolution, lastSeenAt } = details;
  const github = item.source === 'github';
  const priority =
    github ||
    ['BUG', 'VULNERABILITY'].includes(item.impact ?? '') ||
    ['HIGH', 'CRITICAL', 'BLOCKER'].includes(item.severity ?? '')
      ? 1
      : item.noLongerObserved
        ? 3
        : 2;
  const action = resolution
    ? resolvedAction
    : item.noLongerObserved
      ? absentAction
      : item.final === 'stale'
        ? staleAction
        : github
          ? workflowAction
          : item.impact === 'VULNERABILITY'
            ? securityAction
            : reviewAction;
  requireReceipt(
    item.discovered &&
      item.reference &&
      item.priority === priority &&
      item.action === action &&
      (item.final === 'resolved') === Boolean(resolution) &&
      ['human_review', 'stale'].includes(item.decision) &&
      Date.parse(lastSeenAt) >= Date.parse(item.discovered) &&
      Date.parse(lastSeenAt) <= Date.parse(r.run.finished!),
  );
  if (github) {
    const match = /^workflow:([1-9]\d{0,15}):run:([1-9]\d{0,15}):attempt:([1-9]\d{0,15})$/.exec(
      item.reference,
    );
    requireReceipt(
      match &&
        Number(match[1]) === target.workflowId &&
        item.title === 'Monitored workflow failed' &&
        item.id === digest(`${target.repositoryId}:${item.reference}:${item.originalRevision}`) &&
        !item.noLongerObserved &&
        (item.prior ||
          r.observations.some(
            (p) =>
              p.head === item.originalRevision &&
              p.ci?.status === 'failed' &&
              p.ci.run === Number(match[2]) &&
              p.ci.attempt === Number(match[3]) &&
              p.ci.sha === p.head,
          )),
    );
    if (resolution)
      requireReceipt(
        r.observations.some(
          (p) =>
            p.head === item.originalRevision &&
            p.ci?.status === 'passed' &&
            p.ci.run === Number(match[2]) &&
            p.ci.attempt &&
            p.ci.attempt > Number(match[3]) &&
            p.ci.collected === resolution.at &&
            resolution.reference ===
              `workflow:${target.workflowId}:run:${p.ci.run}:attempt:${p.ci.attempt}`,
        ),
      );
  } else {
    const match = /^analysis:([\w-]{1,128}):issue:[a-f0-9]{64}$/.exec(item.reference);
    requireReceipt(
      !resolution &&
        match &&
        !/^sq[aup]_/i.test(match[1]) &&
        /^SonarQube (?:typescript:S\d{1,6}|unsupported)$/.test(item.title) &&
        (item.prior ||
          r.observations.some(
            (p) =>
              p.head === item.originalRevision &&
              p.sonar?.analysis === match[1] &&
              p.sonar.revision === p.head,
          )),
    );
  }
}

function checkCounts(r: Report, extra: z.infer<typeof supplement>) {
  const { activity: a, observations, incidents, timeline, config, timing } = r;
  const count = (kind: string) => timeline.filter((e) => e.kind === kind).length;
  const responses = count('api.response');
  const network = count('api.network_failure');
  const attempts = responses + network + count('api.aborted');
  requireReceipt(
    attempts <= a.apiReservations &&
      extra.activity.networkFailures === network &&
      a.apiReservations === count('api.reserved') &&
      a.apiFailures === network + count('api.http_failure') &&
      a.discovered === config.used.incidents &&
      a.discovered === incidents.filter((i) => !i.prior).length &&
      a.carriedUnresolved === incidents.filter((i) => i.prior && i.final !== 'resolved').length &&
      a.resolved === incidents.filter((i) => i.final === 'resolved').length &&
      a.noLongerObserved === incidents.filter((i) => i.noLongerObserved).length &&
      a.duplicates === count('incident.duplicate') &&
      a.repeatedObservations === incidents.reduce((n, i) => n + i.repeated, 0) &&
      a.repeatedObservations <= a.duplicates &&
      a.scheduled === count('poll.scheduled') &&
      a.completed === count('poll.completed') &&
      a.missed === count('poll.missed') &&
      a.failed ===
        observations.filter(
          (p) =>
            p.completed &&
            (!p.head ||
              !p.ci ||
              !p.sonar ||
              [p.ci, p.sonar].some((check) => ['unavailable', 'stale'].includes(check.status))),
        ).length &&
      a.interrupted === a.scheduled - a.completed &&
      timing.targetMs === Date.parse(config.end) - Date.parse(config.start) &&
      new Set(observations.map((p) => p.epoch)).size === observations.length &&
      timeline.every((e, i) => e.sequence === i + 1 && !e.kind?.startsWith('repair.')) &&
      r.omega.checkpoints === count('omega.checkpoint') &&
      r.omega.resumes === count('omega.resume') &&
      r.omega.recovered === count('poll.recovered'),
  );
  const completed = new Set(observations.filter((o) => o.completed).map((o) => o.epoch));
  const recovered = new Set(
    timeline
      .filter((e) => e.kind === 'poll.recovered' && e.ref && completed.has(e.ref))
      .map((e) => e.ref),
  ).size;
  return { responses, attempts, recovered };
}

// Match src/handover.ts for the monitor subset only. A changed template needs
// explicit review rather than silently publishing new runner-authored claims.
export function monitorHandover(
  raw: unknown,
  r: Report,
  target: Target,
  synthetic: boolean,
  now: number,
) {
  const parsed = supplement.safeParse(raw);
  requireReceipt(parsed.success);
  const extra = parsed.data;
  const { id, generatedAt } = extra.handover;
  const { activity: a, observations, timeline, timing, incidents, run, queue } = r;
  const { responses, attempts, recovered } = checkCounts(r, extra);
  requireReceipt(
    run.finished &&
      (!generatedAt ||
        (Date.parse(generatedAt) >= Date.parse(run.finished) &&
          Date.parse(generatedAt) <= now + 30000)) &&
      Date.parse(collected(r)) <= now + 30000 &&
      ['once', 'budget', 'shutdown', 'runtime', 'window'].includes(run.stoppedBy ?? ''),
  );
  observations.forEach((poll, index) =>
    checkPoll(poll, extra.observations[index].binding, target, r),
  );
  incidents.forEach((item, index) => checkIncident(item, extra.incidents[index], target, r));
  const revisionChanges = observations.flatMap((p, index) => {
    const from = observations[index - 1]?.head;
    return from && p.head && from !== p.head ? [{ epoch: p.epoch, from, to: p.head }] : [];
  });
  const { ci = 'unconfirmed', sonar = 'unconfirmed' } = extra.observations.at(-1)?.binding ?? {};
  const health =
    ci === 'failed' || sonar === 'failed'
      ? 'failure observed'
      : ci !== 'passed' || (target.project && sonar !== 'passed')
        ? 'inconclusive'
        : 'observed checks passed';
  const gaps = !!(
    a.failed ||
    a.interrupted ||
    a.missed ||
    timing.interruptions.length ||
    run.stoppedBy === 'budget'
  );
  const stopped = run.stoppedBy === 'shutdown' || run.stoppedBy === 'runtime';
  const review =
    gaps ||
    !observations.length ||
    queue.length > 0 ||
    observations.some(
      (p) => (p.ci && p.ci.status !== 'passed') || (p.sonar && p.sonar.status !== 'passed'),
    );
  requireReceipt(run.status === (stopped ? 'stopped' : review ? 'review_required' : 'completed'));
  const actions = queue.map((row, index) => {
    const position = incidents.findIndex((i) => i.id === row.incident);
    const item = incidents[position];
    requireReceipt(!index || queue[index - 1].priority <= row.priority);
    return {
      ...row,
      evidence: `/incidents/${position}`,
      reason: `${item.title} · ${item.final}`,
      decision: 'Assign investigation or document disposition',
      dependency: item.reference!,
    };
  });
  const first =
    actions[0]?.action ??
    (gaps || health === 'inconclusive'
      ? 'Confirm the last completed poll and restore missing observations.'
      : health === 'failure observed'
        ? 'Inspect the failed check for the observed SHA before scheduling more work.'
        : 'No incident decision recorded. Keep the snapshot for comparison.');
  const phrase = (n: number, noun: string, plural = `${noun}s`) =>
    `${n} ${n === 1 ? noun : plural}`;
  const claims = [
    {
      key: 'health',
      text: `Last poll: ${health}. CI: ${ci}. SonarQube: ${sonar}. This is not a current-head guarantee.`,
      refs: [observations.length ? `/observations/${observations.length - 1}` : '/observations'],
    },
    {
      key: 'changes',
      text: `${phrase(revisionChanges.length, 'observed head change')}; ${phrase(a.discovered, 'new incident')}, ${a.carriedUnresolved} carried, ${phrase(a.decisions, 'open decision')}.`,
      refs: ['/revisionChanges', '/incidents', '/queue'],
    },
    {
      key: 'repair',
      text: 'Candidates: 0. Local passes: 0 simulated, 0 live. Hosted passes: 0.',
      refs: ['/candidates', '/observations', '/tirion'],
    },
    {
      key: 'coverage',
      text: `Polls completed: ${a.completed}/${a.scheduled}. Collection failures: ${a.failed}. Missed slots: ${a.missed}. Unfinished: ${a.interrupted}.`,
      refs: ['/observations', '/timeline', '/timing', '/run'],
    },
    { key: 'first', text: first, refs: ['/queue', '/tirion', '/observations', '/timing', '/run'] },
  ];
  const agents = [
    {
      agent: 'Watchtower',
      summary: `Scheduled intake: ${phrase(a.discovered, 'discovery', 'discoveries')}; ${phrase(a.duplicates, 'duplicate observation')} suppressed. No log investigation implied.`,
      refs: ['/incidents', '/timeline'],
    },
    {
      agent: 'Diagnostician',
      summary:
        '0 new diagnoses. Scheduled monitoring does not run model investigations; historical labels are not root causes.',
      refs: ['/config/used', '/incidents'],
    },
    {
      agent: 'Tirion',
      summary: 'Worker receipts: 0 live-mode, 0 stand-in. Tirion status: not launched.',
      refs: ['/tirion', '/observations'],
    },
    {
      agent: 'Verifier',
      summary: 'Local passes: 0. Rejections: 0. No hosted candidate claim.',
      refs: ['/candidates', '/incidents'],
    },
    {
      agent: 'Reporter',
      summary: `${phrase(observations.length, 'poll record')} and ${phrase(timeline.length, 'event')}. Deterministic projection; no narrative inference.`,
      refs: ['/observations', '/timeline'],
    },
  ];
  const metrics = {
    plannedSlots: Math.ceil(timing.targetMs / r.config.intervalMs),
    repositoriesObserved: Number(observations.some((o) => o.head)),
    uniqueIncidents: incidents.length,
    responses,
    transportAttemptsConfirmed: attempts,
    unconfirmedReservations: a.apiReservations - attempts,
    actualNetworkRequests: !synthetic && attempts === a.apiReservations ? attempts : null,
    modelReservations: 0,
    workerRequests: null,
    localPasses: 0,
    remotePasses: 0,
    completedRecoveredPolls: recovered,
  };
  const limitations = [
    blocker,
    'No candidate publication, remote verification or automatic merge in this workflow.',
    'Containment and credential isolation are not established by this report.',
    ...(ci === 'unconfirmed' || sonar === 'unconfirmed'
      ? ['Incomplete check binding. Do not infer branch health from raw statuses.']
      : []),
    ...(gaps
      ? ['Coverage is incomplete. Elapsed time does not measure continuous monitoring.']
      : []),
    ...(a.apiReservations > attempts
      ? ['Some reservations have no transport receipt; actual dispatch count is unknown.']
      : []),
  ];
  const portfolio = {
    remotelyVerified: [],
    localOnly: [],
    simulatedLocal: [],
    failed: [],
    rejected: [],
    withheld: incidents
      .filter((i) => ['blocked', 'review', 'stale'].includes(i.final))
      .map((i) => i.id),
    quarantined: [],
  };
  const body = {
    schema: 'dawnproof.handover.v2',
    branch: target.branch,
    evidence: synthetic
      ? 'synthetic or injected inputs'
      : 'public observations · no unattended attestation',
    snapshotAt: collected(r),
    generatedAt,
    health,
    claims,
    agents,
    actions,
    portfolio,
    metrics,
    limitations,
  };
  // Check the exact source bytes as projected by the runner, before stripping
  // unknown metadata or remapping pointers. This is not a signature or attestation.
  const { handover, ...data } = raw as Record<string, unknown>;
  requireReceipt(
    isDeepStrictEqual(data.revisionChanges, revisionChanges) &&
      isDeepStrictEqual(handover, { ...body, id }),
  );
  const source = { ...(handover as Record<string, unknown>) };
  delete source.id;
  requireReceipt(id === digest(JSON.stringify([data, source])));
  const archiveRefs = (refs: string[]) =>
    refs.map((ref) => (ref === '/incidents' ? ref : `/report${ref}`));
  return {
    handover: {
      ...body,
      id,
      claims: claims.map((c) => ({ ...c, refs: archiveRefs(c.refs) })),
      agents: agents.map((a) => ({ ...a, refs: archiveRefs(a.refs) })),
    },
    revisionChanges,
    bindings: extra.observations,
    findings: extra.incidents,
  };
}
export type Briefing = ReturnType<typeof monitorHandover>['handover'];
