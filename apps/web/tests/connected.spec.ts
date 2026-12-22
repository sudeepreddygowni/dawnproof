import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Snapshot } from '../lib/control';

const origin = 'http://127.0.0.1:3123';
const view = async (page: Page): Promise<Snapshot> =>
  (await page.request.get(`${origin}/api/control`)).json();
async function confirm(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).click();
  const endpoint = name === 'Sign out' ? '/api/logout' : '/api/control';
  const submitted = page.waitForResponse(
    (res) => res.url() === origin + endpoint && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  expect((await submitted).ok()).toBe(true);
  // The next review is intentionally ignored while a previous save is in flight.
  if (name !== 'Sign out')
    await expect(page.getByRole('button', { name: 'Refresh workspace' })).toBeEnabled();
}
async function check(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  expect
    .soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name)
    .toBeLessThanOrEqual(0);
  const result = await new AxeBuilder({ page }).analyze();
  expect
    .soft(
      result.violations.map((v) => [v.id, v.nodes.slice(0, 3).map((n) => n.target)]),
      name,
    )
    .toEqual([]);
  if (process.env.DAWNPROOF_STAGE8_CAPTURE === '1')
    await page.screenshot({
      path: `../../runs/stage-08/screenshots/${name}.png`,
      fullPage: true,
    });
}

