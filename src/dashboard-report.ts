import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The Morning Report HTML is the dashboard's own MorningReport component, rendered by
// apps/web/scripts/standalone-report.mjs with the site's built CSS. Fixed command, no
// shell, report bytes on stdin. Returns null where the web app or its build is absent
// (such as the sealed monitor runtime); the caller then keeps the legacy renderer.
const web = (path: string) => fileURLToPath(new URL(`../../apps/web/${path}`, import.meta.url));

export function dashboardHtml(reportJson: string): string | null {
  const script = web('scripts/standalone-report.mjs');
  if (!existsSync(script) || !existsSync(web('.next/server/app/index.html'))) return null;
  const run = spawnSync(process.execPath, [script, '-', '-'], {
    cwd: web(''), input: reportJson, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024,
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
  });
  if (run.status !== 0 || !run.stdout.startsWith('<!DOCTYPE html>')) {
    throw new Error(`Dashboard report failed: ${run.error?.message ?? (run.stderr.slice(run.stderr.search(/\w*Error\b/)).slice(0, 800).trim() || run.status)}`);
  }
  return run.stdout;
}
