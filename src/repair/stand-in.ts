// Deterministic child used only for the fixture. Exercising a real write in
// the supervised process makes death after modification observable.
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';

const [scenario, session] = process.argv.slice(2);
const parent = process.ppid;
setInterval(() => { if (process.ppid !== parent || process.ppid === 1) process.exit(2); }, 100).unref();
const file = 'src/currency.ts';
if (process.permission.has('net') || process.permission.has('child') ||
    process.permission.has('fs.read', '/etc/passwd') || process.permission.has('fs.write', 'test/currency.test.mjs') ||
    ['GROQ_API_KEY', 'GH_TOKEN', 'GITHUB_TOKEN', 'SONAR_TOKEN', 'SSH_AUTH_SOCK'].some(key => process.env[key])) {
  throw new Error('Fixture isolation failed');
}
if (scenario === 'hang') {
  process.stdout.write('running\n');
  await setTimeout(4000);
  process.exit(2);
}
if (scenario === 'invalid') { console.log('not JSON'); process.exit(0); }
if (scenario === 'nonzero') process.exit(7);
const denied = scenario === 'denied';
if (!denied) {
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace('* 10;', scenario === 'wrong' ? '* 99;' : '* 100;'));
}
if (scenario === 'modified') {
  process.stdout.write('modified\n');
  await setTimeout(2000);
  process.exit(2);
}
console.log(JSON.stringify({ schema_version: 1, session_id: session, exit_code: Number(denied),
  exit_classification: denied ? 'permission_fail' : 'success', model_steps: 0, sandbox_degraded: false,
  structured_output: { status: 'candidate', uncertainty: 'local_checks_required' } }));
process.exitCode = Number(denied);
