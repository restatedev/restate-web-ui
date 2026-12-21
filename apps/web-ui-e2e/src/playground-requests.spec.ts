import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const INGRESS = 'http://127.0.0.1:58080';
const OPENAPI_FIXTURE = join(
  import.meta.dirname,
  '../../../libs/util/openapi/src/fixtures/1.8.1-ts-Orders.json',
);
const SERVICE_FIXTURE = join(
  import.meta.dirname,
  'fixtures/service-Orders.json',
);

interface CapturedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
}

async function mockServer(page: Page, adminApiVersion = 5) {
  const captured: CapturedRequest[] = [];
  await page.route('**/health', (route) => route.fulfill({ status: 200 }));
  await page.route('**/version', (route) =>
    route.fulfill({
      json: {
        version: '1.8.1',
        min_admin_api_version: 2,
        max_admin_api_version: adminApiVersion,
        ingress_endpoint: `${INGRESS}/`,
        features: {},
      },
    }),
  );
  await page.route('**/services/Orders', (route) =>
    route.fulfill({ json: JSON.parse(readFileSync(SERVICE_FIXTURE, 'utf8')) }),
  );
  await page.route('**/services/Orders/openapi', (route) =>
    route.fulfill({ json: JSON.parse(readFileSync(OPENAPI_FIXTURE, 'utf8')) }),
  );
  await page.route(`${INGRESS}/**`, async (route) => {
    const request = route.request();
    const origin = request.headers()['origin'] ?? '*';
    const cors = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers':
        '*, authorization, content-type, idempotency-key, x-restate-deployment-version',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    captured.push({
      method: request.method(),
      url: request.url(),
      headers: await request.allHeaders(),
      body: request.postData(),
    });
    await route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: '{}',
    });
  });
  return captured;
}

async function openVersionPicker(
  page: Page,
  {
    stagedVersion = 'app-v2',
    currentVersion = stagedVersion,
  }: {
    stagedVersion?: string;
    currentVersion?: string;
  } = {},
) {
  const captured = await mockServer(page, 6);
  const latest = {
    ...JSON.parse(readFileSync(SERVICE_FIXTURE, 'utf8')),
    deployment_id: 'dp_1',
    revision: 1,
  };
  const spec = JSON.parse(readFileSync(OPENAPI_FIXTURE, 'utf8'));
  for (const mode of ['send', 'call']) {
    spec.paths[`/restate/${mode}/Orders/echo`].post.parameters.push({
      in: 'header',
      name: 'x-restate-deployment-version',
      schema: { type: 'string' },
    });
  }
  await page.route('**/services/Orders/openapi', (route) =>
    route.fulfill({ json: spec }),
  );
  await page.route('**/services/Orders', (route) =>
    route.fulfill({ json: latest }),
  );
  const revisions = [1, 2];
  await page.route('**/deployments/dp_2', (route) =>
    route.fulfill({
      json: {
        id: 'dp_2',
        version_id: currentVersion,
        services: [{ ...latest, deployment_id: 'dp_2', revision: 2 }],
      },
    }),
  );
  await page.route(/\/query(\?|$)/, (route) =>
    route.fulfill({
      json: {
        rows: route.request().url().includes('service-catalog')
          ? [
              {
                id: 'dp_1',
                name: 'Orders',
                ty: 'service',
                revision: 1,
                deployment_id: 'dp_1',
              },
              ...revisions
                .slice(1)
                .map((revision) => ({ id: `dp_${revision}` })),
            ]
          : [],
      },
    }),
  );
  await page.route('**/deployments', (route) =>
    route.fulfill({
      json: {
        deployments: revisions.map((revision) => ({
          id: `dp_${revision}`,
          version_id: revision === 1 ? 'app-v1' : stagedVersion,
          type: 'http',
          uri: `http://localhost:908${revision}/`,
          created_at: new Date().toISOString(),
          services: [{ name: 'Orders', revision }],
        })),
      },
    }),
  );
  await page.goto(
    '/ui/overview?servicePlayground=Orders&playgroundHandler=echo',
  );
  const dialog = page.getByRole('dialog');
  const picker = dialog.getByRole('button', { name: /Deployment/ });
  await expect(picker).toContainText('app-v1', { timeout: 30_000 });
  const pick = async (version: string) => {
    await picker.click();
    await page.getByRole('option', { name: new RegExp(version) }).click();
  };
  return { latest, captured, dialog, pick, spec, revisions };
}

