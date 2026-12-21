import { z } from 'zod';
import type { Target } from './control.ts';

// Allowlist the serializable part of reporter.Morning. z.object strips all other
// fields, notably patches, free-form messages, process IDs and provider metadata.
export const maxBytes = 2_000_000;
const n = z.int().nonnegative();
const when = z.iso.datetime({ offset: true });
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const text = z
  .string()
  .max(200)
  .regex(/^[a-zA-Z0-9 .,:;_/\-]+$/)
  .refine(
    (s) =>
      !/(?:\.\.|:\/\/|www\.|\/Users\/|\/home\/|password|bearer|token|secret|gh[pousr]_|github_pat_|gsk_|sk-|AKIA|authorization|session_)/i.test(
        s,
      ),
  );
const id = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,47}$/)
  .pipe(text);
const ref = z
  .string()
  .regex(/^[\w.:-]{1,128}$/)
  .pipe(text);
const counters = z.object({
  apiRequests: n,
  repairs: n,
  modelRequests: n,
  diagnoses: n,
  incidents: n,
});
const status = z.enum(['passed', 'failed', 'stale', 'pending', 'unavailable']);
const metric = z.number().nonnegative().nullish();
const candidate = z.object({
  candidateId: digest,
  sourceRevision: sha,
  candidateRevision: sha.nullable(),
  simulated: z.boolean(),
  digest: digest.nullable(),
  status: z.enum(['passed', 'failed', 'pending']),
  compiled: z.boolean(),
  originalPassed: z.boolean(),
  protectedPathsIntact: z.boolean(),
  testBlob: sha.nullable(),
  durationMs: n.nullish(),
  outcome: ref.nullish(),
  checkpoints: n.nullish(),
});
const phase = z.enum([
  'not_started',
  'local_pending',
  'local_failed',
  'local_passed',
  'ci_pending',
  'ci_failed',
  'ci_passed',
  'sonar_pending',
  'sonar_failed',
  'sonar_passed',
  'remote_unavailable',
  'remote_stale',
  'verified',
  'human_review',
]);
function observationFor(project: string, branch: string) {
  return z.object({
    epoch: ref.nullable(),
    started: when,
    completed: when.nullable(),
    head: sha.nullable(),
    ci: z
      .object({
        run: n.nullable(),
        attempt: n.nullable(),
        workflow: n.nullable(),
        sha: sha.nullable(),
        collected: when.nullable(),
        status,
        reason: ref.nullable(),
      })
      .nullable(),
    sonar: z
      .object({
        project: z.literal(project),
        branch: z.literal(branch),
        analysis: z
          .string()
          .regex(/^(?!sq[aup]_)[\w-]{1,128}$/i)
          .pipe(text)
          .nullable(),
        analyzed: when.nullable(),
        revision: sha.nullable(),
        collected: when.nullable(),
        gate: ref.nullable(),
        status,
        reason: ref.nullable(),
        openIssues: n.nullish(),
        metrics: z
          .object({
            coverage: z.number().min(0).max(100).nullish(),
            ncloc: n.nullish(),
            bugs: metric,
            vulnerabilities: metric,
            code_smells: metric,
            security_hotspots: metric,
            duplicated_lines_density: metric,
          })
          .default({}),
      })
      .nullable(),
    candidate: candidate.nullable(),
    verification: z.object({
      state: phase,
      phases: z.array(phase).max(30),
      evaluated: when.nullable(),
    }),
  });
}
// A Sonar finding appends a digest to an analysis ID (itself up to 128 characters).
const findingReference = z
  .string()
  .regex(/^analysis:(?!sq[aup]_)[\w-]{1,128}:issue:[a-f0-9]{64}$/i)
  .refine((s) => text.safeParse(s.split(':')[1]).success);
