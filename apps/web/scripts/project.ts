// Offline release tool, not imported by Next. One v2 document on stdin, only its
// validated projection on stdout. Never pass browser-selected paths to the CLI.
import { maxBytes, parseReport } from '../lib/evidence.ts';
let raw = '';
try {
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    raw += chunk;
    if (raw.length > maxBytes) throw new Error();
  }
  const report = parseReport(raw);
  if (!report.run.finished) throw new Error();
  console.log(JSON.stringify(report, null, 2));
} catch {
  console.error('Rejected incomplete, oversized or unsafe v2 report.');
  process.exitCode = 1;
}
