import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { briefingHtml } from '../src/briefing-html.js';
import type { Night, Poll } from '../src/night-state.js';
import { report } from '../src/reporter.js';
import { organization, projectKey } from '../src/sonar.js';
import { qualityIncidents } from '../src/verification.js';
import { sha, start, window } from './night-fixtures.js';

// In-memory receipts only. A public label exercises link policy, not a network call.
const runtime = 'a'.repeat(40);
function poll(i: number, coverage: number): Poll {
  const at = start + i * window.intervalMs;
  const collectedAt = new Date(at).toISOString();
  const failed = coverage < 80;
  return { epoch: `p${i}`, head: sha, started: at, completed: at, decision: true,
    ci: { source: 'github', sha, headSha: sha, branch: 'main', runId: 1234, attempt: 2, collectedAt,
      workflowPath: '.github/workflows/ci.yml', workflowId: 457728724, seeded: false,
      status: 'passed', reason: 'required_checks_passed' },
    sonar: { source: 'sonar', projectKey, organization, branch: 'main', sha, analysisId: `scan${i}`,
      collectedAt, analyzedAt: collectedAt, gate: failed ? 'ERROR' : 'OK', status: failed ? 'failed' : 'passed',
      reason: failed ? 'gate_error' : 'gate_ok', metrics: { ncloc: 400, coverage, bugs: 0, reliability_rating: 1,
        security_rating: 2, sqale_rating: 3 }, issues: [], conditions: [{ metricKey: 'coverage', comparator: 'LT',
          actualValue: String(coverage), errorThreshold: '80', status: failed ? 'ERROR' : 'OK' }] } };
}
function night(polls: Poll[]): Night {
  return { config: window, inputs: 'injected', started: start, finished: polls.at(-1)?.completed ?? start,
    nextAt: start, cooldown: 0, stop: 'once', duplicates: 0, fixtureNamespace: 'test-html', polls,
    used: { incidents: 0, diagnoses: 0, repairs: 0, apiRequests: 0, modelRequests: 0 }, incidents: [], events: [] };
}

test('ten deterministic sections, strict offline CSP and no markup from hostile fields', () => {
  const data = report(night([poll(0, 90)]));
  const value = `</title><script>alert('x')</script><img src="bad">&`;
  data.run.id = value;
  data.handover.agents[0]!.summary = value;
  data.handover.claims[0]!.text = value;
  const html = briefingHtml(data, 'disabled', value);
  assert.equal(html, briefingHtml(data, 'disabled', value));
  assert.equal(html.match(/<section /g)?.length, 10);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /name="viewport"/);
  assert.match(html, /default-src 'none'; script-src 'none'/);
  const css = html.match(/<style>([\s\S]+?)<\/style>/)![1]!;
  assert.ok(html.includes(`style-src 'sha256-${createHash('sha256').update(css).digest('base64')}'`));
  assert.match(html, /&lt;script&gt;alert\(&#39;x&#39;\)&lt;\/script&gt;&lt;img src=&quot;bad&quot;&gt;&amp;/);
  assert.doesNotMatch(html, /<(?:script|img|iframe|link|form)\b|href="(?!#)|@import|url\(/i);
  for (const [, anchor] of html.matchAll(/href="#([a-z]+)"/g)) assert.ok(html.includes(`id="${anchor}"`));
  assert.match(html, /synthetic or injected inputs/);
  assert.match(html, /does not qualify an unattended run/);
});

test('quality changes need bound endpoints; only evidenced public monitors get external links', () => {
  const run = night([poll(0, 90.1), poll(1, 75.2)]);
  run.inputs = 'public';
  const html = briefingHtml(report(run), 'delivered', runtime);
  assert.match(html, /Public read-only monitoring/);
  assert.match(html, /First gate OK → last gate ERROR/);
  assert.match(html, /coverage: ERROR · 75.2 \(fails if below 80\)/);
  assert.match(html, /90\.1%<\/td><td>75\.2%<\/td><td>-14\.9 pp/);
  assert.match(html, /Security<\/th><td>B \(2\)/);
  assert.match(html, /Bugs<\/th><td>0<\/td><td>0<\/td><td>0/);
  assert.ok(html.includes(`Local runtime source SHA · <code>${runtime}</code>`));
  assert.deepEqual([...html.matchAll(/href="(https:[^"]+)"/g)].map(match => match[1]), [
    `https://github.com/sudeepreddygowni/dawnproof/commit/${sha}`,
    'https://github.com/sudeepreddygowni/dawnproof/actions/runs/1234/attempts/2',
    `https://sonarcloud.io/dashboard?id=${projectKey}`,
  ]);
  run.polls[0]!.sonar!.sha = runtime;
  const partial = briefingHtml(report(run), 'delivered', runtime);
  assert.doesNotMatch(partial, /90\.1%|-14\.9 pp/);
  assert.match(partial, /No comparable first poll/);
  run.polls[1]!.sonar!.analyzedAt = null;
  run.polls[1]!.ci!.headSha = runtime;
  const unbound = briefingHtml(report(run), 'blocked', runtime);
  assert.doesNotMatch(unbound, /75\.2%|Last gate ·|B \(2\)|sonarcloud\.io|actions\/runs|reason: gate error/);
  assert.match(unbound, /Last poll unconfirmed/);
});

test('previously unresolved findings keep reasons, evidence and consequences despite suppression', () => {
  const scan = poll(0, 85);
  const run = night([scan]);
  scan.sonar!.issues = [{ key: 'finding', type: 'VULNERABILITY', rule: 'typescript:S1234', severity: 'HIGH', path: null }];
  run.carried = qualityIncidents(scan.sonar!, sha);
  run.duplicates = 1;
  run.events.push({ kind: 'incident.duplicate', ref: run.carried[0]!.key, at: start });
  const html = briefingHtml(report(run), 'ambiguous', runtime);
  assert.match(html, /P1 · SonarQube/);
  assert.match(html, /Why · .*carried forward · 1 repeat/);
  assert.match(html, /Evidence · \/incidents\/0/);
  assert.match(html, /If deferred:<\/strong> Potential exposure remains unassessed/);
  assert.match(html, /Reconcile the receipt; do not retry/);
  assert.match(html, /Remotely verified repairs<\/dt><dd>0/);
  assert.match(html, /Simulated local passes<\/dt><dd>0/);
  assert.match(html, /A local pass is not a hosted pass/);
});

test('missing observations, gaps and delivery outcomes stay distinct from passes', () => {
  const run = night([]);
  run.events.push({ kind: 'poll.missed', ref: null, at: start });
  const data = report(run);
  for (const delivery of ['disabled', 'blocked', 'pending', 'rejected', 'ambiguous', 'delivered'] as const) {
    const html = briefingHtml(data, delivery, runtime);
    assert.ok(html.includes(`Slack · ${delivery}`));
    assert.match(html, /1 missed slots/);
    assert.match(html, /No poll receipts/);
    assert.match(html, /Observed active time<\/dt><dd>unavailable/);
    assert.doesNotMatch(html, /observed checks passed|href="https:/);
  }
});
