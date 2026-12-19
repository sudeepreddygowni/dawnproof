import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { observeGL, progress, record } from './motion';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseReport } from '../lib/evidence.ts';
import headers from '../vercel.json' with { type: 'json' };

const pages = {
  landing: 'Autonomous engineering.',
  overview: 'Shift overview',
  shifts: 'Night shifts',
  incidents: 'Incidents',
  agents: 'Agents',
  verification: 'Verification',
  report: 'Morning Report',
  settings: 'Settings & integrations',
  docs: 'How dawnproof works',
};
const sizes = [
  [1440, 900],
  [1280, 800],
  [1024, 768],
  [768, 1024],
  [390, 844],
  [320, 568],
];
const origin = 'http://127.0.0.1:3000';
const folder =
  process.env.DAWNPROOF_RECORD === '1'
    ? resolve('../../runs/stage-06-5/screenshots')
    : resolve('test-results/screenshots');
const errors: string[] = [];
const policy = Object.fromEntries(headers.headers[0].headers.map((h) => [h.key, h.value]));
// Route only build outputs, never forward requests to a listening host.
async function offline(page: Page) {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  const files = new Set(await readdir('public', { recursive: true }));
  const assets = new Set(await readdir('.next/static', { recursive: true }));
  await page.context().route('**/*', async (route) => {
    const u = new URL(route.request().url());
    const path = decodeURIComponent(u.pathname.slice(1)) || 'index.html';
    const asset = path.slice('_next/static/'.length);
    const file =
      path === 'index.html'
        ? '.next/server/app/index.html'
        : files.has(path)
          ? resolve('public', path)
          : path.startsWith('_next/static/') && assets.has(asset)
            ? resolve('.next/static', asset)
            : null;
    if (u.origin !== origin || !file || route.request().method() !== 'GET') {
      errors.push('Unexpected request');
      return route.abort();
    }
    return route.fulfill({ path: file, headers: policy });
  });
  await page.goto(origin);
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.evaluate(() => document.fonts.ready);
}
async function checkA11y(page: Page, name: string) {
  const results = await new AxeBuilder({ page }).analyze();
  expect
    .soft(
      results.violations.map((v) => [v.id, v.nodes.map((n) => n.target).slice(0, 3)]),
      name,
    )
    .toEqual([]);
}
test('visual matrix, console, document overflow and accessibility', async ({ page }) => {
  await offline(page);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    for (const [key, title] of Object.entries(pages)) {
      await page.goto(`${origin}/#/${key === 'landing' ? '' : key}`);
      await expect(page.locator('h1')).toContainText(title);
      await page.evaluate(() => document.fonts.ready);
      const delta = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect.soft(delta, `${key} ${width} overflow`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${folder}/${key}-${width}.png` });
      if (width === 1440) await page.screenshot({ path: `${folder}/${key}-full.png`, fullPage: true });
      await checkA11y(page, `${key} ${width}`);
    }
    console.log(`${width} × ${height}: ${Object.keys(pages).length} pages captured`);
  }
  expect(errors).toEqual([]);
});
test('keyboard scrolls both wide tables from the first row action without an extra tab stop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await offline(page);
  for (const [route, name, preceding] of [
    ['incidents', 'Incident list', 'Sort incidents'],
    ['shifts', 'Shift history', 'Search shifts'],
  ]) {
    await page.goto(`${origin}/#/${route}`);
    const region = page.getByRole('region', { name });
    const action = region.getByRole('table').getByRole('button').first();
    await page.getByLabel(preceding).press('Tab');
    await expect(action).toBeFocused();
    const left = () => region.evaluate((el) => el.scrollLeft);
    const start = await left();
    await page.keyboard.press('ArrowRight');
    await expect.poll(left).toBeGreaterThan(start);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(left).toBeLessThanOrEqual(start);
    await expect(action).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test('keyboard, dialogs, selection, filtering, stale evidence, export and print', async ({ page }) => {
  await offline(page);
  await page.getByRole('link', { name: 'Open demo' }).last().click();
  await expect(page.getByText(/Stale ·/)).toBeVisible();
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await page.getByRole('button', { name: /Poll 05/ }).click();
  await expect(page.getByText('CI: passed · SonarQube: failed')).toBeVisible();
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await page.screenshot({ path: `${folder}/overview-light.png`, fullPage: true });
  await checkA11y(page, 'Light overview');
  await page.keyboard.press('Control+k');
  await page.getByLabel('Page name').fill('incidents');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const search = page.getByLabel('Search incidents');
  await search.fill('missing');
  await expect(page.getByText('No matching incidents.')).toBeVisible();
  await search.fill('S5850');
  await page.getByRole('button', { name: /S5850/ }).click();
  await expect(page.getByRole('dialog')).toContainText('src/github.ts:24');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /S5850/ })).toBeFocused();
  await page.getByRole('link', { name: 'Night shifts' }).click();
  await page.getByLabel('Search shifts').fill('monitor-test');
  await page.getByRole('button', { name: 'dec18-monitor-test' }).click();
  await expect(page.getByRole('heading', { name: 'dec18-monitor-test' })).toBeVisible();
  await page.getByLabel('Filter events').fill('omega.workflow');
  await page.locator('summary').filter({ hasText: 'omega.workflow' }).click();
  await expect(page.locator('details[open]')).toContainText('workflow_run_');
  await page.locator('.context select').selectOption('0');
  await page.getByRole('link', { name: 'Verification' }).click();
  await page.getByLabel('Verification receipt').selectOption('4');
  await expect(page.getByText('ERROR', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Morning Report' }).click();
  await expect(page.getByText(/HTTP 403/)).toBeVisible();
  for (const name of ['JSON', 'Markdown']) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name }).click();
    const file = await pending;
    const body = await readFile(await file.path(), 'utf8');
    if (name === 'JSON') expect(parseReport(body).activity.apiReservations).toBe(66);
    else expect(body).toContain('HTTP 403');
  }
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.sidebar')).toBeHidden();
  expect((await page.pdf({ format: 'A4' })).length).toBeGreaterThan(10000);
  await page.emulateMedia({ media: 'screen' });
  await page.locator('.context select').selectOption('2');
  await expect(page.locator('.paper')).toContainText('Simulated fixture');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Settings' }).click();
  const file = page.locator('input[type=file]');
  await file.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await expect(page.getByText(/Cannot open/)).toBeVisible();
  await file.setInputFiles('lib/snapshots/monitor.json');
  await expect(page.getByText('Forget local snapshot')).toBeVisible();
  await page.getByText('Forget local snapshot').click();
  await expect(page.locator('.context')).toContainText('Recorded observation');
  expect(errors).toEqual([]);
});

