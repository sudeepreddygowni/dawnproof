import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { hash } from './fixture.js';
import { repository } from './github-http.js';
import type { Morning } from './reporter.js';
import { projectKey } from './sonar.js';

type Outcome = 'delivered' | 'rejected' | 'ambiguous';
type Delivery = { state: 'disabled' | 'blocked' | Outcome };
const count = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : 'unknown';
const check = (value: unknown) => value === 'passed' || value === 'failed' ? value : 'unconfirmed';

const publicId = (id: string) => /^[a-z][a-z0-9-]{0,47}$/.test(id) && !/secret|token|password|bearer|sk-|xox[baprs]-/.test(id);

function priorities(data: Morning) {
  const rows = data.queue.slice(0, 3).map(row => {
    const index = data.incidents.findIndex(i => i.id === row.incident);
    const item = data.incidents[index]!;
    const action = item.final === 'quarantined' ? 'Reconcile writer ownership; do not retry' :
      item.noLongerObserved ? 'Confirm disposition; absence is not resolution' :
      item.source === 'github' ? 'Inspect the failed workflow and attempt' :
      item.impact === 'VULNERABILITY' ? 'Assign security review' : 'Review the SonarQube finding';
    return `P${count(row.priority)} · ${item.prior ? 'Carried' : 'New'} · ${action} (/incidents/${index})`;
  });
  if (data.queue.length > rows.length) rows.push(`${data.queue.length - rows.length} more in the local report.`);
  if (!rows.length) rows.push(data.handover.health === 'observed checks passed' && data.run.status === 'completed'
    ? 'No incident decisions. Keep the snapshot for comparison.' : 'Check the last completed poll and recover missing evidence.');
  return rows.join('\n');
}

// Only fixed public origins, exact known target and bound receipts. Never link a
// simulated check to a real workflow, or consume a URL supplied by the report.
function evidenceLinks(data: Morning) {
  const latest = data.observations.at(-1);
  if (!latest?.head || !/^[a-f0-9]{40}$/.test(latest.head) || data.repository !== repository ||
      data.handover.branch !== 'main') return [];
  const base = `https://github.com/${repository}`;
  const links = [{ label: 'Observed commit', url: `${base}/commit/${latest.head}` }];
  const ci = latest.ci;
  if (ci?.sha === latest.head && check(latest.binding.ci) !== 'unconfirmed' &&
      count(ci.run) !== 'unknown' && ci.run && count(ci.attempt) !== 'unknown' && ci.attempt) {
    links.push({ label: 'Workflow attempt', url: `${base}/actions/runs/${ci.run}/attempts/${ci.attempt}` });
  }
  if (check(latest.binding.sonar) !== 'unconfirmed' && latest.sonar?.project === projectKey && latest.sonar.revision === latest.head) {
    links.push({ label: 'Current SonarQube dashboard', url: `https://sonarcloud.io/dashboard?id=${projectKey}` });
  }
  return links;
}

