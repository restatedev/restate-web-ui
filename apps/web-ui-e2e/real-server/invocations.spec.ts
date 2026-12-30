import type { Page } from '@playwright/test';
import type { Call, Seed } from './seed';
import { expect, expectInvocations, expectOrderByCreation, test } from './test';

type Filter = { operation: string; value?: unknown };

async function openInvocations(
  page: Page,
  filters: Record<string, Filter> = {},
  order: 'ASC' | 'DESC' = 'ASC',
) {
  const search = new URLSearchParams({
    sort_field: 'created_at',
    sort_order: order,
  });
  for (const [field, filter] of Object.entries(filters)) {
    search.set(`filter_${field}`, JSON.stringify(filter));
  }
  await page.goto(`/ui/invocations?${search}`);
  return page.getByRole('grid', { name: 'Invocations', exact: true });
}

const statuses: Record<Call, string> = {
  report: 'Running',
  paid: 'Succeeded',
  declined: 'Failed',
  refund: 'Suspended',
  cancelledRefund: 'Cancelled',
  killedRefund: 'Killed',
  nextMonth: 'Scheduled',
  delivery: 'Backing off',
  label: 'Paused',
  apple: 'Succeeded',
  hold: 'Running',
  pear: 'New',
  scopedPlum: 'Succeeded',
  scopedHold: 'Running',
  scopedPear: 'New',
  bob: 'Suspended',
  ann: 'Succeeded',
  scopedEve: 'Suspended',
  charge: 'Succeeded',
};
const all = Object.keys(statuses) as Call[];
const scopedCarts: Call[] = ['scopedPlum', 'scopedHold', 'scopedPear'];
const inScope: Call[] = [...scopedCarts, 'scopedEve'];
const inCarts: Call[] = ['apple', 'hold', 'pear', ...scopedCarts];

async function expectStatusCounts(page: Page, calls: Call[]) {
  const finished = ['Succeeded', 'Failed', 'Cancelled', 'Killed'];
  const shown = calls.map((call) => statuses[call]);
  const completed = shown.filter((status) => finished.includes(status)).length;
  const counts = {
    'Not completed': shown.length - completed,
    Completed: completed,
    ...Object.fromEntries(
      Object.values(statuses).map((status) => [
        status,
        shown.filter((other) => other === status).length,
      ]),
    ),
  };
  for (const [name, count] of Object.entries(counts)) {
    await expect(
      page.getByRole('checkbox', {
        name: new RegExp(`^(Ready, yielded or )?${name} ${count}$`, 'i'),
      }),
    ).toBeVisible();
  }
}

test('lists every invocation with its status and counts', async ({
  page,
  seed,
}) => {
  const grid = await openInvocations(page);
  await expectInvocations(grid, seed, all);
  for (const call of all) {
    await expect(
      grid.getByRole('row').filter({ hasText: seed.invocations[call] }),
    ).toContainText(statuses[call]);
  }
  await expectStatusCounts(page, all);
  for (const count of [
    'acme.Checkout 7',
    'acme.Cart 6',
    'Shipping 2',
    'Signup 3',
    'Reports 1',
  ]) {
    await expect(
      page.getByRole('checkbox', { name: count, exact: true }),
    ).toBeVisible();
  }
});

for (const [name, order] of [
  ['oldest', 'ASC'],
  ['newest', 'DESC'],
] as const) {
  test(`sorts the ${name} invocations first`, async ({ page, seed }) => {
    const grid = await openInvocations(page, {}, order);
    await expectInvocations(grid, seed, all);
    await expectOrderByCreation(grid, seed, order);
  });
}

const is = (...value: string[]) => ({ operation: 'IN', value });
const isNot = (...value: string[]) => ({ operation: 'NOT_IN', value });
const heldUp = is('new', 'backing-off', 'paused', 'ready', 'yielded');