test('keyboard skips the decorative canvas and can pause the background', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await offline(page);
  const pause = page.getByRole('button', { name: 'Pause background' });
  await expect(pause).toBeVisible();
  await page.getByRole('main').press('Tab');
  await expect(pause).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Play background' })).toBeFocused();
  expect(errors).toEqual([]);
});

const capture = (page: Page, name: string) => page.screenshot({ path: `${folder}/${name}.png` });
test('terminal: real draws, hover, click, pause, context recovery, theme, offscreen and cleanup', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(observeGL);
  await offline(page);
  const canvas = page.locator('canvas');
  await expect(canvas).toHaveAttribute('data-ready', 'true');
  await expect(canvas).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('[aria-hidden="true"] canvas')).toHaveJSProperty('inert', true);
  const stats = () => page.evaluate(() => window.stats);
  const start = await stats();
  const t = performance.now();
  await page.waitForTimeout(2400);
  const fps = (((await stats()).draws - start.draws) * 500) / (performance.now() - t);
  console.log('WebGL display draws/sec, 1440x900', fps.toFixed(1));
  expect(fps).toBeGreaterThan(0);
  await capture(page, 'active');
  await record(page, 'terminal', 4, async (i) => {
    await page.mouse.move(44 + i * 34, 200 + 120 * Math.sin(i * 0.17));
    if (i === 5) await page.mouse.click(214, 275);
    if (i === 34) await capture(page, 'pointer');
  });
  expect((await stats()).hover).toBeGreaterThan(0.4);
  expect((await stats()).clicks).toBeGreaterThan(0);
  const stopped = async () => {
    await page.waitForTimeout(200);
    const before = await stats();
    await page.waitForTimeout(350);
    expect((await stats()).draws).toBe(before.draws);
  };
  await page.getByRole('button', { name: 'Pause background' }).click();
  await stopped();
  await page.getByRole('button', { name: 'Play background' }).click();
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await page.waitForTimeout(450);
  await capture(page, 'light');
  expect((await stats()).programs).toBe(2);
  await canvas.evaluate((c) => {
    window.loss = (c as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    window.loss.loseContext();
  });
  await expect(canvas).not.toHaveAttribute('data-ready', 'true');
  await page.evaluate(() => window.loss.restoreContext());
  await expect(canvas).toHaveAttribute('data-ready', 'true');
  await page.locator('.sequence').scrollIntoViewIfNeeded();
  await stopped();
  await page.getByRole('link', { name: 'Workspace', exact: true }).click();
  await expect(canvas).toHaveCount(0);
  await expect.poll(async () => (await stats()).released).toBe(4);
  expect((await stats()).textures).toBe(8);
  await stopped();
  expect(errors).toEqual([]);
});

