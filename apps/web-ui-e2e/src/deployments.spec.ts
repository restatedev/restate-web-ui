import { expect, test, type Page } from '@playwright/test';

const uri = 'http://localhost:9080/';

async function mockDeployments(page: Page, count = 1, adminApiVersion = 5) {
  await page.route('**/health', (route) => route.fulfill({ status: 200 }));
  await page.route('**/version', (route) =>
    route.fulfill({
      json: {
        version: '1.8.1',
        min_admin_api_version: 2,
        max_admin_api_version: adminApiVersion,
        features: {},
      },
    }),
  );
  await page.route('**/deployments', (route) =>
    route.fulfill({
      json: {
        deployments: Array.from({ length: count }, (_, i) => ({
          type: 'http',
          id: 'dp_13SAcBGvJqWPnKgcR1ZKT2' + String.fromCharCode(65 + i),
          uri: 'http://localhost:' + (9080 + i) + '/',
          created_at: new Date().toISOString(),
          services: [{ name: 'Orders', revision: i + 1 }],
        })),
      },
    }),
  );
  await page.route('**/services', (route) =>
    route.fulfill({ json: { services: [] } }),
  );
  await page.route(/\/query(\?|$)/, (route) =>
    route.fulfill({ json: { rows: [] } }),
  );
}

async function openDeployments(page: Page, count = 1) {
  await mockDeployments(page, count);
  await page.goto('/ui/overview?view=deployments');
}

test('rejects a 101-character version ID without silently shortening it', async ({
  page,
}) => {
  await mockDeployments(page, 0, 6);
  const registered: string[] = [];
  await page.route('**/deployments', async (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    const body = route.request().postDataJSON();
    if (!body.dry_run) {
      registered.push(body.version_id);
    }
    await route.fulfill({
      json: {
        id: 'dp_1',
        type: 'http',
        uri,
        version_id: body.version_id,
        min_protocol_version: 5,
        max_protocol_version: 8,
        services: [
          { name: 'Orders', ty: 'Service', revision: 1, handlers: [] },
        ],
      },
    });
  });
  await page.goto('/ui/overview?register-deployment=true');
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('http://localhost:9080').fill(uri);
  await dialog.getByRole('button', { name: 'Next' }).click();
  const version = 'orders.'.padEnd(93, 'v') + 'a4d5e6f';
  const input = dialog.locator('input[name=version_id]');
  const confirm = dialog.getByRole('button', { name: 'Confirm' });
  await input.fill(version + 'x');
  await expect(input).toHaveValue(version + 'x');
  await confirm.click();
  await expect(dialog.getByText(/up to 100 characters/)).toBeVisible();
  expect(registered).toHaveLength(0);
  await input.fill(version);
  await confirm.click();
  await expect.poll(() => registered).toEqual([version]);
});

test('filtering out a deployment permanently clears its selection', async ({
  page,
}) => {
  await openDeployments(page);
  const checkbox = page
    .getByRole('row')
    .filter({ hasText: uri })
    .getByRole('checkbox');
  await checkbox.click({ force: true, timeout: 30000 });
  const selected = page.getByText('1 deployment selected');
  await expect(selected).toBeVisible();
  const search = page.getByPlaceholder('Search deployments…');
  await search.fill('unmatched');
  await expect(checkbox).toHaveCount(0);
  await expect(selected).toHaveCount(0);
  await search.clear();
  await expect(checkbox).toBeVisible();
  await expect(checkbox).not.toBeChecked();
  await expect(selected).toHaveCount(0);
});

test('deployments stay compact and separators align when a cell grows', async ({
  page,
}) => {
  await openDeployments(page);
  const row = page.getByRole('row').filter({ hasText: uri });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row).toHaveCSS('height', '43px');

  await row.getByRole('rowheader').evaluate((cell) => {
    cell.style.minHeight = '60px';
  });
  await expect(row).toHaveCSS('height', '60px');
  const bottoms = await row
    .locator('[role=rowheader], [role=gridcell]')
    .evaluateAll((cells) =>
      cells.map((cell) => cell.getBoundingClientRect().bottom),
    );
  expect(bottoms.length).toBeGreaterThan(1);
  expect(new Set(bottoms).size).toBe(1);
});

test('the deployment search and both halves of the action stay aligned at reduced zoom', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDeployments(page);
  const toolbar = page.locator('[data-cp-toolbar="search"]');
  const search = toolbar.locator(':scope > *').filter({
    has: page.getByPlaceholder('Search deployments…'),
  });
  const register = toolbar.getByRole('link', {
    name: 'Deployment',
    exact: true,
  });
  const actions = toolbar.getByRole('button', { name: 'Actions', exact: true });
  const refresh = toolbar.getByRole('button', { name: /Refresh.*overview/ });
  await expect(search).toHaveCSS('height', '34px', { timeout: 30000 });
  for (const zoom of ['1', '0.8']) {
    await page.evaluate((value) => {
      document.documentElement.style.zoom = value;
    }, zoom);
    const [field, ...buttons] = await Promise.all(
      [search, register, actions, refresh].map((control) =>
        control.evaluate((element) => {
          const { top, bottom } = element.getBoundingClientRect();
          return { top, bottom };
        }),
      ),
    );
    for (const bounds of buttons) expect(bounds).toEqual(field);
  }
  await expect(register).toHaveCSS('font-size', '13px');
});