async function sendWithPlayground(page: Page, handler: string, mode: string) {
  const captured = await mockServer(page);
  await page.goto(
    `/ui/overview?servicePlayground=Orders&playgroundHandler=${handler}`,
    { waitUntil: 'domcontentloaded' },
  );
  const dialog = page.getByRole('dialog');
  const submit = dialog.locator('form button[type=submit]');
  await expect(submit).toBeVisible({ timeout: 30_000 });
  const label = (await submit.textContent())?.trim();
  if (label !== (mode === 'send' ? 'Send' : 'Call')) {
    await dialog.getByRole('button', { name: 'Actions' }).click();
    await page
      .getByRole('menuitem', { name: mode === 'send' ? /^Send/ : /^Call/ })
      .click();
  }
  await submit.click();
  await expect.poll(() => captured.length).toBe(1);
  return captured[0] as CapturedRequest;
}

function summarize(request: CapturedRequest) {
  let bodyKeys: string[] | string | null = null;
  if (request.body) {
    try {
      const parsed = JSON.parse(request.body);
      bodyKeys =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? Object.keys(parsed).sort()
          : typeof parsed;
    } catch {
      bodyKeys = 'text';
    }
  }
  return {
    method: request.method,
    url: request.url,
    contentType: request.headers['content-type'] ?? null,
    hasBody: Boolean(request.body),
    bodyKeys,
  };
}

const ORDER_KEYS = [
  'billingAddress',
  'counters',
  'customerEmail',
  'discount',
  'extra',
  'giftMessage',
  'items',
  'kind',
  'notes',
  'orderId',
  'placedAt',
  'priority',
  'shippingAddress',
  'status',
];

const CASES = [
  {
    handler: 'create',
    mode: 'call',
    expected: {
      method: 'POST',
      url: `${INGRESS}/restate/call/Orders/create`,
      contentType: 'application/json',
      hasBody: true,
      bodyKeys: ORDER_KEYS,
    },
  },
  {
    handler: 'create',
    mode: 'send',
    expected: {
      method: 'POST',
      url: `${INGRESS}/restate/send/Orders/create`,
      contentType: 'application/json',
      hasBody: true,
      bodyKeys: ORDER_KEYS,
    },
  },
  {
    handler: 'ping',
    mode: 'call',
    expected: {
      method: 'POST',
      url: `${INGRESS}/restate/call/Orders/ping`,
      contentType: null,
      hasBody: false,
      bodyKeys: null,
    },
  },
  {
    handler: 'classify',
    mode: 'call',
    expected: {
      method: 'POST',
      url: `${INGRESS}/restate/call/Orders/classify`,
      contentType: 'application/json',
      hasBody: true,
      bodyKeys: ['content', 'type'],
    },
  },
];

