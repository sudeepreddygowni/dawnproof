import { runFixture } from '../src/host.js';

process.umask(0o077);
const [namespace, barrier] = process.argv.slice(2);
if (!namespace?.startsWith('test-')) throw new Error('Missing test namespace');
const result = await runFixture(namespace, {
  ...(barrier === 'worker' ? { workerReady: () => process.send?.('worker') } : {}),
  async verifying() {
    if (barrier !== 'verify') return;
    process.send?.('verify');
    await new Promise<void>(resolve => setTimeout(resolve, 15_000));
  },
});
process.send?.(result);
