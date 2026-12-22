import { createHash } from 'node:crypto';
import { repository } from './github-http.js';
import type { Morning } from './reporter.js';
import { projectKey } from './sonar.js';

type Receipt = Morning['observations'][number];
type Incident = Morning['incidents'][number];
type Delivery = 'disabled' | 'blocked' | 'delivered' | 'rejected' | 'ambiguous' | 'pending';
const slack = {
  disabled: 'No notification requested.', blocked: 'Delivery was blocked. Check the local delivery policy.',
  delivered: 'Slack acknowledged the message. This does not confirm readership.',
  rejected: 'Slack rejected the request. Review the delivery record.',
  ambiguous: 'Delivery is uncertain. Reconcile the receipt; do not retry.',
  pending: 'No final receipt yet. Do not send a duplicate.',
};

// Only text nodes receive report data. Navigation, element names and styles are fixed.
const text = (value: unknown) => String(value ?? 'unavailable').replace(/[\u202a-\u202e\u2066-\u2069]/gu, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const label = (value: string | null | undefined) => text(value?.replaceAll('_', ' '));
const duration = (ms: number | null) => ms === null ? null : ms < 1000 ? `${ms} ms` :
  `${Math.floor(ms / 3600000)}h ${Math.floor(ms / 60000) % 60}m ${(ms % 60000) / 1000}s`;
const facts = (rows: Record<string, unknown>) => `<dl>${Object.entries(rows).map(([name, value]) =>
  `<div><dt>${text(name)}</dt><dd>${text(value)}</dd></div>`).join('')}</dl>`;
const list = (items: string[]) => `<ul>${items.map(item => `<li>${text(item)}</li>`).join('')}</ul>`;
const bound = (state: string) => state === 'passed' || state === 'failed';
const publicMonitor = (data: Morning) => data.run.mode === 'monitor' && data.run.provenance === 'read_only_monitoring' &&
  data.handover.evidence === 'public observations · no unattended attestation';

function links(data: Morning) {
  const last = data.observations.at(-1);
  if (!publicMonitor(data) || data.repository !== repository || data.handover.branch !== 'main' ||
      !last?.head || !/^[a-f0-9]{40}$/.test(last.head)) return '';
  const github = `https://github.com/${repository}`;
  const link = (url: string, title: string) => `<a rel="noreferrer noopener" href="${url}">${title}</a>`;
  const references = [link(`${github}/commit/${last.head}`, 'Observed commit')];
  const { ci, sonar } = last;
  if (bound(last.binding.ci) && ci?.sha === last.head && ci.run && Number.isSafeInteger(ci.run) && ci.run > 0 &&
      ci.attempt && Number.isSafeInteger(ci.attempt) && ci.attempt > 0) {
    references.push(link(`${github}/actions/runs/${ci.run}/attempts/${ci.attempt}`, 'Workflow attempt'));
  }
  if (bound(last.binding.sonar) && sonar?.revision === last.head && sonar.project === projectKey && sonar.branch === 'main') {
    references.push(link(`https://sonarcloud.io/dashboard?id=${projectKey}`, 'Current SonarQube dashboard'));
  }
  return `<p>Online references · ${references.join(' · ')}</p>`;
}

function operations(data: Morning, delivery: Delivery) {
  const { run, observations, activity: a, timing, omega, handover: h } = data;
  const problems: string[] = [];
  if (run.stoppedBy !== 'window' && run.stoppedBy !== 'once') problems.push(`Stop reason: ${run.stoppedBy ?? 'not recorded'}. Review the timeline before resuming.`);
  if (a.failed || a.interrupted || a.missed || timing.interruptions.length) {
    problems.push(`${a.failed} collection failures, ${a.interrupted} unfinished polls, ${a.missed} missed slots and ${timing.interruptions.length} continuity gaps. Coverage is incomplete.`);
  }
  if (a.apiFailures || h.metrics.unconfirmedReservations) problems.push(`${a.apiFailures} API failures, including ${a.networkFailures} network failures. ${h.metrics.unconfirmedReservations} reservations lack a transport receipt.`);
  if (omega.budgetEvents) problems.push(`${omega.budgetEvents} budget events. Check the limits before scheduling more work.`);
  if (!observations.length) problems.push('No poll receipts. Branch health cannot be inferred.');
  for (const source of ['ci', 'sonar'] as const) {
    const failed = observations.filter(o => o.binding[source] === 'failed').length;
    const unknown = observations.filter(o => !bound(o.binding[source])).length;
    if (failed || unknown) problems.push(`${source === 'ci' ? 'Hosted CI' : 'SonarQube'}: ${failed} failed, ${unknown} unconfirmed. Inspect the corresponding poll receipts.`);
  }
  if (h.portfolio.failed.length || a.rejected || h.portfolio.quarantined.length) problems.push(`Repair: ${h.portfolio.failed.length} failed, ${a.rejected} rejected, ${h.portfolio.quarantined.length} quarantined.`);
  return `<p class="notice"><strong>Slack · ${text(delivery)}</strong> — ${text(slack[delivery])}</p>
    ${problems.length ? list(problems) : '<p>No collection or check failure recorded. This does not establish security or continuous coverage.</p>'}
    <p>${text(data.tirion.blocker)}</p>`;
}

const measures = [
  ['Reliability', 'reliability_rating'], ['Security', 'security_rating'], ['Maintainability', 'sqale_rating'],
  ['Coverage', 'coverage', '%'], ['Duplication', 'duplicated_lines_density', '%'], ['Open issues', 'openIssues'],
  ['Bugs', 'bugs'], ['Vulnerabilities', 'vulnerabilities'], ['Security hotspots', 'security_hotspots'],
  ['Code smells', 'code_smells'], ['Violations', 'violations'], ['Non-comment lines', 'ncloc'],
  ['Lines to cover', 'lines_to_cover'], ['Uncovered lines', 'uncovered_lines'],
] as const;

function scan(row: Receipt | undefined) {
  return row && bound(row.binding.sonar) && row.head && row.sonar?.revision === row.head ? row.sonar : null;
}

function quality(data: Morning) {
  const rows = data.observations;
  const first = rows.length > 1 ? scan(rows[0]) : null;
  const last = scan(rows.at(-1));
  if (!last) return '<p>Last poll unconfirmed. No bound SonarQube gate, ratings or first-to-last comparison available.</p>' +
    (first ? '<p>Quality evidence was available at the first poll. Refresh it before relying on that earlier gate.</p>' : '');
  const comparable = first?.project === last.project && first.branch === last.branch;
  const lines = measures.map(([name, key, unit = '']) => {
    const read = (s: NonNullable<Receipt['sonar']>) => key === 'openIssues' ? s.openIssues : s.metrics[key];
    const a = comparable ? read(first) : null, b = read(last);
    const display = (n: number | null | undefined) => n == null ? '—' : key.endsWith('_rating') ? `${'ABCDE'[n - 1]} (${n})` : `${n}${unit}`;
    const delta = a == null || b == null ? null : Number((b - a).toFixed(10));
    const change = delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta}${unit ? ' pp' : ''}`;
    return `<tr><th scope="row">${name}</th><td>${text(display(a))}</td><td>${text(display(b))}</td><td>${text(change)}</td></tr>`;
  });
  const conditions = last.conditions?.map(c => `${c.metricKey}: ${c.status} · ${c.actualValue} (fails if ${c.comparator === 'GT' ? 'above' : 'below'} ${c.errorThreshold})`);
  return `<p class="notice"><strong>Last gate · ${text(last.gate)}</strong> · ${text(last.project)} / ${text(last.branch)}</p>
    ${facts({ 'Analysis ID': last.analysis, 'Analyzed': last.analyzed, 'Collected': last.collected,
      'Analysis age at collection': duration(Date.parse(last.collected!) - Date.parse(last.analyzed!)) })}
    <p>Analyzed revision · <code>${text(last.revision)}</code></p>
    <h3>Gate conditions</h3>${conditions?.length ? list(conditions) : '<p>No supported condition breakdown available.</p>'}
    <table><caption>${comparable ? `First gate ${text(first.gate)} → last gate ${text(last.gate)} · first analysis ${text(first.analysis)}` : 'No comparable first poll. Only the last bound analysis is shown.'}</caption>
    <thead><tr><th scope="col">Measure</th><th scope="col">First</th><th scope="col">Last</th><th scope="col">Change</th></tr></thead>
    <tbody>${lines.join('')}</tbody></table>
    <p>Only bound first and last polls are compared. A (1) is best, E (5) worst. Changes in percentages use percentage points (pp). A dash means unavailable, not zero. These measurements are not a security clearance.</p>`;
}

function unconfirmed(check: Receipt['ci'] | Receipt['sonar']) {
  if (!check) return 'no receipt';
  return bound(check.status) ? 'receipt not bound to this poll' : `reason: ${label(check.reason)}`;
}

function workflows(data: Morning) {
  const { observations, omega, handover: h } = data;
  const last = observations.at(-1);
  const receipts = observations.map((row, i) => {
    const { ci, binding, assessment } = row;
    return `<li><strong>Poll ${i + 1} · ${text(row.started)}</strong><br>Head · <code>${text(row.head)}</code>
      <br>CI · ${text(binding.ci)} · ${bound(binding.ci) ? `workflow ${text(ci?.workflow)}, run ${text(ci?.run)}, attempt ${text(ci?.attempt)} · collected ${text(ci?.collected)}` : unconfirmed(ci)}
      <br>SonarQube · ${text(binding.sonar)} · ${scan(row) ? `analysis ${text(row.sonar?.analysis)} · gate ${text(row.sonar?.gate)}` : unconfirmed(row.sonar)}
      ${assessment ? `<br>Review route · ${label(assessment.action)} · ${text(assessment.selection.findings)} open, ${text(assessment.selection.persistent)} persistent` : ''}</li>`;
  });
  return `<p>Last poll · <strong>CI ${text(last?.binding.ci)} · SonarQube ${text(last?.binding.sonar)}</strong></p>
    <p>Last poll revision · <code>${text(last?.head)}</code></p>
    ${facts({ 'Omega workflows': omega.workflows.length, Checkpoints: omega.checkpoints, Resumes: omega.resumes,
      'Recovery attempts': omega.recovered, 'Recovered polls completed': h.metrics.completedRecoveredPolls,
      'Observed head changes': data.revisionChanges.length })}
    ${receipts.length ? `<details><summary>Poll receipts (${receipts.length})</summary><ol>${receipts.join('')}</ol></details>` : '<p>No workflow receipts.</p>'}
    ${data.revisionChanges.length ? `<details><summary>Revision history</summary>${list(data.revisionChanges.map(c => `${c.epoch}: ${c.from} → ${c.to}`))}</details>` : ''}`;
}

function repairs(data: Morning) {
  const { activity: a, handover: { portfolio: p }, candidates } = data;
  return `${facts({ 'Remotely verified repairs': p.remotelyVerified.length, 'Live local passes only': p.localOnly.length,
    'Simulated local passes': p.simulatedLocal.length, 'Candidates generated': a.generated, 'Failed candidates': p.failed.length,
    Rejected: p.rejected.length, Withheld: p.withheld.length, Quarantined: p.quarantined.length })}
    <p>Branch checks do not verify unpublished patches. A local pass is not a hosted pass. Failed and rejected counts may overlap.</p>
    ${candidates.map(c => `<details><summary>${c.simulated ? 'Simulated' : 'Live'} candidate · local checks ${text(c.status)}</summary>
      <p>Patch digest · <code>${text(c.digest)}</code></p>${facts({ 'Failure reproduced': c.reproduced, Compiled: c.compiled,
        'Original assertions passed': c.originalPassed, 'Protected paths intact': c.protectedPathsIntact, 'Regression checks': c.regression,
        Cases: c.cases, Publication: c.publication, Outcome: c.outcome })}</details>`).join('')}`;
}

function continuity({ timing, run, config, heartbeats }: Morning) {
  return `<p>Planned window · ${text(config.start)} → ${text(config.end)} (${text(config.zone)})</p>
    <p>Actual run · ${text(run.started)} → ${text(run.finished)}</p>
    ${facts({ 'Target duration': duration(timing.targetMs), 'Elapsed time': duration(run.elapsedMs),
      'Observed active time': duration(timing.observedActiveMs), 'Longest continuous segment': duration(timing.longestSegmentMs),
      Heartbeats: timing.samples, Interruptions: timing.interruptions.length, 'Poll interval': duration(config.intervalMs),
      'Stopped by': run.stoppedBy, 'Last heartbeat': heartbeats.at(-1)?.at, 'Runtime limit': duration(config.runtimeLimitMs) })}
    <p>Active time excludes recorded gaps. Neither elapsed time nor heartbeats attest unattended operation or continuous coverage of the window.</p>
    ${timing.interruptions.length ? list(timing.interruptions.map(g => `${g.at} · ${g.reason}`)) : ''}`;
}

function consequence(item: Incident) {
  if (item.final === 'quarantined') return 'The writer may still be active. A retry could duplicate work.';
  if (item.final === 'local_passed') return 'The candidate remains unpublished and lacks independent hosted verification.';
  if (item.final === 'rejected') return 'The checks remain unsatisfied. The patch cannot be accepted.';
  if (item.final === 'stale') return 'The old evidence cannot support a decision on the new revision.';
  if (item.noLongerObserved) return 'The finding stays open. Absence from a scan does not establish resolution.';
  if (item.impact === 'VULNERABILITY') return 'Potential exposure remains unassessed at the cited revision.';
  if (item.source === 'github') return 'The failing attempt remains unexplained. Do not rely on it for release confidence.';
  return 'The finding remains open without a documented disposition.';
}

function actions(data: Morning) {
  const items = new Map(data.incidents.map(item => [item.id, item]));
  const decisions = data.handover.actions.map(row => {
    const item = items.get(row.incident)!;
    return `<article><h3>P${text(row.priority)} · ${text(item.title)}</h3>
      <p><strong>${text(row.action)}</strong></p>
      <p>Why · ${label(row.reason)}${item.impact ? ` · ${label(item.impact)}` : ''}${item.severity ? ` · ${text(item.severity)}` : ''} · ${item.prior ? 'carried forward' : 'new'} · ${text(item.repeated)} repeat observations.</p>
      <p>Decision · ${text(row.decision)}.</p><p><strong>If deferred:</strong> ${consequence(item)}</p>
      <details><summary>Evidence · ${text(row.evidence)}</summary>
        <p>${text(row.dependency)}</p><p>Last seen · ${text(item.lastSeenAt)} · <code>${text(item.lastSeenRevision)}</code></p>
        ${facts({ Source: item.source, Location: item.location, Severity: item.severity, Impact: item.impact })}</details></article>`;
  });
  const resolved = data.incidents.flatMap(i => i.resolution ? [`${i.title} · ${i.resolution.at} · ${i.resolution.reference}`] : []);
  return `${decisions.join('') || '<p>No open incident decisions. Missing evidence is not a pass.</p>'}
    ${resolved.length ? `<details><summary>Resolved with evidence (${resolved.length})</summary>${list(resolved)}</details>` : ''}`;
}

function provenance(data: Morning, revision: string) {
  const { handover: h, run, config } = data;
  return `${facts({ 'Run ID': run.id, Mode: run.mode, 'Input provenance': run.provenance, 'Evidence through': h.snapshotAt,
    'Generated at': h.generatedAt, 'Report schema': data.schema, 'Handover schema': h.schema })}
    <p>Local runtime source SHA · <code>${text(revision)}</code></p><p>Handover ID · <code>${text(h.id)}</code></p>
    ${links(data)}<h3>Limits of the evidence</h3>${list(h.limitations)}
    <details><summary>Reservations and limits</summary>${list((Object.keys(config.limits) as (keyof typeof config.limits)[])
      .map(k => `${k}: ${config.used[k]} / ${config.limits[k]}`))}</details>
    <details><summary>Evidence index</summary><p>Paths refer to the validated Morning Report JSON.</p>
      ${list([...h.claims.map(c => `${c.key}: ${c.refs.join(', ')}`), ...h.agents.map(a => `${a.agent}: ${a.refs.join(', ')}`)])}</details>`;
}

const styles = `
*{box-sizing:border-box}
:root{--ink:#142f37;--sea:#17635d;--quiet:#4a6064;--line:#cdd8d5;--paper:#fcfbf7;--rust:#944218}
body{margin:0;background:var(--paper);color:var(--ink);font:1rem/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
header{background:var(--ink);color:#fffaf0;border-bottom:4px solid #edaa6b}
header>div,main,nav,footer{width:min(62rem,90%);margin:auto}
header>div{padding:2.7rem 0 2rem}
.brand,small,h2 span,dt{font-size:.8rem;font-weight:650;letter-spacing:.05em;text-transform:uppercase}
.brand{color:#ffca98;display:flex;gap:.75rem;align-items:center;letter-spacing:.16em}
.brand:before{content:'';width:2.5rem;height:1.25rem;background:#ffbf86;border-radius:2rem 2rem 0 0;border-bottom:3px double var(--ink);box-shadow:0 2px #ffbf86}
h1,h2,h3,p,ul,ol,dl{margin:0 0 1rem}
h1,h2{font:normal clamp(1.65rem,4vw,2.35rem)/1.15 Georgia,serif;letter-spacing:-.025em}
h1{font-size:clamp(2.2rem,6.5vw,4.4rem);margin:.9rem 0}
h2{display:flex;gap:.8rem;align-items:baseline;margin-bottom:1.35rem}
h2 span{color:var(--rust);letter-spacing:.12em}
h3{font-size:1.12rem;margin-top:1.5rem;margin-bottom:.5rem}
small{display:inline-block;padding:.25rem .6rem;border:1px solid #93c8c0;color:#d8f6ed;border-radius:.25rem}
a,summary{cursor:pointer;color:var(--sea);font-weight:650;text-underline-offset:.22em}
a:hover,summary:hover{text-decoration-thickness:.15em;color:var(--rust)}
:focus-visible{outline:3px solid #a94a0b;outline-offset:4px}
nav{display:flex;flex-wrap:wrap;gap:.3rem 1.4rem;padding:.7rem 0;font-size:.94rem}
nav a{padding:.5rem 0}
section,footer{padding:clamp(1.6rem,4vw,2.65rem) 0;border-top:1px solid var(--line)}
section>:last-child,article>:last-child{margin-bottom:0}
section p,li{max-width:80ch}
.lead{font-size:clamp(1.15rem,3vw,1.5rem);line-height:1.4;max-width:56ch}
.notice{background:#f9ebda;border-left:.24rem solid #b96129;padding:1rem;max-width:none}
article{padding:1.3rem 0;border-top:1px solid var(--line)}
article h3{margin-top:0}
li+li{margin-top:.65rem}
ul,ol{padding-left:1.45rem}
li::marker{color:var(--sea)}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(13rem,100%),1fr));gap:1px;background:#e4eae7;border:1px solid var(--line);border-radius:.55rem;overflow:hidden}
dl div{display:flex;flex-direction:column;justify-content:space-between;gap:.45rem;padding:1rem;background:white}
dt,caption,footer{color:var(--quiet)}
dd{margin:0;font-weight:600;line-height:1.35}
#scorecard dd{color:var(--sea);font:600 1.6rem/1.2 system-ui,sans-serif}
code{font-size:.9em;color:var(--sea)}
details{border-top:1px solid var(--line);padding:.8rem 0}
details[open] summary{margin-bottom:.9rem}
table{width:100%;border-collapse:collapse;table-layout:fixed;margin:1.5rem 0 1rem;text-align:right}
caption{text-align:left;padding-bottom:.75rem}
th,td{padding:.58rem .7rem;border-bottom:1px solid var(--line)}
th:first-child{width:40%;text-align:left}
thead,tr:nth-child(even){background:#eaf1ed}
@media(max-width:38rem){header>div{padding:1.6rem 0}dl{grid-template-columns:repeat(2,minmax(0,1fr))}dl div{padding:.75rem}dt{font-size:.75rem}th,td{padding:.55rem .12rem;font-size:.85rem}th:first-child{width:36%}}
@media print{body{font-size:10pt;background:white}header,small,.brand{color:black;background:white}nav,footer{display:none}section,header>div{padding:1rem 0}h2,h3,summary{break-after:avoid}dl div,article,tr{break-inside:avoid}}
`;
const styleHash = createHash('sha256').update(styles).digest('base64');

// Caller validates the Morning projection against the independent ledger before rendering.
export function briefingHtml(data: Morning, delivery: Delivery, revision: string, patrolValidated = false): string {
  const { activity: a, run, handover: h, tirion } = data;
  const m = h.metrics;
  const first = h.claims.find(c => c.key === 'first');
  const sections = [
    ['decision', 'Executive decision', `<p class="lead"><strong>${label(run.status)}</strong> · ${text(h.health)}</p>
      <p>${text(run.started)} → ${text(run.finished)} · ${text(duration(run.elapsedMs))} elapsed.</p>
      <p>${text(h.claims.find(c => c.key === 'health')?.text)}</p>
      <p class="notice"><strong>First action</strong> · ${text(first?.text)}</p>
      <p>${text(h.claims.find(c => c.key === 'changes')?.text)} ${text(h.claims.find(c => c.key === 'repair')?.text)}</p>
      <p>This snapshot does not qualify an unattended run or authorize a repair, publication or merge.</p>`],
    ['scorecard', 'Scorecard', facts({ 'Polls completed / scheduled': `${a.completed} / ${a.scheduled}`,
      'Planned slots': m.plannedSlots, 'Collection failures': a.failed, 'Missed slots': a.missed,
      'Repositories observed': m.repositoriesObserved, 'Open decisions': a.decisions,
      'New incidents': a.discovered, 'Carried unresolved': a.carriedUnresolved, 'Repeated observations': a.repeatedObservations,
      'Watchtower checkpoints': data.timeline.filter(e => e.kind === 'patrol.watchtower').length,
      'Diagnostician checkpoints': data.timeline.filter(e => e.kind === 'patrol.diagnostician').length,
      'Policy assessments': data.observations.filter(o => o.assessment).length, 'Diagnosis reservations': a.diagnoses,
      'Repair starts': a.attempts, 'Local passes': m.localPasses, 'Hosted passes': m.remotePasses,
      'Native checkpoints': data.omega.checkpoints, 'Native resumes': data.omega.resumes,
      'Duplicates suppressed': a.duplicates, 'Resolved with evidence': a.resolved, 'No longer observed': a.noLongerObserved,
      'API reservations': a.apiReservations, 'Confirmed transport attempts': m.transportAttemptsConfirmed,
      Responses: m.responses, 'Actual network requests': m.actualNetworkRequests,
      'API failures': a.apiFailures, 'Unconfirmed reservations': m.unconfirmedReservations })],
    ['operations', 'Operational failures', operations(data, delivery)],
    ['quality', 'SonarQube quality gate', quality(data)],
    ['workflows', 'Workflows and recovery', workflows(data)],
    ['agents', 'Agent activity', `${data.handover.agents.map(agent => `<h3>${text(agent.agent)}</h3><p>${text(agent.summary)}</p>`).join('')}
      ${facts({ 'Model reservations': m.modelReservations, 'Worker requests': m.workerRequests, 'Input tokens': tirion.inputTokens,
        'Output tokens': tirion.outputTokens, 'Estimated cost (USD micros)': tirion.cost, 'Repair reservations': a.repairReservations })}
      <p>Routing decisions are not proof of root cause. Unavailable usage and cost are not zero.</p>`],
    ['repairs', 'Repair verification', repairs(data)],
    ['continuity', 'Continuity', continuity(data)],
    ['actions', 'Prioritized morning actions', actions(data)],
    ['evidence', 'Provenance and limits', (patrolValidated ? '<p>Ledger replay validated. First seen means first observed in this monitor history; no legacy repairs imported.</p>' : '') + provenance(data, revision)],
  ] as const;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'sha256-${styleHash}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>Operation Final Dawn · Morning report · ${text(run.id)}</title><style>${styles}</style></head>
<body><header id="top"><div><div class="brand">Dawnproof · Morning report</div><h1>Operation Final Dawn</h1>
<p>${text(data.repository)} / ${text(h.branch)} · ${text(h.snapshotAt)}</p>
<small>${publicMonitor(data) ? 'Public read-only monitoring' : 'Not a public monitoring attestation'} · ${text(h.evidence)}</small></div></header>
<nav aria-label="Briefing shortcuts"><a href="#decision">Decision</a><a href="#operations">Failures</a><a href="#quality">Quality</a><a href="#actions">Actions (${text(a.decisions)})</a><a href="#evidence">Evidence</a></nav>
<main>${sections.map(([id, heading, body], i) => `<section id="${id}" aria-labelledby="${id}-title"><h2 id="${id}-title"><span>${String(i + 1).padStart(2, '0')}</span>${heading}</h2>${body}</section>`).join('\n')}</main>
<footer>End of report · <a href="#top">Back to top</a></footer></body></html>\n`;
}
