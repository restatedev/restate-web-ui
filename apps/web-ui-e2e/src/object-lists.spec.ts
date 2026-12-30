import { expect, test, type Page } from '@playwright/test';

async function mockObjectServer(
  page: Page,
  service: string,
  type: string,
  results: Record<string, unknown[]> = {},
) {
  await page.route('**/health', (route) => route.fulfill({ status: 200 }));
  await page.route('**/version', (route) =>
    route.fulfill({
      json: {
        version: '1.8.1',
        min_admin_api_version: 2,
        max_admin_api_version: 5,
        features: {},
      },
    }),
  );
  await page.route(/\/query(\?|$)/, (route) => {
    const name = new URL(route.request().url()).searchParams.get('name');
    const rows =
      name === 'service-catalog'
        ? [
            {
              name: service,
              ty: type,
              deployment_id: 'dp_13SAcBGvJqWPnKgcR1ZKT2A',
            },
          ]
        : (results[name ?? ''] ?? []);
    return route.fulfill({ json: { rows } });
  });
}

test('an old State link opens Virtual Objects, which keeps its columns without rows', async ({
  page,
}) => {
  await mockObjectServer(page, 'counter', 'virtual_object');
  const filter = new URLSearchParams({
    sysFilter_service_key: JSON.stringify({
      operation: 'EQUALS',
      value: 'absent',
    }),
  });
  await page.goto(`/ui/state/counter?${filter}`);
  const header = page.getByRole('columnheader', { name: 'Key' });
  await expect(
    page.getByText('No Virtual Objects match these filters', { exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(page).toHaveURL(/\/virtual-objects\?/);
  await expect(page).toHaveURL(/service=counter/);
  await expect(page).toHaveURL(/filter_key=/);
  await expect(header).toBeVisible();
  const top = await header.evaluate((el) => el.getBoundingClientRect().top);
  await page
    .getByRole('button', { name: 'Clear filters', exact: true })
    .last()
    .click();
  await expect(page).not.toHaveURL(/filter_key/);
  await expect(
    page.getByText('No Virtual Objects yet', { exact: true }),
  ).toBeVisible();
  await expect(header).toBeVisible();
  expect(await header.evaluate((el) => el.getBoundingClientRect().top)).toBe(
    top,
  );
});

test('arrow keys move between an object and its expanded state', async ({
  page,
}) => {
  await mockObjectServer(page, 'acme.Cart', 'virtual_object', {
    'virtual-objects/first-objects-with-state': [
      { lock_name: 'acme.Cart/cart.1' },
    ],
    'state/entries-page': [{ key: 'total', value_length: 1, value: '31' }],
  });
  await page.route('**/services/acme.Cart', (route) =>
    route.fulfill({
      json: { name: 'acme.Cart', ty: 'VirtualObject', handlers: [] },
    }),
  );
  await page.goto('/ui/virtual-objects?service=acme.Cart');
  const object = page.getByRole('row').filter({ hasText: 'cart.1' });
  const entry = page.getByRole('row').filter({ hasText: 'total' });
  await object.getByRole('button', { name: /^Expand/ }).click();
  await expect(entry).toBeVisible();
  await object.focus();
  await page.keyboard.press('ArrowDown');
  await expect(entry).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(object).toBeFocused();
});

test('a long key leaves room for the scope and the service', async ({
  page,
}) => {
  const service = 'acme.CustomerOnboarding';
  await mockObjectServer(page, service, 'virtual_object', {
    'virtual-objects/first-objects-with-state': [
      {
        lock_name: `${service}/7f3c2b1e-9a4d-4c57-8f21-6b0d5e9a1c34`,
        scope: 'tenant-northwind-eu',
      },
    ],
  });
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/ui/virtual-objects');
    const chips = page
      .getByRole('row')
      .filter({ hasText: service })
      .locator('[data-chip]');
    await expect(chips).toHaveCount(3);
    const widths = await chips.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().width),
    );
    expect(Math.min(...widths)).toBeGreaterThan(50);
  }
});

test('Workflows says when no run has the picked status', async ({ page }) => {
  await mockObjectServer(page, 'signup', 'workflow');
  await page.route('**/services/signup', (route) =>
    route.fulfill({
      json: {
        name: 'signup',
        ty: 'Workflow',
        handlers: [{ name: 'run', ty: 'Workflow' }],
      },
    }),
  );
  await page.goto('/ui/workflows');
  await expect(
    page.getByText('No Workflow runs yet', { exact: true }),
  ).toBeVisible({ timeout: 15000 });
  const statuses = page.getByRole('navigation', { name: 'Status' });
  await statuses.getByRole('button', { name: 'Expand Not completed' }).click();
  await statuses.getByRole('link', { name: 'Running' }).click();
  await expect(page).toHaveURL(/filter_status=running/);
  await expect(
    page.getByText('No runs match these filters', { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Clear filters', exact: true })
    .click();
  await expect(page).not.toHaveURL(/filter_status/);
  await expect(
    page.getByText('No Workflow runs yet', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
});

for (const { type, serviceType, tab, column } of [
  {
    type: 'virtual_object',
    serviceType: 'VirtualObject',
    tab: 'Virtual Objects',
    column: /^Key\b/,
  },
  {
    type: 'workflow',
    serviceType: 'Workflow',
    tab: 'Workflow runs',
    column: /^Workflow run\b/,
  },
]) {
  test(`the ${tab} tab of a service keeps the tabs, the table and Status in place`, async ({
    page,
  }) => {
    await mockObjectServer(page, 'acme.Cart', type);
    await page.route(
      ({ pathname }) => pathname === '/services/acme.Cart',
      (route) =>
        route.fulfill({
          json: { name: 'acme.Cart', ty: serviceType, handlers: [] },
        }),
    );
    const positions = () =>
      Promise.all(
        [
          page.getByRole('tab', { name: 'Invocations' }),
          page.getByRole('columnheader').first(),
          page.getByRole('complementary', { name: 'Filters' }),
        ].map((locator) =>
          locator.evaluate((element) => {
            const { left, top } = element.getBoundingClientRect();
            return [Math.round(left), Math.round(top)];
          }),
        ),
      );
    for (const width of [1342, 960, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/ui/services/acme.Cart');
      await expect(
        page.getByRole('columnheader', { name: /^Invocation\b/ }),
      ).toBeVisible({ timeout: 15000 });
      await expect(
        page.getByRole('complementary', { name: 'Filters' }),
      ).toBeVisible();
      await expect(page.getByRole('tab', { name: tab })).toBeVisible();
      const before = await positions();
      await page.getByRole('tab', { name: tab }).click();
      await expect(
        page.getByRole('columnheader', { name: column }),
      ).toBeVisible();
      await expect.poll(positions).toEqual(before);
    }
  });
}
