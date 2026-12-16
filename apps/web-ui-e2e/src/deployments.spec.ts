import { expect, test } from '@playwright/test';

test('deployment row separators line up across cells of different heights', async ({
  page,
}) => {
  const uri = 'http://localhost:9080/';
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
  await page.route('**/deployments', (route) =>
    route.fulfill({
      json: {
        deployments: [
          {
            type: 'http',
            id: 'dp_13SAcBGvJqWPnKgcR1ZKT2F',
            uri,
            created_at: new Date().toISOString(),
            services: [{ name: 'Orders', revision: 1 }],
          },
        ],
      },
    }),
  );
  await page.route('**/services', (route) =>
    route.fulfill({ json: { services: [] } }),
  );
  await page.route(/\/query(\?|$)/, (route) =>
    route.fulfill({ json: { rows: [] } }),
  );

  await page.goto('/ui/overview?view=deployments');
  const row = page.getByRole('row').filter({ hasText: uri });
  await expect(row).toBeVisible({ timeout: 30_000 });
  const bottoms = await row
    .locator('[role=rowheader], [role=gridcell]')
    .evaluateAll((cells) =>
      cells.map((cell) => cell.getBoundingClientRect().bottom),
    );
  expect(bottoms.length).toBeGreaterThan(1);
  expect(new Set(bottoms).size).toBe(1);
});