// Rebuild from typed facts, not Markdown, model output, issue titles, claims or
// agent summaries. The top-level text carries the entire screen-reader version.
export function slackPayload(data: Morning) {
  const { activity: a, handover: h, omega, run } = data;
  const latest = data.observations.at(-1);
  const observed = run.provenance === 'read_only_monitoring' && h.evidence === 'public observations · no unattended attestation';
  const provenance = observed ? 'Public read-only observations' : 'Synthetic, mixed or unconfirmed inputs';
  const health = h.health === 'failure observed' || h.health === 'observed checks passed' ? h.health : 'inconclusive';
  const status = run.status === 'completed' || run.status === 'stopped' ? run.status : 'review required';
  const ci = check(latest?.binding.ci), sonar = check(latest?.binding.sonar);
  const quality = sonar === 'unconfirmed' ? null : latest?.sonar;
  const coverage = quality?.metrics.coverage;
  const percent = typeof coverage === 'number' && coverage >= 0 && coverage <= 100 ? `${coverage}%` : 'unknown';
  const problems = [ci === 'failed' && 'CI failed', sonar === 'failed' && 'quality gate failed',
    (ci === 'unconfirmed' || sonar === 'unconfirmed') && 'incomplete check evidence', run.stoppedBy === 'budget' && 'budget stop',
    run.status === 'stopped' && 'early stop', a.failed && `${count(a.failed)} failed polls`,
    a.apiFailures && `${count(a.apiFailures)} API failures`, a.missed && `${count(a.missed)} missed slots`,
    a.interrupted && `${count(a.interrupted)} unfinished polls`, data.timing.interruptions.length && `${data.timing.interruptions.length} continuity gaps`,
    a.decisions && `${count(a.decisions)} open decisions`].filter(Boolean);
  const id = publicId(run.id) ? run.id : 'withheld';
  const instant = (at: string | null) => at && Number.isFinite(Date.parse(at)) ? new Date(at).toISOString() : 'unknown';
  const target = data.repository === repository && h.branch === 'main' ? `${repository} · main` : 'target withheld';
  const routes = data.observations.filter(o => o.assessment).length;
  const ref = /^[a-f0-9]{64}$/.test(h.id) ? h.id.slice(0, 16) : 'unknown';
  const sections = [
    `Dawnproof · ${id.startsWith('final-dawn-') ? 'Final Dawn' : 'Daybreak'} · ${status}\n${id} · Report ${ref} · ${target}\nRead-only monitor · ${instant(run.started)} → ${instant(run.finished)} · elapsed ${count(run.elapsedMs)} ms\n${provenance}. Unattended operation not attested.`,
    `Last poll: ${health}. CI: ${ci}. SonarQube: ${sonar}. Not a current-head guarantee.\nCoverage: ${percent} · Open issues: ${count(quality?.openIssues)} · Vulnerabilities: ${count(quality?.metrics.vulnerabilities)}`,
    `Scorecard · Polls ${count(a.completed)}/${count(a.scheduled)} completed · ${data.revisionChanges.length} head changes\nAPI: ${count(a.apiReservations)} reserved, ${count(h.metrics.transportAttemptsConfirmed)} confirmed attempts.\nWatchtower: ${count(a.discovered)} new, ${count(a.carriedUnresolved)} carried, ${count(a.duplicates)} duplicates suppressed, ${count(a.resolved)} resolved.`,
    `What went wrong: ${problems.join('; ') || 'no failures recorded'}.`,
    `Morning priorities · ${data.queue.length} open\n${priorities(data)}`,
    `Diagnostician: policy routes ${routes}, model diagnoses ${count(a.diagnoses)}. Tirion: ${count(a.genuineAttempts)} live starts, ${count(a.simulatedAttempts)} simulated.\nVerifier: ${count(a.generated)} candidates, ${count(h.metrics.localPasses)} local passes, ${count(a.rejected)} rejected. No publication or hosted candidate verification.`,
    `Omega: ${omega.workflows.length} workflows, ${count(omega.checkpoints)} checkpoints, ${count(omega.resumes)} resumes, ${count(h.metrics.completedRecoveredPolls)} recovered polls completed.\nReporter: local morning-report.json → /observations, /queue, /timeline.`,
  ];
  const links = observed ? evidenceLinks(data) : [];
  const blocks = sections.map(text => ({ type: 'section', text: { type: 'plain_text', text } }));
  if (links.length) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: links.map(l => `<${l.url}|${l.label}>`).join(' · ') } });
  }
  const text = [...sections, ...links.map(l => `${l.label}: ${l.url}`)].join('\n');
  if (text.length > 4000 || blocks.some(b => b.text.text.length > 3000)) throw new Error('Slack summary too large');
  return { text, blocks, mrkdwn: false, unfurl_links: false, unfurl_media: false };
}

const endpoint = /^https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{8,19}\/B[A-Z0-9]{8,19}\/[a-zA-Z0-9]{24,64}$/;
const now = () => new Date().toISOString();
type Identity = { runId: string; reportId: string; reportSha256: string; payloadSha256: string; destinationSha256: string };

function privateDirectory(path: string) {
  const stat = lstatSync(path);
  return stat.isDirectory() && stat.uid === process.getuid?.() && (stat.mode & 0o7777) === 0o700;
}

function readPrivate(path: string, limit: number) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.() ||
      (stat.mode & 0o7777) !== 0o600 || stat.size > limit) throw new Error('Unsafe evidence file');
  return readFileSync(path, 'utf8');
}

function syncDirectory(path: string) {
  const fd = openSync(path, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function record(dir: string, name: string, data: object) {
  writeFileSync(join(dir, name), JSON.stringify(data) + '\n', { mode: 0o600, flag: 'wx', flush: true });
  syncDirectory(dir);
}

function rejected(status: number | null) {
  return status !== null && status >= 400 && status < 500 && status !== 408;
}

// A missing or torn record is never permission to run again. Even a complete
// result can only describe this same report, payload and approved destination.
function replay(dir: string, identity: Identity): Delivery {
  if (!privateDirectory(dir)) return { state: 'ambiguous' };
  const read = (name: string) => JSON.parse(readPrivate(join(dir, name), 2048));
  const reserved = read('reservation.json'), attempt = read('attempt.json'), result = read('result.json');
  const valid = (row: Record<string, unknown>) => typeof row.at === 'string' && new Date(row.at).toISOString() === row.at &&
    Object.entries(identity).every(([key, value]) => row[key] === value);
  if (reserved.state !== 'reserved' || attempt.state !== 'attempted' || ![reserved, attempt, result].every(valid) ||
      !Number.isInteger(result.status) || typeof result.responseAt !== 'string' ||
      new Date(result.responseAt).toISOString() !== result.responseAt) return { state: 'ambiguous' };
  if (result.state === 'delivered' && result.status === 200) return { state: 'delivered' };
  if (result.state === 'rejected' && rejected(result.status)) return { state: 'rejected' };
  return { state: 'ambiguous' };
}

// Accept only the small, documented acknowledgement; never retain response
// headers, raw bodies, transport errors or redirect locations.
async function acknowledged(response: Response) {
  if (!response.body) return false;
  const reader = response.body.getReader();
  let body = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return /^ok(?:\r?\n)?$/.test(body);
      if (body.length + value.length > 4) return false;
      body += Buffer.from(value).toString('latin1');
    }
  } finally { await reader.cancel(); }
}