test('failed GL initialization leaves CTA, static text and keyboard stages usable', async ({ page }) => {
  await page.addInitScript(() => {
    WebGL2RenderingContext.prototype.createFramebuffer = () => {
      throw new Error('unavailable');
    };
  });
  await offline(page);
  await expect(page.locator('.words span').last()).toHaveCSS('opacity', '1');
  await expect(page.locator('.timer')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('canvas')).toHaveCSS('opacity', '0');
  await expect(page.locator('.terminalToggle')).toBeHidden();
  await capture(page, 'fallback');
  await page.getByRole('tab').first().press('End');
  await expect(page.getByRole('tabpanel')).toContainText('decisions for review');
  await page.getByRole('link', { name: 'Open workspace' }).click();
  await expect(page.locator('h1')).toHaveText('Shift overview');
  expect(errors).toEqual([]);
});

test('no WebGL2 context: no pause affordance and no lost workspace navigation', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value(this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
        return kind === 'webgl2' ? null : Reflect.apply(original, this, [kind, ...args]);
      },
    });
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await offline(page);
  await expect(page.locator('.words span').last()).toHaveCSS('opacity', '0.16');
  await expect(page.locator('.terminalToggle')).toBeHidden();
  await page.getByRole('link', { name: 'Open workspace' }).click();
  await expect(page.locator('h1')).toHaveText('Shift overview');
  expect(errors).toEqual([]);
});

test.describe('static HTML', () => {
  test.use({ javaScriptEnabled: false });
  test('hero survives without JavaScript', async ({ page }) => {
    await offline(page);
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.getByRole('link', { name: 'View GitHub' })).toBeVisible();
    await capture(page, 'no-script');
  });
});

test('editorial word ramp is reversible, theme aware and reduced-motion safe', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await offline(page);
  const words = page.locator('.words span');
  const n = await words.count();
  const read = () => words.evaluateAll((list) => list.map((w) => Number(getComputedStyle(w).opacity)));
  const lit = [];
  for (const value of [0, 25, 50, 75, 100, 50]) {
    await progress(page, value / 100);
    await expect
      .poll(async () =>
        (await read()).every(
          (opacity, i) =>
            Math.abs(opacity - (0.16 + 0.84 * Math.max(0, Math.min(1, (value * 0.0115 * n - i) / 4)))) <
            0.02,
        ),
      )
      .toBeTruthy();
    const count = (await read()).filter((x) => x === 1).length;
    await capture(page, lit.length === 5 ? 'reverse' : `words-${value}`);
    lit.push(count);
  }
  console.log('Fully lit words', lit, 'of', n);
  expect(lit[5]).toBe(lit[2]);
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await page.waitForTimeout(400);
  await capture(page, 'words-light');
  await record(page, 'editorial', 6, (i) => progress(page, i <= 39 ? i / 39 : 1 - (i - 39) / 27));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(read).toEqual(Array(n).fill(1));
  expect(errors).toEqual([]);
});

