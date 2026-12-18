import preflight from './snapshots/preflight.json';
import monitored from './snapshots/monitor.json';
import fixture from './snapshots/fixture.json';
import { morning } from './evidence.ts';

export const catalog = [preflight, monitored, fixture].map((snapshot) => morning.parse(snapshot));