async function post(url: string, body: string) {
  let status: number | null = null, responseAt: string | null = null;
  let state: Outcome = 'ambiguous';
  try {
    const response = await fetch(url, { method: 'POST', redirect: 'manual', credentials: 'omit',
      headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(10_000) });
    responseAt = now();
    status = response.status;
    if (status === 200) {
      if (await acknowledged(response)) state = 'delivered';
    } else {
      if (rejected(status)) state = 'rejected';
      await response.body?.cancel();
    }
  } catch { /* An exception cannot establish that Slack did not receive the POST. */ }
  return { state, status, responseAt, at: now() };
}

// The caller must first validate against the independent ledger and successfully
// export the final report. This second check binds the POST to its exact bytes.
export async function deliverSlack(report: Morning, reportDirectory: string): Promise<Delivery> {
  const { DAWNPROOF_SLACK_APPROVED_RUN_ID: approved, DAWNPROOF_SLACK_DESTINATION_SHA256: pin,
    DAWNPROOF_SLACK_WEBHOOK_URL: url } = process.env;
  if (approved === undefined && pin === undefined && url === undefined) return { state: 'disabled' };
  try {
    const { run, handover } = report;
    if (!approved || approved === configurationTest || approved !== run.id || !publicId(approved) ||
        !url || !endpoint.test(url) || hash(url) !== pin || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0' ||
        report.schema !== 'dawnproof.morning.v2' || handover.schema !== 'dawnproof.handover.v2' || !/^[a-f0-9]{64}$/.test(handover.id) ||
        run.mode !== 'monitor' || !run.finished || !run.stoppedBy || !run.continuousMonitoring ||
        report.heartbeats.at(-1)?.state !== 'terminal' || basename(reportDirectory) !== `report-${approved}` ||
        realpathSync.native(reportDirectory) !== reportDirectory || !privateDirectory(dirname(reportDirectory)) ||
        !privateDirectory(reportDirectory)) return { state: 'blocked' };
    const bytes = JSON.stringify(report, null, 2) + '\n';
    if (readPrivate(join(reportDirectory, 'morning-report.json'), Buffer.byteLength(bytes)) !== bytes) return { state: 'blocked' };
    const body = JSON.stringify(slackPayload(report));
    const identity = { runId: approved, reportId: handover.id, reportSha256: hash(bytes), payloadSha256: hash(body), destinationSha256: pin };
    return await sendOnce(`${reportDirectory}.slack`, identity, url, body);
  } catch { return { state: 'blocked' }; }
}

const configurationTest = 'final-dawn-slack-test';
export function matchesSlackPin() {
  const { DAWNPROOF_SLACK_DESTINATION_SHA256: pin, DAWNPROOF_SLACK_WEBHOOK_URL: url } = process.env;
  return !!url && endpoint.test(url) && hash(url) === pin && process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0';
}

export async function testSlack(directory: string): Promise<Delivery> {
  const { DAWNPROOF_SLACK_APPROVED_RUN_ID: approved, DAWNPROOF_SLACK_DESTINATION_SHA256: pin,
    DAWNPROOF_SLACK_WEBHOOK_URL: url } = process.env;
  try {
    if (approved !== configurationTest || !url || !pin || !matchesSlackPin() || realpathSync.native(directory) !== directory ||
        !privateDirectory(directory)) return { state: 'blocked' };
    const text = 'Dawnproof · Configuration test only. No shift has been reported. Please confirm receipt in the approved channel.';
    const body = JSON.stringify({ text, mrkdwn: false, unfurl_links: false, unfurl_media: false });
    return await sendOnce(join(directory, 'configuration-test.slack'), { runId: configurationTest,
      reportId: hash(configurationTest), reportSha256: hash(text), payloadSha256: hash(body), destinationSha256: pin }, url, body);
  } catch { return { state: 'blocked' }; }
}

async function sendOnce(dir: string, identity: Identity, url: string, body: string): Promise<Delivery> {
  let claimed = false;
  try {
    try { mkdirSync(dir, { mode: 0o700 }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      claimed = true;
      return replay(dir, identity);
    }
    claimed = true;
    syncDirectory(dirname(dir));
    record(dir, 'reservation.json', { ...identity, state: 'reserved', at: now() });
    record(dir, 'attempt.json', { ...identity, state: 'attempted', at: now() });
    const result = await post(url, body);
    record(dir, 'result.json', { ...identity, ...result });
    return { state: result.state };
  } catch { return { state: claimed ? 'ambiguous' : 'blocked' }; }
}
