import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { exportNight } from '../src/continuous.js';
import { reportAvailability } from '../src/control-contract.js';
import { hash } from '../src/fixture.js';
import { markdown } from '../src/markdown.js';
import { renderSaved } from '../src/night.js';
import { attemptIdentity } from '../src/repair/task.js';
import { report } from '../src/reporter.js';
import { schedule } from '../src/scheduler.js';
import { stateDirectory } from '../src/state-path.js';
import { readStatus } from '../src/status.js';
import { observations, start, transport, window } from './night-fixtures.js';
import { workspace } from './support.js';

test('blocked live policy remains inert, exports v3 privately and advertises only a complete terminal manifest', async t => {
  const { namespace } = workspace(t);
  const config = { ...window, mode: 'live' as const, maxRuntimeMs: 60_000 };
  let at = start;
  const run = await schedule(config, { namespace, drive: 'window', sources: observations(), transport,
    now: () => at, monotonic: () => at - start, async pause(ms) { at += ms; } });
  const data = report(run);
  assert.equal(data.schema, 'dawnproof.morning.v3');
  assert.equal(data.tirion.enabled, false);
  assert.equal(data.activity.genuineAttempts + data.activity.simulatedAttempts, 0);
  assert.equal(data.tirion.modelRequests, null);
  assert.equal(data.tirion.cost, null);
  assert.equal(data.heartbeats.at(-1)?.state, 'terminal');
  assert.deepEqual(renderSaved(config.id, namespace), data);
  const root = stateDirectory(namespace);
  const status = readStatus(root, config.id, at);
  const manifest = exportNight(data, namespace);
  assert.ok(status && manifest.state === 'ready');
  assert.deepEqual(reportAvailability(status, manifest), manifest);
  for (const [name, digest] of Object.entries(manifest.artifacts)) {
    assert.equal(hash(readFileSync(join(root, `report-${config.id}`, name), 'utf8')), digest);
  }
  assert.equal(reportAvailability(undefined, manifest).state, 'unavailable');
  assert.equal(reportAvailability({ ...status, state: 'polling' }, manifest).state, 'unavailable');
  assert.equal(reportAvailability(status, { ...manifest, shiftId: 'wrong' }).state, 'unavailable');
  const incomplete = structuredClone(manifest);
  Reflect.deleteProperty(incomplete.artifacts, 'dashboard.json');
  assert.equal(reportAvailability(status, incomplete).state, 'unavailable');
});

test('synthetic report inputs: reservation is not a worker; usage is strictly projected and never inferred from limits', async t => {
  const { namespace } = workspace(t);
  const run = await schedule({ ...window, mode: 'live' }, { namespace, drive: 'once', now: () => start,
    sources: observations(), transport });
  const poll = run.polls[0]!;
  const attempt = attemptIdentity('live').attemptId;
  poll.reservation = { attempt, deadlineMs: start + 1000, authorizationRef: hash('synthetic') };
  assert.equal(report(run).tirion.outcome, 'ambiguous');
  assert.equal(report(run).activity.genuineAttempts, 0);
  poll.repair = { incident: attempt, outcome: 'repair_failed', supervisorId: null, durationMs: 72,
    patch: null, checkpoints: 3, resumed: 0, workerStarted: true, simulated: false,
    worker: { classification: 'failure', session: 'sess_1234567890abcdef', provider: 'openai_codex', model: 'gpt-6.3-astra',
      exit: 1, started: null, ended: null, modelSteps: 1, requests: 1, inputTokens: 25, outputTokens: null,
      estimatedUsdMicros: null, subscriptionCoveredUsdMicros: null } };
  const data = report(run);
  assert.equal(data.tirion.outcome, 'failure');
  assert.equal(data.activity.genuineAttempts, 1);
  assert.equal(data.tirion.modelRequests, 1);
  assert.equal(data.tirion.inputTokens, 25);
  assert.equal(data.tirion.outputTokens, null);
  assert.equal(data.tirion.cost, null);
  Object.assign(poll.repair.worker!, { session: 'token-secret', model: '/Users/unrelated', prompt: 'private', requests: -1 });
  const redacted = report(run);
  assert.equal(redacted.tirion.modelRequests, null);
  assert.doesNotMatch(JSON.stringify(redacted) + markdown(redacted), /token-secret|unrelated|private|prompt/);
  poll.repair.simulated = true;
  assert.equal(report(run).activity.genuineAttempts, 0);
});