const incident = z.object({
  id: digest,
  source: z.enum(['github', 'sonar']),
  originalRevision: sha,
  discovered: when.nullable(),
  prior: z.boolean(),
  repeated: n,
  noLongerObserved: z.boolean(),
  priority: n,
  lastSeenRevision: sha.nullable(),
  title: z.union([text, z.literal('Seeded currency assertion (fixture)')]),
  reference: ref.or(findingReference).nullable(),
  severity: ref.nullish(),
  impact: ref.nullish(),
  location: z
    .string()
    .regex(/^src\/[a-z]+\.ts(:\d+)?$/)
    .nullable(),
  decision: z.enum(['diagnosis', 'human_review', 'unsupported', 'stale', 'fixture_only']),
  diagnosis: text.nullable(),
  epoch: ref.nullable(),
  final: z.enum([
    'blocked',
    'review',
    'stale',
    'local_passed',
    'rejected',
    'quarantined',
    'resolved',
  ]),
  action: text,
});
export function morningFor(
  target: Pick<Target, 'repository' | 'project' | 'organization' | 'branch'>,
  simulatedMonitor = false,
) {
  const { repository, project, organization, branch } = target;
  return z
    .object({
      schema: z.literal('dawnproof.morning.v2'),
      repository: z.literal(repository),
      run: z.object({
        id,
        mode: z.enum(['monitor', 'fixture', 'dry-run', 'live']),
        status: z.enum(['incomplete', 'stopped', 'review_required', 'completed']),
        started: when,
        finished: when.nullable(),
        elapsedMs: n.nullable(),
        stoppedBy: ref.nullable(),
        continuousMonitoring: z.boolean(),
        provenance: z.enum([
          'read_only_monitoring',
          'synthetic_monitoring',
          'synthetic_repair_historical_input',
          'offline_dry_run',
        ]),
      }),
      timing: z.object({
        targetMs: n,
        observedActiveMs: n.nullable(),
        longestSegmentMs: n.nullable(),
        samples: n,
        interruptions: z.array(z.object({ at: when, reason: ref })).max(1500),
      }),
      config: z.object({
        zone: text,
        start: when,
        end: when,
        intervalMs: n,
        concurrency: z.literal(1),
        limits: counters,
        used: counters,
        nextEligible: when.nullable(),
      }),
      activity: z.object({
        scheduled: n,
        completed: n,
        failed: n,
        missed: n,
        interrupted: n,
        apiReservations: n,
        apiFailures: n,
        discovered: n,
        carriedUnresolved: n,
        repeatedObservations: n,
        resolved: n,
        noLongerObserved: n,
        duplicates: n,
        diagnoses: n,
        attempts: n,
        generated: n,
        verified: n,
        decisions: n,
      }),
      omega: z.object({
        workflows: z.array(z.string().regex(/^workflow_run_[0-9a-f-]{36}$/)).max(1500),
        checkpoints: n,
        resumes: n,
        recovered: n,
        budgetEvents: n,
      }),
      tirion: z.object({
        enabled: z.literal(false),
        outcome: z.literal('not_launched'),
        runtimeAttempts: z.literal(0),
        blocker: text,
      }),
      observations: z.array(observationFor(project, branch)).max(1500),
      incidents: z.array(incident).max(500),
      queue: z.array(z.object({ incident: digest, action: text, priority: n })).max(500),
      timeline: z
        .array(z.object({ sequence: n, at: when, kind: ref.nullable(), ref: ref.nullable() }))
        .max(12000),
      heartbeats: z
        .array(
          z.object({
            at: when,
            state: z.enum(['waiting', 'polling', 'terminal']),
            remainingRequests: n,
            interruption: ref.nullable(),
          }),
        )
        .max(1500),
    })
    .refine((r) => {
      const expected = {
        monitor: simulatedMonitor ? 'synthetic_monitoring' : 'read_only_monitoring',
        live: 'read_only_monitoring',
        fixture: 'synthetic_repair_historical_input',
        'dry-run': 'offline_dry_run',
      };
      return (
        r.run.provenance === expected[r.run.mode] &&
        (project === ''
          ? organization === '' &&
            r.run.mode === 'monitor' &&
            !simulatedMonitor &&
            r.incidents.every((i) => i.source === 'github')
          : !!organization) &&
        r.activity.scheduled === r.observations.length &&
        r.activity.completed === r.observations.filter((x) => x.completed).length &&
        r.activity.failed <= r.activity.completed &&
        r.activity.apiReservations === r.config.used.apiRequests &&
        r.timing.samples === r.heartbeats.length &&
        new Set(r.incidents.map((i) => i.id)).size === r.incidents.length &&
        new Set(r.queue.map((q) => q.incident)).size === r.queue.length &&
        r.activity.decisions === r.incidents.filter((i) => i.final !== 'resolved').length &&
        r.activity.decisions === r.queue.length &&
        r.queue.every((q) =>
          r.incidents.some(
            (i) =>
              i.id === q.incident &&
              i.final !== 'resolved' &&
              i.priority === q.priority &&
              i.action === q.action,
          ),
        ) &&
        r.activity.verified ===
          r.observations.filter((p) => p.verification.state === 'verified').length &&
        r.observations.every(
          (p) =>
            sonarReceipt(p, project) &&
            (!p.candidate || p.candidate.simulated === (r.run.mode === 'fixture')) &&
            (p.verification.state !== 'verified' || verifiedReceipt(p)),
        )
      );
    }, 'Inconsistent receipts');
}
export const morning = morningFor({
  repository: 'sudeepreddygowni/dawnproof',
  project: 'sudeepreddygowni_dawnproof',
  organization: 'sudeepreddygowni',
  branch: 'main',
});
export type Report = z.infer<typeof morning>;
export type Poll = z.infer<ReturnType<typeof observationFor>>;
export type Finding = z.infer<typeof incident>;
function sonarReceipt(p: Poll, project: string) {
  const s = p.sonar;
  if (project === '') {
    if (
      p.verification.state !== 'not_started' ||
      p.verification.phases.some((phase) => phase !== 'not_started')
    )
      return false;
    // No head or a cancelled poll can leave the quality stage unvisited.
    if (!s) return !p.head || !p.completed;
    return (
      s.status === 'unavailable' &&
      s.reason === 'not_configured' &&
      !s.analysis &&
      !s.analyzed &&
      !s.revision &&
      !s.gate &&
      s.openIssues == null &&
      Object.values(s.metrics).every((value) => value == null)
    );
  }
  if (!s || (s.status !== 'passed' && s.status !== 'failed')) return true;
  // A failed gate is just as revision- and analysis-specific as a passing one.
  return (
    p.head &&
    s.revision === p.head &&
    s.analysis &&
    s.analyzed &&
    s.collected &&
    Date.parse(s.analyzed) <= Date.parse(s.collected) &&
    (s.status === 'passed'
      ? s.gate === 'OK' && s.reason === 'gate_ok' && (s.metrics.ncloc ?? 0) > 0
      : s.gate === 'ERROR' && s.reason === 'gate_error')
  );
}
function verifiedReceipt(p: Poll) {
  const c = p.candidate;
  const at = Date.parse(p.verification.evaluated ?? '');
  return (
    Number.isFinite(at) &&
    c &&
    !c.simulated &&
    c.compiled &&
    c.originalPassed &&
    c.protectedPathsIntact &&
    c.digest &&
    c.testBlob &&
    c.status === 'passed' &&
    c.candidateRevision &&
    c.sourceRevision !== c.candidateRevision &&
    c.candidateRevision === p.head &&
    p.ci?.sha === p.head &&
    p.ci.status === 'passed' &&
    p.ci.run &&
    p.ci.attempt &&
    p.ci.workflow === 457728724 &&
    !stale(p.ci.collected, at) &&
    p.sonar?.revision === p.head &&
    p.sonar.gate === 'OK' &&
    p.sonar.status === 'passed' &&
    p.sonar.analysis &&
    p.sonar.analyzed &&
    p.sonar.collected &&
    Date.parse(p.sonar.analyzed) <= Date.parse(p.sonar.collected) &&
    !stale(p.sonar.collected, at) &&
    (p.sonar.metrics.ncloc ?? 0) > 0
  );
}
export function parseReport(raw: string) {
  if (new TextEncoder().encode(raw).length > maxBytes) throw new Error('Report too large');
  const r = morning.parse(JSON.parse(raw));
  for (const event of r.timeline) if (event.kind?.startsWith('heartbeat')) event.ref = null;
  return r;
}
export function source(r: Report, local = false) {
  if (r.run.mode === 'fixture') return 'Simulated fixture';
  if (r.run.mode === 'dry-run') return 'Simulated dry run';
  return local ? 'Local snapshot · unverified origin' : 'Recorded observation';
}
export const collected = (r: Report) => r.timeline.at(-1)?.at ?? r.run.finished ?? r.run.started;
export const branch = (r: Report) =>
  r.run.provenance === 'read_only_monitoring' ? 'main' : 'Not reported';
export const latest = (r: Report) => r.observations.at(-1);
export const stale = (at: string | null | undefined, now: number) =>
  !at || Date.parse(at) > now || now - Date.parse(at) > 300000;
export const human = (s?: string | null) => s?.replaceAll('_', ' ') ?? 'Unavailable';
export function duration(ms?: number | null) {
  if (ms == null) return 'Not sampled';
  const min = Math.floor(ms / 60000),
    sec = (ms % 60000) / 1000;
  return `${min ? min + 'm ' : ''}${sec}s`;
}
export function stamp(at?: string | null) {
  return at ? new Date(at).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : 'Unavailable';
}
