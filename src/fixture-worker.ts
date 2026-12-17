// Trusted stand-in, not Tirion. The only output is a simulated data patch, never code.
import { setTimeout } from 'node:timers/promises';

if (process.permission.has('fs.write') || process.permission.has('net') || process.env.GROQ_API_KEY) {
  throw new Error('Unsafe fixture permissions');
}
if (process.argv[2] === '--hold') {
  // Give the crash test a positive acknowledgement *from the running worker*.
  process.stdout.write('ready\n');
  await setTimeout(3_000);
}
process.stdout.write('{"simulated":true,"centsPerDollar":100}\n');
