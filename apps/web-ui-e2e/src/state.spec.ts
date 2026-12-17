import { expect, test } from '@playwright/test';

test('State keeps its columns when there are no rows or filters match nothing', async ({
  page,
}) => {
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
              name: 'counter',
              ty: 'virtual_object',
              deployment_id: 'dp_13SAcBGvJqWPnKgcR1ZKT2A',
            },
          ]
        : [];
    return route.fulfill({ json: { rows } });
  });
  const filter = new URLSearchParams({
    sysFilter_service_key: JSON.stringify({
      operation: 'EQUALS',
      value: 'absent',
    }),
  });
  await page.goto(`/ui/state/counter?${filter}`);
  const empty = page.getByText('No state found', { exact: true });
  const header = page.getByRole('columnheader', {
    name: /Virtual Object instance/,
  });
  await expect(empty).toBeVisible({ timeout: 15000 });
  await expect(header).toBeVisible();
  const top = await header.evaluate((el) => el.getBoundingClientRect().top);
  await page
    .getByRole('button', { name: 'Clear filters', exact: true })
    .last()
    .click();
  await expect(page).toHaveURL(/\/state\/counter$/);
  await expect(
    page.getByText('State stored by this Virtual Object will appear here.'),
  ).toBeVisible();
  await expect(header).toBeVisible();
  expect(await header.evaluate((el) => el.getBoundingClientRect().top)).toBe(
    top,
  );
  await expect(page.getByText(/No instances found/)).toHaveCount(0);
});
