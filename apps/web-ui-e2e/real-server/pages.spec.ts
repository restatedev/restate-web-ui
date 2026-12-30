import { services } from './servers';
import { expect, expectInvocations, test } from './test';

test('Overview counts live and finished invocations', async ({ page }) => {
  await page.goto('/ui/overview');
  const main = page.getByRole('main');
  await expect(
    main.getByRole('link', { name: '10 In-flight / scheduled' }),
  ).toBeVisible();
  await expect(main.getByRole('link', { name: 'Inbox 4' })).toBeVisible();
  await expect(main.getByText('of 8 completed')).toBeVisible();
  for (const status of ['Running 3', 'Suspended 2', 'Paused 1']) {
    await expect(
      main.getByRole('gridcell', { name: status, exact: true }),
    ).toBeVisible();
  }
  for (const [service, count] of Object.entries({
    Reports: 1,
    'acme.Checkout': 2,
    'acme.Cart': 4,
    Shipping: 2,
    Signup: 1,
  })) {
    await expect(
      main.getByRole('gridcell', {
        name: `${count} not-completed invocations for ${service}`,
        exact: true,
      }),
    ).toBeVisible();
  }
});

test('Deployments tells a busy old deployment from a drained one', async ({
  page,
}) => {
  await page.goto('/ui/overview?view=deployments');
  const deployments = page.getByRole('grid', {
    name: 'Deployments',
    exact: true,
  });
  for (const [url, status] of [
    [services.latest, 'Active'],
    [services.busy, 'Active'],
    [services.drained, 'Drained'],
  ] as const) {
    await expect(
      deployments
        .getByRole('row')
        .filter({ hasText: url })
        .getByRole('gridcell', { name: status, exact: true }),
    ).toBeVisible();
  }
});

test('a deployment lists its running invocation', async ({ page, seed }) => {
  await page.goto(`/ui/deployments/${seed.deployments.busy}?tab=invocations`);
  await expect(page.getByRole('tab', { name: 'Invocations 1' })).toBeVisible();
  await expectInvocations(
    page.getByRole('grid', {
      name: `Invocations on deployment ${seed.deployments.busy}`,
      exact: true,
    }),
    seed,
    ['report'],
  );
});

test('a service lists its invocations', async ({ page, seed }) => {
  await page.goto('/ui/services/acme.Checkout');
  await expectInvocations(
    page.getByRole('grid', {
      name: 'Invocations of acme.Checkout',
      exact: true,
    }),
    seed,
    [
      'charge',
      'nextMonth',
      'killedRefund',
      'cancelledRefund',
      'refund',
      'declined',
      'paid',
    ],
  );
});

test('a paused invocation shows its error', async ({ page, seed }) => {
  await page.goto(`/ui/invocations/${seed.invocations.label}`);
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'Resume…' })).toBeVisible();
  await expect(
    main.getByRole('button', { name: 'Printer is out of paper' }),
  ).toBeVisible();
});

test('a retrying invocation shows its error', async ({ page, seed }) => {
  await page.goto(`/ui/invocations/${seed.invocations.delivery}`);
  const main = page.getByRole('main');
  await expect(main).toContainText(/Next attempt\s*Backing off/);
  await expect(main.getByText('Courier is offline').first()).toBeVisible();
});

test('a finished invocation shows its journal', async ({ page, seed }) => {
  await page.goto(`/ui/invocations/${seed.invocations.ann}`);
  const main = page.getByRole('main');
  await expect(
    main.getByRole('link', { name: 'Restart as new…' }),
  ).toBeVisible();
  await expect(main.getByRole('button', { name: '"plan"' })).toBeVisible();
  await expect(
    main.getByRole('link', { name: 'Open service acme.Checkout' }),
  ).toBeVisible();
  await main.getByRole('button', { name: 'Result' }).last().click();
  await expect(page.getByRole('dialog', { name: 'Result' })).toContainText(
    'receipt-20',
  );
});