test.describe('playground requests', () => {
  test.describe.configure({ timeout: 120_000 });

  test('requires an explicit choice when the selected deployment disappears', async ({
    page,
  }) => {
    const version = 'orders-'.padEnd(93, 'a') + 'b15ce42';
    const { captured, dialog, pick, revisions } = await openVersionPicker(
      page,
      { stagedVersion: version },
    );
    await pick('b15ce42');
    await dialog.getByRole('button', { name: 'Dock to the side' }).click();
    const form = page.getByRole('form', { name: 'Invoke' });
    const picker = form.getByRole('button', { name: /Deployment/ });
    await expect(picker).toBeVisible();
    await expect(picker).toContainText(version);
    const suffix = picker.getByText('b15ce42', { exact: true });
    await expect(suffix).toBeInViewport();
    await suffix.hover();
    await expect(
      page.locator('code').and(page.getByText(version, { exact: true })),
    ).toBeVisible();
    await form.locator('button[type=submit]').click();
    await expect.poll(() => captured.length).toBe(1);
    expect(captured[0]?.headers['x-restate-deployment-version']).toBe(version);

    revisions.pop();
    await page.getByRole('button', { name: 'Refresh overview' }).press('Enter');
    await expect(
      page.getByText(/selected deployment is no longer available/),
    ).toBeVisible();
    await expect(form).toHaveCount(0);
    await page.keyboard.press('Control+Enter');
    await page.getByRole('button', { name: /Choose a deployment/ }).click();
    await page.getByRole('option', { name: /app-v1/ }).click();
    await expect(form).toBeVisible();
    expect(captured).toHaveLength(1);
    await form.locator('button[type=submit]').click();
    await expect.poll(() => captured.length).toBe(2);
    expect(
      captured[1]?.headers['x-restate-deployment-version'],
    ).toBeUndefined();
  });

  test('uses the selected service codec and clears its result when switching back to Latest', async ({
    page,
  }) => {
    const { latest, captured, dialog, pick, spec } =
      await openVersionPicker(page);
    await page.route('**/deployments/dp_2', (route) =>
      route.fulfill({
        json: {
          id: 'dp_2',
          version_id: 'app-v2',
          services: [
            {
              ...latest,
              deployment_id: 'dp_2',
              revision: 2,
              metadata: { 'dev.restate.serde.preview.echo/input': 'true' },
            },
          ],
        },
      }),
    );
    await page.route('**/serdes/encode/**?deployment=dp_2', (route) =>
      route.fulfill({
        contentType: 'application/octet-stream',
        body: 'encoded',
      }),
    );
    await pick('app-v2');
    await dialog.locator('form button[type=submit]').click();
    await expect.poll(() => captured.length).toBe(1);
    expect(captured[0]?.headers['x-restate-deployment-version']).toBe('app-v2');
    expect(captured[0]?.body).toBe('encoded');
    await expect(dialog.getByText('Succeeded', { exact: true })).toBeVisible();
    await dialog.getByRole('tab', { name: 'Code' }).click();
    const download = page.waitForEvent('download');
    await dialog
      .getByRole('button', { name: 'Download OpenAPI for Latest' })
      .click();
    expect(
      JSON.parse(readFileSync(await (await download).path(), 'utf8')),
    ).toEqual(spec);
    await dialog.getByRole('tab', { name: 'Invoke' }).click();
    await pick('app-v1');
    await expect(dialog.getByText('Succeeded', { exact: true })).toHaveCount(0);
  });

  test('uses the deployment ID if the version ID changed since the list loaded', async ({
    page,
  }) => {
    const { captured, dialog, pick } = await openVersionPicker(page, {
      currentVersion: 'renamed-v2',
    });
    await pick('app-v2');
    await dialog.locator('form button[type=submit]').click();
    await expect.poll(() => captured.length).toBe(1);
    expect(captured[0]?.headers['x-restate-deployment-version']).toBe('dp_2');
  });

  test('keeps the picker available after deployment details fail to load', async ({
    page,
  }) => {
    const { dialog, pick } = await openVersionPicker(page);
    await page.route('**/deployments/dp_2', (route) =>
      route.fulfill({
        status: 404,
        json: { message: 'Deployment unavailable' },
      }),
    );
    await pick('app-v2');
    await expect(dialog.getByText(/Deployment unavailable/)).toBeVisible();
    await pick('app-v1');
    await expect(dialog.locator('form button[type=submit]')).toBeEnabled();
  });

  test('prevents a request when only one revision requires a key', async ({
    page,
  }) => {
    const { latest, dialog, pick } = await openVersionPicker(page);
    await page.route('**/deployments/dp_2', (route) =>
      route.fulfill({
        json: {
          id: 'dp_2',
          services: [
            {
              ...latest,
              deployment_id: 'dp_2',
              revision: 2,
              ty: 'VirtualObject',
            },
          ],
        },
      }),
    );
    await pick('app-v2');
    await expect(
      dialog.getByText(/whether Orders requires a key/),
    ).toBeVisible();
    await expect(dialog.getByRole('form', { name: 'Invoke' })).toHaveCount(0);
    await pick('app-v1');
    await expect(dialog.locator('form button[type=submit]')).toBeEnabled();
  });

  for (const { handler, mode, expected } of CASES) {
    test(`${handler} (${mode}) sends the expected request`, async ({
      page,
    }) => {
      const request = summarize(await sendWithPlayground(page, handler, mode));

      expect(request).toEqual(expected);
    });
  }

  test('string bodies are sent as JSON', async ({ page }) => {
    const request = await sendWithPlayground(page, 'echo', 'call');

    expect(request.url).toBe(`${INGRESS}/restate/call/Orders/echo`);
    expect(request.body).toBe('"string"');
  });

  test('an empty optional text body is not sent', async ({ page }) => {
    const request = await sendWithPlayground(page, 'importCsv', 'call');

    expect(request.url).toBe(`${INGRESS}/restate/call/Orders/importCsv`);
    expect(request.headers['content-type']).toBeUndefined();
    expect(request.body).toBeNull();
  });
});
