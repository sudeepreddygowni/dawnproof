import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hash } from './fixture.js';
import { repository } from './github-http.js';
import { markdown } from './markdown.js';
import { NightStore } from './night-state.js';
import { validateReport, type Morning } from './reporter.js';
import { deliverSlack, slackPayload } from './slack.js';
import { stateDirectory } from './state-path.js';
import { briefingHtml } from './briefing-html.js';
import { dashboardHtml } from './dashboard-report.js';

const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const sha = (value: string | null) => value && /^[a-f0-9]{40}$/.test(value) ? value : null;

// Keep this projection independent of raw timeline refs, runner IDs, paths,
// incident prose, logs, model data, webhook receipts and local host metadata.
export function publicTimeline(data: Morning) {
  const polls = data.observations.map((p, index) => ({ type: 'poll', at: p.started, completed: p.completed,
    index, head: sha(p.head), ci: p.binding.ci, sonar: p.binding.sonar,
    run: p.binding.ci === 'unconfirmed' ? null : p.ci?.run,
    analysis: p.binding.sonar === 'unconfirmed' ? null : p.sonar?.analysis?.match(/^[0-9a-f-]{36}$/)?.[0] ?? null,
    action: p.assessment?.action ?? null, open: p.assessment?.selection.findings ?? null,
    persistent: p.assessment?.selection.persistent ?? null, security: p.assessment?.selection.security ?? null,
    reliability: p.assessment?.selection.reliability ?? null, handoff: p.assessment?.selection.evidenceDigest ?? null }));
  const allowed = new Set(['omega.workflow', 'omega.checkpoint', 'omega.resume', 'patrol.watchtower',
    'patrol.diagnostician', 'poll.recovered', 'poll.missed', 'api.http_failure', 'api.network_failure',
    'github.collected', 'sonar.collected', 'discovery.committed', 'incident.duplicate', 'run.window', 'run.shutdown',
    'head.checked', 'head.unavailable', 'api.reserved', 'api.response', 'api.aborted', 'api.cooldown', 'poll.scheduled',
    'poll.completed', 'poll.interrupted', 'run.started', 'run.budget', 'run.runtime', 'budget.api', 'budget.incidents', 'verification.recorded']);
  const events = data.timeline.filter(e => e.kind && allowed.has(e.kind)).map(e => ({
    type: e.kind, at: e.at, sequence: e.sequence,
    id: e.ref?.match(/^workflow_(?:checkpoint|run)_[a-f0-9-]{36}$/)?.[0] ?? null }));
  const beats = data.heartbeats.map(b => ({ type: 'heartbeat', at: b.at, completed: b.completed, failed: b.failed,
    elapsedMs: b.elapsedMs, remainingRequests: b.remainingRequests, interruption: b.interruption }));
  // Preserve the original sequence within each stream at equal timestamps.
  return [...polls, ...events, ...beats].sort((a,b) => (a.at ?? '').localeCompare(b.at ?? ''))
    .map(row => JSON.stringify(row)).join('\n') + '\n';
}

function writer(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o7777) !== 0o700) throw new Error('Unsafe evidence destination');
  return (name: string, content: string) => {
    const tmp = join(path, `.${randomUUID()}`);
    writeFileSync(tmp, content, { mode: 0o600, flag: 'wx', flush: true });
    renameSync(tmp, join(path, name));
    return hash(content);
  };
}