test('walkthrough follows visible time, stops on selection and presents all five receipts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await offline(page);
  const tabs = page.getByRole('tab'),
    panel = page.getByRole('tabpanel'),
    timer = page.locator('.timer');
  await expect(timer).toHaveCSS('animation-play-state', 'paused');
  await page.mouse.move(5, 5);
  await page.locator('.workflow h2').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(timer).toHaveCSS('animation-play-state', 'running');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true', { timeout: 7500 });
  await tabs.nth(1).hover();
  await expect(timer).toHaveCSS('animation-play-state', 'paused');
  const labels = ['discover', 'diagnose', 'repair', 'verify', 'report-stage'];
  const evidence = [
    '50025877050',
    'Confidence: medium',
    'not Tirion',
    'Protected paths',
    'preflight-2026-12-18',
  ];
  // Playwright may recenter a tab when hovering it. Reframe the chapter
  // after the automatic transition, leaving room for the sticky site header.
  const frameChapter = () =>
    page.locator('.workflow h2').evaluate((title) => {
      window.scrollBy(0, title.getBoundingClientRect().top - 94);
    });
  await frameChapter();
  await record(page, 'walkthrough', 8, async (i) => {
    const stage = Math.floor(i / 16);
    if (i % 16 === 0) {
      if (stage === 1 || stage === 3) await page.keyboard.press('ArrowDown');
      else await tabs.nth(stage).click();
      await expect(tabs.nth(stage)).toHaveAttribute('aria-selected', 'true');
      await expect(panel).toContainText(evidence[stage]);
      await frameChapter();
    }
    if (i % 16 === 10) {
      await expect(tabs.last()).toBeInViewport({ ratio: 1 });
      await expect(panel).toBeInViewport({ ratio: 1 });
      await capture(page, labels[stage]);
    }
  });
  await page.mouse.move(2, 2);
  await page.getByRole('link', { name: 'Workspace', exact: true }).focus();
  await expect(timer).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    for (let i = 0; i < 5; i++) {
      await tabs.nth(i).click();
      await expect(panel).toContainText(evidence[i]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        `${width} stage ${i}`,
      ).toBe(0);
    }
    await page.locator('.sequence').screenshot({ path: `${folder}/flow-${width}.png` });
  }
  expect(errors).toEqual([]);
});

test('navigate to the evidence drawer, inspect quality metrics and open report', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await offline(page);
  await record(page, 'inspection', 7, async (i) => {
    if (i === 4) await page.getByRole('link', { name: 'Open workspace' }).click();
    if (i === 15) await page.getByRole('link', { name: 'Incidents' }).click();
    if (i === 23) await page.getByRole('button', { name: /S5850/ }).click();
    if (i === 32) await expect(page.getByRole('dialog')).toContainText('src/github.ts:24');
    if (i === 37) await page.keyboard.press('Escape');
    if (i === 41) await page.getByRole('link', { name: 'Verification' }).click();
    if (i === 45) {
      await page.getByLabel('Verification receipt').selectOption('4');
      await page.getByText('Security hotspots').scrollIntoViewIfNeeded();
    }
    if (i === 56) await page.getByRole('link', { name: 'Morning Report' }).click();
  });
  await expect(page.locator('.paper')).toContainText('HTTP 403');
  expect(errors).toEqual([]);
});
