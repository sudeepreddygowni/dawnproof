import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { initialSchema, activationSchema } from '../lib/database.ts';

const original = readFileSync('../../runs/stage-08/schema.sql', 'utf8');
const upgrade = readFileSync('migrations/002-activation.sql', 'utf8');

test('published v1 and additive v2 match the control adapter and survive replay', () => {
  assert.equal(original, `BEGIN;\n${initialSchema}\nCOMMIT;\n`);
  assert.equal(upgrade, `BEGIN;\n${activationSchema}\nCOMMIT;\n`);
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(original);
    db.exec("INSERT INTO workspaces VALUES('a','owner','{}'), ('b','other','{}')");
    db.exec("INSERT INTO runners(id,workspace,expires,details) VALUES ('r','a',1,'{}')");
    db.exec(upgrade);
    db.exec(upgrade);
    assert.deepEqual(
      db
        .prepare('SELECT version FROM schema_migrations ORDER BY version')
        .all()
        .map((row) => row.version),
      [1, 2],
    );
    assert.equal(db.prepare('SELECT workspace FROM runners').get()?.workspace, 'a');
    assert.throws(
      () =>
        db.exec(
          "INSERT INTO commands(id,workspace,runner,request,fingerprint,created,payload) VALUES('c','b','r','k','f',1,'{}')",
        ),
      /FOREIGN KEY/,
    );
    assert.throws(
      () => db.exec("INSERT INTO delivery_receipts VALUES('a','missing','f')"),
      /FOREIGN KEY/,
    );
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});
