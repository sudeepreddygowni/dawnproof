import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { InMemoryOmegaDurableTaskJournalStore } from '@future-agi/omega-core';
import test from 'node:test';
import { candidate, checkConversion, incident, localVerdict, simulateRepair } from '../src/fixture.js';
import { fixtureWorkflow } from '../src/workflow.js';

test('keyless Omega graph runs a supervised simulated repair and commits native checkpoints', async () => {
  using db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE snapshots (id TEXT PRIMARY KEY, next TEXT)');
  const insert = db.prepare('INSERT INTO snapshots VALUES (?, ?)');
  const { runner, workflow } = fixtureWorkflow({
    journal: { store: new InMemoryOmegaDurableTaskJournalStore(), runId: 'smoke' },
    repair: () => simulateRepair(process.cwd()),
    onCheckpoint(checkpoint) {
      insert.run(checkpoint.id, JSON.stringify(checkpoint.nextNodeIds));
    },
  });
  const result = await runner.run(workflow, { input: incident });
  assert.equal(result.status, 'succeeded', JSON.stringify(result.steps.at(-1)));
  assert.equal(result.output, localVerdict);
  assert.deepEqual(result.steps.map(step => step.nodeId),
    ['input', 'reproduce', 'diagnose', 'repair', 'verify', 'final']);
  assert.ok(db.prepare('SELECT id FROM snapshots WHERE next = ?').get('["verify"]'));
  assert.throws(() => checkConversion(10), assert.AssertionError);
  checkConversion(100);
});

test('a plausible but wrong simulated patch cannot pass the original assertion', async () => {
  const { runner, workflow } = fixtureWorkflow({
    journal: { store: new InMemoryOmegaDurableTaskJournalStore(), runId: 'bad-patch' },
    repair: async () => candidate('bad-patch', 99),
  });
  const result = await runner.run(workflow, { input: incident });
  assert.equal(result.status, 'failed');
  assert.equal(result.steps.at(-1)?.nodeId, 'verify');
  assert.notEqual(result.output, localVerdict);
});