const filterCases: {
  name: string;
  filters: (deployments: Seed['deployments']) => Record<string, Filter>;
  expected: Call[];
  inAnyStatus?: Call[];
}[] = [
  {
    name: 'running',
    filters: () => ({ status: is('running') }),
    expected: ['report', 'hold', 'scopedHold'],
    inAnyStatus: all,
  },
  {
    name: 'held up',
    filters: () => ({ status: heldUp }),
    expected: ['delivery', 'label', 'pear', 'scopedPear'],
    inAnyStatus: all,
  },
  {
    name: 'held up in a handler',
    filters: () => ({ status: heldUp, target_handler_name: is('deliver') }),
    expected: ['delivery'],
  },
  {
    name: 'live and finished statuses in handlers',
    filters: () => ({
      status: is('running', 'backing-off', 'suspended', 'failed', 'killed'),
      target_handler_name: is('build', 'deliver', 'refund', 'pay'),
    }),
    expected: ['report', 'declined', 'refund', 'killedRefund', 'delivery'],
    inAnyStatus: [
      'report',
      'delivery',
      'refund',
      'cancelledRefund',
      'killedRefund',
      'paid',
      'declined',
      'charge',
      'nextMonth',
    ],
  },
  {
    name: 'every finished status but succeeded',
    filters: () => ({ status: is('failed', 'cancelled', 'killed') }),
    expected: ['declined', 'cancelledRefund', 'killedRefund'],
    inAnyStatus: all,
  },
  {
    name: 'all but one service',
    filters: () => ({ target_service_name: isNot('acme.Checkout') }),
    expected: all.filter(
      (call) =>
        ![
          'paid',
          'declined',
          'refund',
          'cancelledRefund',
          'killedRefund',
          'nextMonth',
          'charge',
        ].includes(call),
    ),
  },
  {
    name: 'Virtual Objects',
    filters: () => ({ target_service_ty: is('virtual_object') }),
    expected: inCarts,
  },
  {
    name: 'a key',
    filters: () => ({
      target_service_key: { operation: 'EQUALS', value: 'cart.1' },
    }),
    expected: inCarts,
  },
  {
    name: 'any other key, or none',
    filters: () => ({
      target_service_key: { operation: 'NOT_EQUALS', value: 'cart.1' },
    }),
    expected: all.filter((call) => !inCarts.includes(call)),
  },
  {
    name: 'a scope',
    filters: () => ({ scope: { operation: 'EQUALS', value: 'eu' } }),
    expected: inScope,
  },
  {
    name: 'a caller',
    filters: () => ({ invoked_by_service_name: is('Signup') }),
    expected: ['charge'],
  },
  {
    name: 'any other caller, or none',
    filters: () => ({ invoked_by_service_name: isNot('Signup') }),
    expected: all.filter((call) => call !== 'charge'),
  },
  {
    name: 'an idempotency key',
    filters: () => ({
      idempotency_key: { operation: 'EQUALS', value: 'order-1' },
    }),
    expected: ['paid'],
  },
  {
    name: 'backoffs',
    filters: () => ({
      num_errors: { operation: 'GREATER_THAN', value: 0 },
    }),
    expected: ['delivery'],
  },
  {
    name: 'an old deployment with a running call',
    filters: ({ busy }) => ({ deployment: is(busy) }),
    expected: ['report'],
  },
];

for (const { name, filters, expected, inAnyStatus = expected } of filterCases) {
  test(`filters by ${name}`, async ({ page, seed }) => {
    const grid = await openInvocations(page, filters(seed.deployments));
    await expectInvocations(grid, seed, expected);
    await expect(
      page.getByText(new RegExp(`^${expected.length} matching invocation`)),
    ).toBeVisible();
    await expectStatusCounts(page, inAnyStatus);
  });
}

for (const { name, filters, count } of [
  {
    name: 'a live status in a handler',
    filters: {
      status: is('backing-off'),
      target_handler_name: is('deliver'),
    },
    count: 1,
  },
  {
    name: 'a key',
    filters: {
      target_service_key: { operation: 'EQUALS', value: 'cart.1' },
    },
    count: 4,
  },
]) {
  test(`the Kill dialog counts matches of ${name}`, async ({ page }) => {
    await openInvocations(page, filters);
    await page.getByRole('button', { name: /^Actions \d/ }).click();
    await page.getByRole('menuitem', { name: 'Kill…' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Kill invocations' }),
    ).toContainText(new RegExp(`want to kill ${count}\\+? invocation`));
  });
}
