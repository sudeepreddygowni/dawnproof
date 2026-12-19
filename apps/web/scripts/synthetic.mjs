import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (process.env.VERCEL || process.env.DATABASE_URL || process.env.NODE_ENV === 'production') {
  throw new Error('Use a local checkout without hosted storage.');
}
const folder = mkdtempSync(join(realpathSync(tmpdir()), 'dawnproof-ui-'));
const child = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', '3123'],
  {
    stdio: 'inherit',
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NEXT_TELEMETRY_DISABLED: '1',
      DAWNPROOF_ORIGIN: 'http://127.0.0.1:3123',
      DAWNPROOF_TEST_DB: join(folder, 'control.sqlite'),
      DAWNPROOF_SYNTHETIC: '1',
      DAWNPROOF_ALLOW_MONITORING: '0',
      DATABASE_URL: '',
    },
  },
);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
child.once('exit', (code) => {
  rmSync(folder, { recursive: true, force: true });
  process.exitCode = code ?? 1;
});
