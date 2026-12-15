import { test, expect, type Page } from '@playwright/test';

const INVOCATION_ID = 'inv_1retrystatus0000000000000000000000';

async function mockAdminApi(page: Page) {
  const now = Date.now();
  const invocation = {
    id: INVOCATION_ID,
    target: 'Checkout/run',
    target_service_name: 'Checkout',
    target_handler_name: 'run',
    target_service_ty: 'service',
    invoked_by: 'ingress',
    pinned_deployment_id: 'dp_11111111111111111111111',
    pinned_service_protocol_version: 7,
    created_at: new Date(now - 60_000).toISOString(),
    modified_at: new Date(now - 59_000).toISOString(),
    running_at: new Date(now - 59_000).toISOString(),
    vqueue_id: 'vq_1retrystatus',
    status: 'running',
    retry_count: 1,
    journal_size: 1,
  };
  const vqueue = {
    entry_id: INVOCATION_ID,
    vqueue_id: 'vq_1retrystatus',
    stage: 'running',
    status: 'backing-off',
    created_at: new Date(now - 60_000).toISOString(),
    first_runnable_at: new Date(now - 60_000).toISOString(),
    first_attempt_at: new Date(now - 59_000).toISOString(),
    latest_attempt_at: new Date(now - 5_000).toISOString(),
    transitioned_at: new Date(now - 5_000).toISOString(),
    deployment: 'dp_11111111111111111111111',
    retry_count_since_last_stored_command: 2,
    retry_attempts: 2,
    num_attempts: 3,
    num_errors: 2,
  };
  const transientError = {
    id: INVOCATION_ID,
    after_journal_entry_index: 0,
    appended_at: new Date(now - 6_000).toISOString(),
    event_type: 'TransientError',
    event_json: JSON.stringify({
      error_message: 'card declined by issuer',
      related_command_index: 0,
    }),
  };

  await page.route('*/**/health', (route) => route.fulfill({ status: 200 }));
  await page.route('*/**/version', (route) =>
    route.fulfill({
      json: {
        version: '1.8.1',
        min_admin_api_version: 2,
        max_admin_api_version: 5,
        ingress_endpoint: 'http://localhost:8080/',
        features: {},
      },
    }),
  );
  await page.route('*/**/deployments', (route) =>
    route.fulfill({ json: { deployments: [] } }),
  );
  await page.route(/\/query(\?|$)/, async (route) => {
    const { query } = route.request().postDataJSON() as { query: string };
    let rows: Record<string, unknown>[] = [];
    if (/from sys_invocation where id/i.test(query)) {
      rows = [invocation];
    } else if (/from sys_vqueue_entry_status/i.test(query)) {
      rows = [vqueue];
    } else if (/from sys_journal_events/i.test(query)) {
      rows = [transientError];
    }
    await route.fulfill({ json: { rows } });
  });
  return invocation;
}

test('numbers the attempt in progress after scheduler retries', async ({
  page,
}) => {
  await mockAdminApi(page);

  await page.goto(`/ui/invocations/${INVOCATION_ID}`);

  await expect(
    page.getByRole('button', { name: '3rd attempt' }).first(),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: '2nd attempt' })).toHaveCount(
    0,
  );
});

test('shows a single ID and return link when the invocation is missing', async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.route(/\/query(\?|$)/, (route) =>
    route.fulfill({ json: { rows: [] } }),
  );
  const search = new URLSearchParams({
    filter_status: JSON.stringify({ operation: 'IN', value: ['paused'] }),
    sort_field: 'created_at',
    sort_order: 'DESC',
  });
  await page.goto(`/ui/invocations?${search}`);
  await expect(
    page.getByRole('heading', { name: 'No invocations found' }),
  ).toBeVisible({ timeout: 30_000 });
  const listUrl = page.url();

  await page.goto(`/ui/invocations/${INVOCATION_ID}?expand=inv_child`);
  const content = page.getByRole('main');

  await expect(
    content.getByRole('heading', { name: /invocation not found/i }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    content.getByRole('navigation', { name: 'Breadcrumb' }),
  ).toHaveCount(0);
  await expect(content.getByText(INVOCATION_ID, { exact: true })).toBeVisible();
  await expect(
    content.getByRole('button', { name: 'Copy', exact: true }),
  ).toBeVisible();
  await content.getByRole('link', { name: 'Back to invocations' }).click();
  await expect(page).toHaveURL(listUrl);
});

test('returns to Workflows when a run invocation is no longer available', async ({
  page,
}) => {
  const invocation = await mockAdminApi(page);
  await page.route('**/services/Checkout', (route) =>
    route.fulfill({
      json: {
        name: 'Checkout',
        ty: 'Workflow',
        handlers: [{ name: 'run', ty: 'Workflow' }],
      },
    }),
  );
  await page.route(/\/query(\?|$)/, async (route) => {
    const { query } = route.request().postDataJSON() as { query: string };
    let rows: Record<string, unknown>[] = [];
    if (
      /from sys_invocation_status/i.test(query) &&
      query.includes("target_handler_name = 'run'")
    ) {
      rows = [{ id: INVOCATION_ID }];
    } else if (/from sys_invocation\b/i.test(query)) {
      rows = [
        {
          ...invocation,
          target: 'Checkout/order-1/run',
          target_service_ty: 'workflow',
          target_service_key: 'order-1',
        },
      ];
    }
    await route.fulfill({ json: { rows } });
  });
  await page.goto('/ui/workflows/Checkout/order-1');
  const run = page.getByRole('link', {
    name: 'Open invocation ' + INVOCATION_ID,
  });
  await expect(run).toBeVisible({ timeout: 30000 });
  await page.route(/\/query(\?|$)/, (route) =>
    route.fulfill({ json: { rows: [] } }),
  );
  await run.click();
  await expect(
    page.getByRole('link', { name: 'Back to Workflows' }),
  ).toHaveAttribute('href', '/ui/workflows', { timeout: 30000 });
});
