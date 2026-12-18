import assert from 'node:assert/strict';
import { existsSync, mkdtempDisposableSync, mkdtempSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

test('the diagnostic installer requires a separate pin and verifies the downloaded file before execution', () => {
  // Inspect the recipe only: no Docker daemon, network, installer or shell.
  const recipe = readFileSync('test/first-light.Dockerfile', 'utf8').replaceAll(/\\\n[ \t]*/g, '');
  assert.match(recipe, /^ARG TIRION_INSTALLER_SHA256$/m);
  const verify = `printf '%s  tirion-install.sh\\n' "$TIRION_INSTALLER_SHA256" | sha256sum --check --strict --status`;
  assert.ok(recipe.includes(`-o tirion-install.sh && ${verify} && sh ./tirion-install.sh --version 0.4.0.980 `));
});

test('the canary only passes on a fresh marker in a private Omega directory', { skip: process.platform === 'win32' }, async () => {
  // Import just the marker check; never run the unconfined filesystem or network probes.
  const canary = pathToFileURL(resolve('test/omega-canary.mjs')).href;
  const { markPrivateTemp }: { markPrivateTemp: (dir: string, env: NodeJS.ProcessEnv) => boolean } = await import(canary);
  using root = mkdtempDisposableSync(join(tmpdir(), 'diagnostic-'));
  const directory = mkdtempSync(join(root.path, 'omega-tmp-'));
  const alias = join(root.path, 'omega-tmp-abcdef');
  symlinkSync(directory, alias);
  const aliases = (dir: string) => ({ TMPDIR: dir, TMP: dir, TEMP: dir });
  const scratch = join(directory, 'scratch');
  assert.equal(markPrivateTemp(root.path, aliases(root.path)), false);
  assert.equal(markPrivateTemp(alias, aliases(alias)), false);
  assert.equal(markPrivateTemp(directory, { TMP: directory, TEMP: directory }), false);
  assert.equal(markPrivateTemp(directory, { ...aliases(directory), TMP: root.path }), false);
  assert.equal(existsSync(scratch), false);
  assert.equal(markPrivateTemp(directory, aliases(directory)), true);
  assert.equal(readFileSync(scratch, 'utf8'), String(process.pid));
  assert.equal(markPrivateTemp(directory, aliases(directory)), false);
});
