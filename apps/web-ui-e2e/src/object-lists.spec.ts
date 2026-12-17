import { expect, test, type Page } from '@playwright/test';

async function mockEmptyServer(page: Page, service: string, type: string) {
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
        : [];
    return route.fulfill({ json: { rows } });
  });
}

test('an old State link opens Virtual Objects, which keeps its columns without rows', async ({
  page,
}) => {
  await mockEmptyServer(page, 'counter', 'virtual_object');
  const filter = new URLSearchParams({
    sysFilter_service_key: JSON.stringify({
      operation: 'EQUALS',
      value: 'absent',
    }),
  });
  await page.goto(`/ui/state/counter?${filter}`);
  const header = page.getByRole('columnheader', { name: 'Key' });
  await expect(
    page.getByText('No Virtual Objects match this filter', { exact: true }),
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

test('Workflows says when no run has the picked status', async ({ page }) => {
  await mockEmptyServer(page, 'signup', 'workflow');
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
    page.getByText('No Workflow runs found', { exact: true }),
  ).toBeVisible({ timeout: 15000 });
  const statuses = page.getByRole('navigation', { name: 'Status' });
  await statuses.getByRole('button', { name: 'Expand Not completed' }).click();
  await statuses.getByRole('link', { name: 'Running' }).click();
  await expect(page).toHaveURL(/filter_status=running/);
  await expect(
    page.getByText('No runs with status “Running”', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
});