test('mobile search keeps its full width as the menu scrolls out of view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 444, height: 360 });
  await openDeployments(page, 16);
  const toggle = page.getByRole('button', { name: 'Open navigation' });
  const search = page.getByPlaceholder('Search deployments…');
  await expect(page.getByRole('row').filter({ hasText: uri })).toBeVisible({
    timeout: 30_000,
  });
  await expect(toggle).toBeVisible();
  await expect(search).toBeVisible();
  const { menuLeft, bottom } = await toggle.evaluate((el) => {
    const { left, bottom } = el.getBoundingClientRect();
    return {
      menuLeft: left + parseFloat(getComputedStyle(el, '::before').left),
      bottom,
    };
  });
  const searchField = page
    .locator('[data-cp-toolbar="search"] > *')
    .filter({ has: search });
  const measure = () =>
    searchField.evaluate((el) => {
      const { left, top, width } = el.getBoundingClientRect();
      return { left, top, width };
    });
  const initial = await measure();
  expect(initial.top).toBeGreaterThan(bottom);
  expect(Math.abs(initial.left - menuLeft)).toBeLessThanOrEqual(1);

  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect.poll(async () => (await measure()).top).toBeLessThan(bottom);
  expect(await measure()).toMatchObject({
    left: initial.left,
    width: initial.width,
  });
  await expect(toggle).not.toBeInViewport();
  await search.click({ trial: true });

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(measure).toEqual(initial);
  await expect(toggle).toBeInViewport();
});

test('mobile navigation returns focus and preserves the desktop sidebar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openDeployments(page);
  const open = page.getByRole('button', { name: 'Open navigation' });
  const close = page.getByRole('button', { name: 'Close navigation' });
  await expect(open).toHaveCSS('width', '44px');
  await expect(open).toHaveCSS('height', '44px');
  await open.press('Enter');
  await expect(close).toBeFocused();
  await page
    .getByRole('link', { name: 'Invocations', exact: true })
    .first()
    .focus();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await open.click();
  await close.click();
  await expect(open).toBeVisible();

  await page.setViewportSize({ width: 1360, height: 740 });
  await expect(
    page.getByRole('button', { name: 'Collapse sidebar' }),
  ).toBeVisible();
});

for (const width of [1100, 390]) {
  test(`deployment tabs keep their position at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 620 });
    await mockDeployments(page);
    const id = 'dp_13SAcBGvJqWPnKgcR1ZKT2A';
    await page.route(`/deployments/${id}`, (route) =>
      route.fulfill({
        json: {
          id,
          type: 'http',
          uri,
          protocol_type: 'BidiStream',
          http_version: 'HTTP/2.0',
          min_protocol_version: 5,
          max_protocol_version: 8,
          services: [
            { name: 'Orders', ty: 'Service', handlers: [], revision: 1 },
          ],
        },
      }),
    );
    await page.goto(`/ui/deployments/${id}`);
    const orders = page.getByRole('row').filter({ hasText: 'Orders' });
    await expect(orders).toBeVisible({ timeout: 12_000 });
    await page.evaluate(() => document.fonts.ready);
    const mobile = width < 768;
    const currentTab = () =>
      mobile
        ? page.getByRole('button', { name: /^(Services|Invocations)\b/ })
        : page.getByRole('tab', { selected: true });
    const position = () =>
      currentTab().evaluate((tab) => tab.getBoundingClientRect().top);
    const select = async (label: string) => {
      const name = new RegExp('^' + label);
      if (mobile) {
        await currentTab().click();
        const item = page.getByRole('menuitem', { name });
        await item.evaluate(async (element) => {
          const menu = element.closest('[data-entering]');
          await Promise.all(menu?.getAnimations().map((a) => a.finished) ?? []);
        });
        await item.click();
      } else {
        await page.getByRole('tab', { name }).click();
      }
      await expect(currentTab()).toHaveAccessibleName(name);
    };
    const initial = await position();
    await select('Invocations');
    const refresh = page.getByRole('button', { name: 'Refresh invocations' });
    await expect(refresh).toBeVisible();
    const toolbar = page.locator('[data-cp-slot="toolbar"]');
    const actions = toolbar.getByRole('button', { name: /^Actions/ });
    const dimensions = await refresh.boundingBox();
    expect(dimensions).toMatchObject({ width: 34, height: 34 });
    await expect
      .poll(() => actions.boundingBox())
      .toMatchObject({ y: dimensions?.y, height: 34 });
    if (!mobile) {
      const link = toolbar.getByRole('link', { name: 'View in Invocations' });
      expect(await link.boundingBox()).toMatchObject({
        y: dimensions?.y,
        height: 34,
      });
    }
    await expect.poll(position).toBe(initial);
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect.poll(position).toBeLessThan(initial);
    const pinned = await position();
    if (mobile) {
      const menu = page.getByRole('button', { name: 'Open navigation' });
      await expect(menu).toBeInViewport();
      const bounds = await menu.boundingBox();
      const trail = await page.locator('[data-header-trail] nav').boundingBox();
      expect(bounds && trail && bounds.x + bounds.width <= trail.x).toBe(true);
      await menu.click({ trial: true });
    }
    await select('Services');
    await expect(orders).toBeVisible();
    await expect.poll(position).toBe(pinned);
  });
}
