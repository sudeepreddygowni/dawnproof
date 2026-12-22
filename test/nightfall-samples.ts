// Offline only. Keep supervisor handles, patches, and SQLite state in private test namespaces.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hash } from '../src/fixture.js';
import { markdown } from '../src/markdown.js';
import { renderSaved } from '../src/night.js';
import { NightStore, type Window } from '../src/night-state.js';
import type { Sources } from '../src/night-workflow.js';
import { controlAttempt, replayEvidence } from '../src/repair/cli.js';
import { runRepair } from '../src/repair/engine.js';
import { buildTask } from '../src/repair/task.js';
import { report, validateReport } from '../src/reporter.js';
import { schedule } from '../src/scheduler.js';
import { stateDirectory } from '../src/state-path.js';
import { observations, start, transport, window } from './night-fixtures.js';

export function quietSources(): Sources {
  const base = observations();
  return { ...base,
    async ci(head, send) {
      return { ...await base.ci(head, send), workflowId: 457728724, workflowPath: '.github/workflows/ci.yml',
        seeded: false, headSha: head, status: 'passed', reason: 'required_checks_passed' };
    },
    async sonar(head, send) {
      const scan = await base.sonar(head, send);
      return { ...scan, analyzedAt: scan.collectedAt, issues: [], reason: 'gate_ok', status: 'passed', gate: 'OK' };
    } };
}

const scenarios = ['quiet', 'missing', 'blocked', 'interrupted', 'success', 'failed-replay'] as const;
async function sample(kind: typeof scenarios[number]) {
  const namespace = `test-${randomUUID()}`;
  const id = `synthetic-${kind}`;
  const fixture = kind === 'success' || kind === 'failed-replay';
  const at = fixture ? Date.now() : start;
  const config: Window = { ...window, id, zone: 'UTC', start: new Date(at).toISOString(),
    end: new Date(at + 180_000).toISOString(), maxRuntimeMs: 180_000,
    mode: fixture ? 'fixture' : 'monitor', limits: { ...window.limits, apiRequests: fixture ? 0 : 2, repairs: fixture ? 1 : 0 } };
  if (kind === 'failed-replay') {
    // Exercise terminal reconciliation of a separately run, deliberately wrong fixture, not another launch.
    const evidence = replayEvidence();
    const rejected = await runRepair({ namespace, evidence, task: buildTask(evidence, 'fixture'),
      fresh: async () => true, scenario: 'wrong' });
    assert.equal(rejected.outcome, 'verification_failed');
  }
  const cancel = new AbortController();
  const failed = observations();
  const blocked: Sources = { ...failed,
    async ci(head, send) {
      return { ...await failed.ci(head, send), workflowId: 457728724, workflowPath: '.github/workflows/ci.yml',
        seeded: false, headSha: head };
    },
    async sonar(head, send) {
      const scan = await failed.sonar(head, send);
      return { ...scan, analyzedAt: scan.collectedAt };
    } };
  const sources = kind === 'missing' ? { ...failed, head: async () => null } : kind === 'quiet' ? quietSources() : blocked;
  const run = await schedule(config, fixture ? { namespace, drive: 'once' } : {
    namespace, drive: 'once', sources, transport, now: () => start, signal: cancel.signal,
    progress(stage) { if (kind === 'interrupted' && stage === 'hosted.saved') cancel.abort(); } });
  const data = report(run);
  const saved = renderSaved(id, namespace);
  assert.deepEqual(saved, data);
  const json = JSON.stringify(data, null, 2) + '\n';
  const md = markdown(data);
  assert.equal(markdown(saved), md);
  assert.doesNotMatch(json + md, /\/Users\/|\/home\/|gh[pousr]_|github_pat_|gsk_|postgres(?:ql)?:\/\/|Bearer |sess_[a-f0-9]{16}/i);
  using store = new NightStore(namespace);
  validateReport(store.read(id)!, JSON.parse(json));
  assert.equal(data.activity.genuineAttempts + data.activity.verified, 0);
  assert.equal(data.handover.metrics.localPasses, Number(kind === 'success'));
  if (fixture) {
    // Check the report against the independent repair journal, not just another rendering of Night.
    const candidate = data.candidates[0]!;
    const actual = controlAttempt('reconcile', buildTask(replayEvidence(), 'fixture').attemptId, namespace);
    assert.ok('events' in actual);
    assert.equal(actual.outcome, candidate.outcome);
    assert.equal(actual.events.filter(e => e.kind === 'worker.started').length, 1);
    const detail = (name: string) => actual.events.find(e => e.kind === name)!.detail;
    assert.equal(detail('before').test.reproduced, true);
    assert.equal(detail('before').testBlob, detail('after').testBlob);
    assert.equal(candidate.testBlob, detail('after').testBlob);
    assert.equal(candidate.digest, hash(detail('patch').diff));
    assert.equal(candidate.sourceHash, detail('after').sourceHash);
    assert.equal(candidate.supervisor, detail('worker.started').id);
    assert.equal(candidate.planDigest, hash(JSON.stringify(detail('launch.claimed').plan)));
    assert.equal(candidate.originalPassed, detail('after').test.passed);
    assert.equal(candidate.regression, detail('after').regression.passed);
    assert.equal(candidate.originalPassed, kind === 'success');
    assert.equal(candidate.feedback?.reason, actual.feedback.reason);
  }
  if (kind === 'failed-replay') assert.equal(data.handover.portfolio.failed.length, 1);
  if (kind === 'missing') assert.equal(data.activity.failed, 1);
  if (kind === 'interrupted') assert.equal(data.activity.interrupted, 1);
  if (kind === 'quiet') assert.equal(data.handover.health, 'observed checks passed');
  if (kind === 'blocked') {
    assert.equal(data.queue.length, 2);
    assert.equal(data.handover.health, 'failure observed');
  }
  for (const [name, content] of [['morning-report.json', json], ['morning-report.md', md]] as const) {
    writeFileSync(join(stateDirectory(namespace), name), content, { flag: 'wx', mode: 0o600, flush: true });
  }
  return { kind, namespace, id: data.handover.id, json: hash(json), md: hash(md),
    polls: data.activity.completed, decisions: data.activity.decisions, checkpoints: data.omega.checkpoints,
    repairCheckpoints: data.candidates[0]?.checkpoints ?? 0, digest: data.candidates[0]?.digest ?? null,
    verdict: data.candidates[0]?.outcome ?? data.run.status, feedback: data.candidates[0]?.feedback?.reason ?? null };
}
if (import.meta.main) {
  process.umask(0o077);
  for (const kind of scenarios) console.log(JSON.stringify(await sample(kind)));
}