test('private synthetic workspace → paired CLI → native Omega → persistent evidence and tenant rejection', async ({
  page: initialPage,
}) => {
  let page = initialPage;
  test.skip(
    process.env.DAWNPROOF_CONNECTED_QA !== '1',
    'Requires root build and isolated loopback test server',
  );
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.name));
  await page.goto(`${origin}/console`);
  await expect(page).toHaveURL(`${origin}/login`);
  for (const name of ['Sign in as Alice', 'Sign in as Bob'])
    await expect(page.getByRole('button', { name })).toHaveAttribute('type', 'submit');
  await page.getByRole('button', { name: 'Sign in as Alice' }).click();
  await expect(page.getByText('Synthetic workspace', { exact: true })).toBeVisible({
    timeout: 15000,
  });
  const { workspace } = await view(page);
  await page.getByRole('link', { name: 'Connections', exact: true }).click();
  for (const name of ['Connect repository', 'Generate pairing code'])
    await expect(page.getByRole('button', { name })).toHaveAttribute('type', 'submit');
  await page.getByRole('button', { name: 'Find workflows & recent runs' }).click();
  await expect(page.getByLabel('Available branches')).toHaveValue('main');
  await page.getByRole('button', { name: 'Synthetic CI · 123' }).click();
  await expect(page.getByLabel('Workflow ID')).toHaveValue('123');
  await confirm(page, 'Connect repository');
  await page.getByText('Edit & test connection').click();
  await confirm(page, 'Save & test connection');
  await confirm(page, 'Disconnect');
  await expect(page.getByText('No connected repositories.')).toBeVisible();
  await confirm(page, 'Connect repository');
  await expect(page.getByRole('button', { name: 'Disconnect' })).toHaveAttribute('type', 'button');
  await expect(page.getByText('acme/widgets · main', { exact: true })).toBeVisible();
  // Check the cold dev route rejects a missing pairing code before starting the
  // CLI's single-use exchange. Never retry pairing or extend its timeout.
  const invalid = await page.request.post(`${origin}/api/runner`, {
    data: { action: 'pair', synthetic: true },
  });
  expect(invalid.status()).toBe(400);
  await page.getByLabel('Runner name').fill('Lab');
  await confirm(page, 'Generate pairing code');
  const code = await page.locator('code.pairingCode').innerText();
  await page.getByRole('button', { name: 'Dismiss code' }).click();
  function launch(pairingCode: string, ...options: string[]) {
    const processHandle = spawn(
      process.execPath,
      ['dist/src/runner.js', origin, workspace, 'synthetic', ...options],
      {
        cwd: resolve('../..'),
        stdio: ['pipe', 'ignore', 'inherit'],
        env: {
          NODE_ENV: 'test',
          PATH: process.env.PATH,
          HOME: process.env.HOME,
        },
      },
    );
    processHandle.stdin.end(pairingCode);
    return processHandle;
  }
  let child = launch(code);
  try {
    await expect
      .poll(async () => (await view(page)).runners[0].status, {
        timeout: 20000,
      })
      .toBe('online');
    await page.getByRole('button', { name: 'Refresh workspace' }).click();
    await expect(page.getByText('online', { exact: true })).toBeVisible();
    for (const name of ['Rotate credential', 'Revoke runner'])
      await expect(page.getByRole('button', { name })).toHaveAttribute('type', 'button');
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save settings' })).toHaveAttribute(
      'type',
      'submit',
    );
    await page.getByLabel('Workspace name').fill('Runner lab');
    await confirm(page, 'Save settings');
    await expect.poll(async () => (await view(page)).name).toBe('Runner lab');
    await page.reload();
    await expect(page.getByLabel('Workspace name')).toHaveValue('Runner lab');
    await page.getByRole('link', { name: 'Night shifts' }).click();
    await page.getByLabel('Shift name').fill('Future patrol');
    await page.getByLabel('Start time').selectOption('schedule');
    await page
      .getByLabel('Scheduled start')
      .fill(new Date(Date.now() + 7200000).toISOString().slice(0, 16));
    await confirm(page, 'Schedule shift');
    await confirm(page, 'Cancel shift');
    await expect.poll(async () => (await view(page)).shifts[0]?.state).toBe('cancelled');
    await page.getByLabel('Start time').selectOption('start');
    await expect(page.getByRole('button', { name: 'Start shift' })).toHaveAttribute(
      'type',
      'submit',
    );
    await page.getByLabel('Shift name').fill('Test patrol');
    await confirm(page, 'Start shift');
    // The browser is not the scheduler. Leave no workspace tab open while the CLI polls.
    const context = page.context();
    await page.close();
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`${origin}/api/control`)).json()).shifts[0]?.state,
        { timeout: 25000 },
      )
      .toBe('completed');
    page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.name));
    await page.goto(`${origin}/console`);
    const snapshot = await view(page);
    const shift = snapshot.shifts[0];
    expect(shift.report!.omega.checkpoints).toBeGreaterThan(0);
    expect(shift.report!.activity.completed).toBe(1);
    expect(shift.report!.activity.attempts).toBe(0);
    const brief = shift.report!.handover!;
    expect(brief.health).toBe('failure observed');
    expect(brief.metrics.actualNetworkRequests).toBeNull();
    expect(brief.actions[0].dependency).toBe('workflow:123:run:901:attempt:1');
    expect(snapshot.incidents).toHaveLength(1);
    console.log(
      'Native synthetic metrics',
      shift.report!.activity,
      'checkpoints',
      shift.report!.omega.checkpoints,
    );
    await page.reload();
    await page.getByRole('link', { name: 'Incidents', exact: true }).click();
    await page.getByText('Incident evidence').click();
    await expect(page.getByText(/workflow:123:run:/)).toBeVisible();
    await confirm(page, 'Acknowledge');
    await expect.poll(async () => (await view(page)).incidents[0].acknowledged).not.toBeNull();
    expect((await view(page)).incidents[0].final).toBe(snapshot.incidents[0].final);
    await page.getByRole('link', { name: 'Morning Reports' }).click();
    await expect(page.getByRole('heading', { name: 'Test patrol' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Morning handover' })).toBeVisible();
    await expect(page.getByText('Not enabled for connected shifts', { exact: true })).toBeVisible();
    await page.getByText('Agent activity', { exact: true }).click();
    await expect(page.getByText(brief.agents[0].summary)).toBeVisible();
    await page.getByText('Evidence and limitations', { exact: true }).click();
    await expect(page.getByText(brief.id, { exact: true })).toBeVisible();
    for (const format of ['JSON', 'Markdown']) {
      const wait = page.waitForEvent('download');
      await page.getByRole('link', { name: format, exact: true }).click();
      const body = await readFile(await (await wait).path(), 'utf8');
      expect(body.includes(code)).toBe(false);
      expect(body).toContain('Synthetic');
      expect(body).toContain(shift.id);
      expect(body).toContain(brief.id);
      expect(body).toContain(brief.claims[0].text);
      expect(body).toContain(brief.actions[0].dependency);
      await expect(page).toHaveURL(`${origin}/console#/reports`);
      await expect(page.getByRole('heading', { name: 'Test patrol' })).toBeVisible();
    }
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const section of [
        'reports',
        'dashboard',
        'connections',
        'shifts',
        'incidents',
        'settings',
        'candidates',
      ]) {
        await page.goto(`${origin}/console#/${section}`);
        await expect(page.locator('main h1')).toHaveText(
          ({ reports: 'Morning Reports', shifts: 'Night shifts' } as Record<string, string>)[
            section
          ] ?? section[0].toUpperCase() + section.slice(1),
        );
        await check(page, `${section}-${width}`);
      }
    }
    // A separate synthetic protocol client loses its lease by explicit owner revocation after ACK.
    const action = async (data: object) => {
      const response = await page.request.post(`${origin}/api/control`, {
        headers: { origin },
        data,
      });
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    const temporary = await action({ action: 'pair', name: 'Disconnect test' });
    const send = async (data: object, bearer = '') => {
      const response = await page.request.post(`${origin}/api/runner`, {
        headers: { authorization: `Bearer ${bearer}` },
        data,
      });
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    const paired = await send({
      action: 'pair',
      code: temporary.code,
      synthetic: true,
    });
    const heartbeat = {
      action: 'heartbeat',
      version: '0.1.0',
      synthetic: true,
      active: null,
      capabilities: {
        monitoring: true,
        scheduling: true,
        github: false,
        sonar: false,
        omega: true,
        tirion: false,
        repair: false,
        containment: false,
      },
    };
    await send(heartbeat, paired.credential);
    const now = Date.now();
    const { id } = await action({
      action: 'start',
      name: 'Interruption',
      target: shift.target,
      key: crypto.randomUUID(),
      runner: paired.runner,
      repositoryId: 42,
      start: now,
      end: now + 60000,
      limits: shift.limits,
      policy: 'monitor',
    });
    const { command } = await send(heartbeat, paired.credential);
    await send({ action: 'ack', id, lease: command.lease }, paired.credential);
    await page.goto(`${origin}/console#/shifts`);
    await page.getByRole('button', { name: 'Refresh workspace' }).click();
    await confirm(page, 'Stop shift');
    await expect
      .poll(async () => (await view(page)).shifts.find((s) => s.id === id)?.state)
      .toBe('stopping');
    await action({ action: 'revoke', runner: paired.runner });
    await page.goto(`${origin}/console#/shifts`);
    await page.getByRole('button', { name: 'Refresh workspace' }).click();
    await expect(page.getByText(/Monitoring was interrupted/)).toBeVisible();
    expect((await view(page)).shifts.find((s) => s.id === id)?.report).toBeNull();
    await page.goto(`${origin}/console#/connections`);
    const exit = once(child, 'exit', { signal: AbortSignal.timeout(15000) });
    child.kill('SIGTERM');
    expect(await exit).toEqual([0, null]);
    await confirm(page, 'Rotate credential');
    await expect(page.locator('code.pairingCode')).toBeVisible();
    const rotated = await page.locator('code.pairingCode').innerText();
    await page.getByRole('button', { name: 'Dismiss code' }).click();
    child = launch(rotated, '--restart-idle', shift.runner);
    await expect
      .poll(async () => (await view(page)).runners.find((r) => r.id === shift.runner)?.status, {
        timeout: 20000,
      })
      .toBe('degraded');
    const restarted = await view(page);
    expect(restarted.runners.find((r) => r.id === shift.runner)?.capabilities).toMatchObject({
      monitoring: false,
      scheduling: false,
      repair: false,
    });
    expect(restarted.shifts.filter((s) => s.report).map((s) => s.id)).toEqual([shift.id]);
    await confirm(page, 'Revoke runner');
    await expect
      .poll(async () => (await view(page)).runners.every((r) => r.status === 'revoked'))
      .toBe(true);
    // A direct API read can beat the console's post-revocation refresh. Wait for
    // both badges and keep the outage active across any background polling.
    await expect(page.getByText('revoked', { exact: true })).toHaveCount(2);
    await page.goto(`${origin}/console#/candidates`);
    const candidates = page.getByRole('heading', {
      name: 'No repair candidates',
    });
    await expect(candidates).toBeVisible();
    const control = `${origin}/api/control`;
    await page.route(control, (r) =>
      r.fulfill({ status: 503, json: { error: 'Temporary outage' } }),
    );
    await page.getByRole('button', { name: 'Refresh workspace' }).click();
    await expect(page.locator('main [role=alert]')).toContainText('Temporary outage');
    await expect(candidates).toHaveCount(0);
    await page.unroute(control);
    const recovery = page.waitForResponse(control);
    await page.getByRole('button', { name: 'Retry' }).click();
    expect((await recovery).status()).toBe(200);
    await expect(page.getByText('No repair candidates')).toBeVisible();
    await confirm(page, 'Sign out');
    await page.getByRole('button', { name: 'Sign in as Alice' }).click();
    await expect(page.getByText('Synthetic workspace', { exact: true })).toBeVisible();
    const returning = await view(page);
    expect(returning.workspace).toBe(workspace);
    expect(returning.shifts.find((s) => s.id === shift.id)?.report).toEqual(shift.report);
    expect(returning.incidents[0].acknowledged).not.toBeNull();
    await confirm(page, 'Sign out');
    await page.getByRole('button', { name: 'Sign in as Bob' }).click();
    await expect(page.getByText('Synthetic workspace', { exact: true })).toBeVisible();
    const bob = await view(page);
    expect([bob.shifts, bob.repositories, bob.incidents, bob.runners]).toEqual([[], [], [], []]);
    for (const format of ['json', 'markdown'])
      expect(
        (await page.request.get(`${origin}/api/report/${shift.id}?format=${format}`)).status(),
      ).toBe(404);
    // Losing the session must clear the private view, not leave stale data visible on retry.
    await page.context().clearCookies();
    await page.getByRole('button', { name: 'Refresh workspace' }).click();
    await expect(page.locator('main [role=alert]')).toContainText('Sign in');
    await expect(page.getByRole('link', { name: /Sign in/ })).toHaveAttribute('href', '/login');
    await expect(page.getByText('Synthetic workspace', { exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM');
  }
});