// The original five-file report and its handover ID remain immutable inputs.
// These additional private projections can be regenerated after interruption.
export async function finalizePatrol(data: Morning, revision: string, namespace = 'patrol') {
  if (!sha(revision) || data.repository !== repository || data.handover.branch !== 'main' || data.run.mode !== 'monitor' ||
      !data.run.finished || data.heartbeats.at(-1)?.state !== 'terminal' || data.activity.attempts || data.config.used.modelRequests) {
    throw new Error('Not a finalized monitor');
  }
  using store = new NightStore(namespace);
  const snapshot = store.read(data.run.id);
  if (!snapshot) throw new Error('No stored shift');
  data = validateReport(snapshot, data);
  const root = stateDirectory(namespace);
  const directory = join(root, `report-${data.run.id}`);
  const bytes = json(data);
  if (readFileSync(join(directory, 'morning-report.json'), 'utf8') !== bytes) throw new Error('Export mismatch');
  const write = writer(join(root, `briefing-${data.run.id}`));
  const log = write('run-log.jsonl', publicTimeline(data));
  const blocks = write('slack.json', json(slackPayload(data)));
  write('morning-report.html', briefingHtml(data, 'pending', revision, true));
  const delivery = namespace === 'patrol' ? (await deliverSlack(data, directory)).state : 'disabled';
  let dashboard: string | null = null;
  try {
    dashboard = dashboardHtml(bytes);
  } catch (error) {
    // Presentation must not block evidence export: keep the legacy view and say why.
    console.warn(`Morning Report: dashboard view unavailable, legacy HTML written. ${(error as Error).message.split('\n')[0]}`);
  }
  const html = write('morning-report.html', dashboard ?? briefingHtml(data, delivery, revision, true));
  const md = write('morning-report.md', `> Slack: ${delivery}. Ledger replay validated. Engine: ${revision}. ` +
    'First seen here means first seen in this independent monitoring history. No legacy repairs imported.\n\n' + markdown(data));
  const { activity: a, handover: h } = data;
  const latest = data.observations.at(-1);
  const summary = write('public-briefing.md', [
    '# Dawnproof · Morning Report 3.0', '',
    `**${data.run.status} · ${h.health}** — ${repository} / main. ${data.run.provenance}. No unattended attestation.`, '',
    `UTC ${data.run.started} → ${data.run.finished}. Planned ${data.config.start} → ${data.config.end} (${data.config.zone}).`,
    `Longest continuous segment: ${data.timing.longestSegmentMs ?? 'unknown'} ms. Interruptions: ${data.timing.interruptions.length}.`, '',
    `Last observed revision: ${sha(latest?.head ?? null) ?? 'unknown'}. CI: ${latest?.binding.ci ?? 'unknown'}. SonarQube: ${latest?.binding.sonar ?? 'unknown'}.`,
    `Completed: ${a.completed}. Collection failures: ${a.failed}. Missed: ${a.missed}. Unfinished: ${a.interrupted}.`,
    `New: ${a.discovered}. Carried unresolved: ${a.carriedUnresolved}. Resolved: ${a.resolved}. Decisions: ${a.decisions}.`, '',
    '## Morning priorities', '',
    ...h.actions.map(row => `- P${row.priority} · ${row.action} See ${row.evidence} in the private report.`),
    ...(h.actions.length ? [] : ['No open incident decisions. Review any gaps before relying on the latest checks.']), '',
    `Omega: ${data.omega.checkpoints} checkpoints, ${data.omega.resumes} resumes. Deterministic triage only; no inference, repair or publication.`,
    `Slack: ${delivery}. First seen means first seen in this monitor history. Missing evidence is not a pass.`, '',
    `Ledger replay validated · ${h.id} · engine ${revision}. [Event log](run-log.jsonl)`, '',
  ].join('\n'));
  const manifest = { schema: 'dawnproof.patrol-manifest.v1', revision, repository, run: data.run,
    report: data.handover.id, reportSchema: data.schema, generated: data.handover.generatedAt, replayValidated: true,
    completed: data.activity.completed, failed: data.activity.failed, missed: data.activity.missed,
    checkpoints: data.omega.checkpoints, resumes: data.omega.resumes, longestSegmentMs: data.timing.longestSegmentMs,
    delivery, unattendedAttestation: null, publicRelease: 'requires human review',
    sha256: { 'report/morning-report.json': hash(bytes), 'run-log.jsonl': log, 'slack.json': blocks,
      'morning-report.html': html, 'morning-report.md': md, 'public-briefing.md': summary } };
  write('manifest.json', json(manifest));
  return manifest;
}
