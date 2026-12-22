import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

// Renders the dashboard's own MorningReport component with the site's compiled CSS. Needs `npm run build`.
const built = existsSync(new URL('../.next/server/app/index.html', import.meta.url));
const snapshot = readFileSync(new URL('../lib/snapshots/preflight.json', import.meta.url));
const load = async () => (await import('../scripts/standalone-report.mjs')).standaloneReport;

test('standalone report is the dashboard component, offline and deterministic', { skip: !built && 'no build' }, async () => {
  const render = await load();
  const html = await render(snapshot);
  assert.equal(html, await render(snapshot));
  assert.match(html, /<article class="paper stack">/);
  assert.match(html, /<h1>Morning Report<\/h1>/);
  assert.equal(html.match(/<div class="receipt">/g)?.length, 6);
  const css = html.match(/<style>([\s\S]+?)<\/style>/)![1]!;
  assert.ok(html.includes(`style-src 'sha256-${createHash('sha256').update(css).digest('base64')}'`));
  assert.match(html, /script-src 'none'/);
  assert.doesNotMatch(html, /<script\b|\sstyle="|url\((?!data:)|@import|\ssrc="/);
  assert.match(css, /font-family:"?Hanken Grotesk/);
});

test('standalone report refuses input that does not match its sealed manifest', { skip: !built && 'no build' }, async () => {
  const render = await load();
  const data = JSON.parse(snapshot.toString());
  const sha256 = createHash('sha256').update(snapshot).digest('hex');
  const manifest = { sha256: { 'report/morning-report.json': sha256 }, run: { id: data.run.id }, reportSchema: data.schema };
  assert.match(await render(snapshot, manifest), new RegExp(`content="${sha256}"`));
  await assert.rejects(render(Buffer.concat([snapshot, Buffer.from(' ')]), manifest), /sealed manifest/);
  await assert.rejects(render(snapshot, { ...manifest, run: { id: 'other' } }), /identity mismatch/);
  data.run.id = `</title><script>alert(1)</script>`;
  const hostile = Buffer.from(JSON.stringify(data));
  assert.doesNotMatch(await render(hostile).catch(() => ''), /<script>alert/);
});