test('Virtual Objects keeps the same key in two scopes apart', async ({
  page,
}) => {
  await page.goto('/ui/virtual-objects');
  const rows = page
    .getByRole('treegrid', { name: 'Virtual Objects', exact: true })
    .getByRole('row');
  const carts = rows.filter({ hasText: 'cart.1' });
  await expect(carts).toHaveCount(2);
  for (const [cart, item, otherItem] of [
    [carts.filter({ hasNotText: 'eu' }), 'apple', 'plum'],
    [carts.filter({ hasText: 'eu' }), 'plum', 'apple'],
  ] as const) {
    await expect(cart).toContainText(/Running\s*hold\(\)/);
    await cart.getByRole('button', { name: 'Expand' }).click();
    await expect(rows.filter({ hasText: item })).toBeVisible();
    await expect(rows.filter({ hasText: otherItem })).toHaveCount(0);
    await cart.getByRole('button', { name: 'Collapse' }).click();
  }
});

for (const { name, search, calls, item } of [
  {
    name: 'without a scope',
    search: '',
    calls: { holder: 'hold', waiting: 'pear', done: 'apple' },
    item: 'apple',
  },
  {
    name: 'in a scope',
    search: '?scope=eu',
    calls: {
      holder: 'scopedHold',
      waiting: 'scopedPear',
      done: 'scopedPlum',
    },
    item: 'plum',
  },
] as const) {
  test(`a Virtual Object ${name} shows its lock, inbox and editable state`, async ({
    page,
    seed,
  }) => {
    await page.goto(`/ui/virtual-objects/acme.Cart/cart.1${search}`);
    const main = page.getByRole('main');
    await expect(
      main.getByRole('link', {
        name: `Open invocation ${seed.invocations[calls.holder]}`,
      }),
    ).toBeVisible();
    await expectInvocations(
      main.getByRole('grid', {
        name: 'Recent Virtual Object invocations',
        exact: true,
      }),
      seed,
      [calls.waiting, calls.holder, calls.done],
    );
    await main.getByRole('tab', { name: 'Inbox' }).click();
    await expectInvocations(
      main.getByRole('grid', {
        name: 'Virtual Object inbox entries',
        exact: true,
      }),
      seed,
      [calls.waiting],
    );
    await main.getByRole('tab', { name: 'State' }).click();
    const state = main.getByRole('grid').getByRole('row');
    await expect(state.filter({ hasText: item })).toBeVisible();
    await expect(state).toHaveCount(3);
    await main.getByRole('button', { name: 'Edit', exact: true }).click();
    const keys = page
      .getByRole('dialog', { name: 'Replace state' })
      .getByRole('textbox', { name: 'key' });
    await expect(keys).toHaveCount(2);
    await expect(keys.first()).toHaveValue(item);
  });
}

test('Workflows lists runs and opens one', async ({ page, seed }) => {
  await page.goto('/ui/workflows');
  const rows = page
    .getByRole('treegrid', { name: 'Workflow runs', exact: true })
    .getByRole('row');
  await expect(rows.filter({ hasText: 'ann' })).toContainText('Succeeded');
  await expect(rows.filter({ hasText: 'bob' })).toContainText('Suspended');
  await rows.getByRole('link', { name: 'Workflow run Signup / bob' }).click();
  const main = page.getByRole('main');
  await expect(
    main.getByRole('link', {
      name: `Open invocation ${seed.invocations.bob}`,
    }),
  ).toBeVisible();
  await expect(main).toContainText(/Pending promises\s*1/);
});

test('VQueues opens the queue of a locked object', async ({ page, seed }) => {
  await page.goto('/ui/flow-control/vqueues');
  await page
    .getByRole('grid', { name: 'VQueues', exact: true })
    .getByRole('row')
    .filter({ hasText: seed.invocations.pear })
    .getByRole('link', { name: 'Open VQueue' })
    .click();
  await expect(page.getByRole('tab', { name: 'Running 1' })).toBeVisible();
  await expectInvocations(
    page.getByRole('grid', { name: 'Inbox VQueue entries', exact: true }),
    seed,
    ['pear'],
  );
});

