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

async function mockServer(page: Page) {
  const captured: CapturedRequest[] = [];
  await page.route('**/health', (route) => route.fulfill({ status: 200 }));
  await page.route('**/version', (route) =>
    route.fulfill({
      json: {
        version: '1.8.1',
        min_admin_api_version: 2,
        max_admin_api_version: 5,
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
        '*, authorization, content-type, idempotency-key',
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
