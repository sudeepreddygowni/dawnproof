import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createShellSubagentProfile, LocalSandbox, SubagentSupervisor } from '@future-agi/omega-core';

export const incident = {
  repoId: 1, runId: 42, attempt: 1, sha: 'a'.repeat(40),
};
export type Incident = typeof incident;
export const hash = (text: string) => createHash('sha256').update(text).digest('hex');
export const diagnosis = 'The fixture uses 10 cents per dollar instead of 100.';
export const localVerdict = 'fixture_local_pass_remote_unverified';

// This is the same assertion before and after the patch. Never evaluate generated code.
export function checkConversion(centsPerDollar: number): void {
  assert.equal(3 * centsPerDollar, 300);
}

export function reproduce(): string {
  assert.throws(() => checkConversion(10), assert.AssertionError);
  return '3 dollars converted to 30 cents; expected 300';
}

export type Receipt = { sessionId: string; centsPerDollar: number; diffHash: string; simulated: true };

export function candidate(sessionId: string, centsPerDollar: number): Receipt {
  if (!sessionId || !Number.isSafeInteger(centsPerDollar) || centsPerDollar === 10) {
    throw new Error('Invalid simulated repair');
  }
  return { sessionId, centsPerDollar, diffHash: hash(`centsPerDollar:10->${centsPerDollar}`), simulated: true };
}

// No external command, prompt, path or model is selectable by the fixture input.
export async function simulateRepair(
  root: string, onReady?: () => void, onStart?: (sessionId: string) => void,
): Promise<Receipt> {
  const worker = fileURLToPath(new URL('./fixture-worker.js', import.meta.url));
  const supervisor = new SubagentSupervisor({ maxConcurrent: 1 });
  const sandbox = new LocalSandbox({
    mode: 'local', root, inheritEnv: false, commandAllowlist: [process.execPath],
    tempDirectory: 'shared', env: { HOME: root, TMPDIR: root, TEMP: root, TMP: root },
    maxOutputBytes: 512,
  });
  try {
    const profile = createShellSubagentProfile({
      id: 'simulated-repair', command: process.execPath, timeoutMs: 8_000,
      args: ['--permission', `--allow-fs-read=${worker}`, worker, ...(onReady ? ['--hold'] : [])],
    });
    const session = await supervisor.start({
      task: 'Correct the simulated cents-per-dollar constant', stdin: '', profile, sandbox,
      onStdoutChunk: chunk => { if (chunk.includes('ready')) onReady?.(); },
    });
    try {
      onStart?.(session.id);
    } catch (error) {
      await supervisor.cancel(session.id, 'Session evidence unavailable');
      await supervisor.wait(session.id);
      throw error;
    }
    const { result } = await supervisor.wait(session.id);
    if (result?.status !== 'succeeded' || result.exitCode !== 0 || result.stdout.length > 128) {
      throw new Error('Simulated worker failed');
    }
    const patch: unknown = JSON.parse(result.stdout);
    if (!patch || typeof patch !== 'object' || !('simulated' in patch) || patch.simulated !== true ||
        !('centsPerDollar' in patch) || typeof patch.centsPerDollar !== 'number') {
      throw new Error('Malformed fixture response');
    }
    return candidate(session.id, patch.centsPerDollar);
  } finally {
    supervisor.dispose();
    await sandbox.dispose();
  }
}