test('flow control shows the limit of a scope and its use', async ({
  page,
}) => {
  await page.goto('/ui/flow-control/rules');
  await expect(
    page
      .getByRole('grid', { name: 'Limit rules', exact: true })
      .getByRole('row', { name: /^Limit rule eu/ }),
  ).toContainText('10');
  await page.getByRole('tab', { name: 'Limit counters' }).click();
  await expect(
    page
      .getByRole('grid', { name: 'Limit counters', exact: true })
      .getByRole('row')
      .filter({ hasText: 'eu' }),
  ).toContainText('10%');
});

test('every page names its browser tab', async ({ context, seed }) => {
  const tab = await context.newPage();
  const { label, scopedHold, bob } = seed.invocations;
  const { latest } = seed.deployments;
  const titles = {
    overview: 'Overview · Restate',
    invocations: 'Invocations · Restate',
    [`invocations/${label}`]: `Shipping/label · Invocation ${label} · Restate`,
    [`invocations/${scopedHold}`]: `acme.Cart/cart.1/hold · Scope eu · Invocation ${scopedHold} · Restate`,
    workflows: 'Workflows · Restate',
    'workflows/Signup/bob': 'Signup/bob · Workflow run · Restate',
    'virtual-objects': 'Virtual Objects · Restate',
    'virtual-objects/acme.Cart/cart.1?scope=eu':
      'acme.Cart/cart.1 · Scope eu · Virtual Object · Restate',
    'services/acme.Checkout': 'acme.Checkout · Service · Restate',
    [`deployments/${latest}`]: `${new URL(services.latest).host} · Deployment ${latest} · Restate`,
    'flow-control/rules': 'Rules · Restate',
    'flow-control/counters': 'Limit counters · Restate',
    'flow-control/vqueues': 'VQueues · Restate',
    introspection: 'Introspection · Restate',
    'query-stats': 'Query inspector · Restate',
    features: 'Features · Restate',
    'tenants/eu/invocations': 'Invocations · Scope eu · Restate',
    [`tenants/eu/invocations/${scopedHold}`]: `acme.Cart/cart.1/hold · Scope eu · Invocation ${scopedHold} · Restate`,
  };
  for (const [path, title] of Object.entries(titles)) {
    await tab.goto(`/ui/${path}`);
    await expect(tab).toHaveTitle(title);
  }
  await tab.goto('/ui/flow-control/vqueues');
  await tab.getByRole('link', { name: 'Open VQueue' }).first().click();
  await expect(tab).toHaveTitle(/ · VQueue vq_\w+ · Restate$/);
  await tab.goto(`/ui/invocations/${bob}`);
  await expect(tab).toHaveTitle(`Signup/bob/run · Invocation ${bob} · Restate`);
  await tab
    .getByRole('navigation')
    .getByRole('link', { name: 'Workflows' })
    .first()
    .click();
  await expect(tab).toHaveTitle('Workflows · Restate');
});

test('Introspection runs every example', async ({ page, seed }) => {
  const examples = page
    .getByRole('region', { name: 'Examples' })
    .getByRole('button');
  const rowCounts = {
    'Total invocations': '1 row',
    'Backlog by service / key': '1 row',
    'Oldest waiting to start': '2 rows',
    'Deployment hotspots': '2 rows',
    'Transient errors (last hour)': '1 row',
    'Search by error message': '0 rows',
    'Search by terminal error': '0 rows',
    'Big journal payloads': '0 rows',
  };
  for (const [title, rowCount] of Object.entries(rowCounts)) {
    await page.goto('/ui/introspection');
    await expect(
      page.getByRole('textbox', { name: 'SQL editor' }),
    ).toBeVisible();
    await expect(examples).toHaveCount(Object.keys(rowCounts).length);
    await examples.filter({ hasText: title }).click();
    await page.getByRole('button', { name: /^Run\b/ }).click();
    await expect(page.getByRole('main'), title).toContainText(
      new RegExp(`(?<!\\d)${rowCount}·`),
    );
    if (title === 'Total invocations') {
      await expect(
        page
          .getByRole('grid', { name: 'Query results', exact: true })
          .getByRole('rowheader'),
      ).toHaveText([String(Object.keys(seed.invocations).length)]);
    }
  }
});
