import { expect, expectInvocations, test } from './test';

const NEWEST_FIRST = 'sort_field=created_at&sort_order=DESC';

test.describe('with the flag off', () => {
  test('a scoped address opens the page with a scope filter', async ({
    page,
    seed,
  }) => {
    await page.goto('/ui/scopes/eu/invocations');
    await expect(page).toHaveURL(/\/ui\/invocations\?.*filter_scope=/);
    await expectInvocations(
      page.getByRole('grid', { name: 'Invocations', exact: true }),
      seed,
      ['scopedHold'],
    );
    await expect(page.getByRole('button', { name: 'All scopes' })).toHaveCount(
      0,
    );
    await page.goto('/ui/scopes/eu/virtual-objects');
    await expect(page).toHaveURL(/\/ui\/virtual-objects\?filter_scope=/);
    await expect(
      page
        .getByRole('treegrid', { name: 'Virtual Objects', exact: true })
        .getByRole('row')
        .filter({ hasText: 'cart.1' }),
    ).toHaveCount(1);
  });
});

test.describe('with the flag on', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('FEATURE_SCOPE_SWITCHER', 'true'),
    );
  });

  test('Overview counts one scope', async ({ page }) => {
    await page.goto('/ui/scopes/eu/overview');
    const main = page.getByRole('main');
    await expect(
      main.getByRole('link', { name: '3 In-flight / scheduled' }),
    ).toBeVisible();
    await expect(main.getByRole('link', { name: 'Inbox 1' })).toBeVisible();
    for (const [service, count] of Object.entries({
      'acme.Cart': 2,
      Signup: 1,
      'acme.Checkout': 0,
      Reports: 0,
    })) {
      await expect(
        main.getByRole('gridcell', {
          name: `${count} not-completed invocations for ${service}`,
          exact: true,
        }),
      ).toBeVisible();
    }
  });

  test('the switcher moves the invocations list between scopes', async ({
    page,
    seed,
  }) => {
    await page.goto(`/ui/scopes/eu/invocations?${NEWEST_FIRST}`);
    const grid = page.getByRole('grid', { name: 'Invocations', exact: true });
    await expectInvocations(grid, seed, [
      'scopedPlum',
      'scopedHold',
      'scopedPear',
      'scopedEve',
    ]);
    for (const count of ['Not completed 3', 'Completed 1', 'acme.Cart 3']) {
      await expect(
        page.getByRole('checkbox', { name: count, exact: true }),
      ).toBeVisible();
    }

    await page.getByRole('button', { name: 'Scope eu' }).click();
    const scopes = page.getByRole('navigation', { name: 'Scopes' });
    await expect(
      scopes.getByRole('link', { name: 'eu', exact: true }),
    ).toHaveAttribute('aria-current', 'true');
    await scopes.getByRole('link', { name: 'All scopes' }).click();
    await expect(page).toHaveURL(/\/ui\/invocations\?/);
    await expect(
      page.getByRole('checkbox', { name: 'acme.Cart 6', exact: true }),
    ).toBeVisible();
  });

  test('a service page lists the invocations of the scope', async ({
    page,
    seed,
  }) => {
    await page.goto('/ui/scopes/eu/services/acme.Cart?tab=invocations');
    await expect(
      page.getByRole('tab', { name: 'Invocations 3' }),
    ).toBeVisible();
    await expectInvocations(
      page.getByRole('grid', { name: 'Invocations of acme.Cart', exact: true }),
      seed,
      ['scopedPlum', 'scopedHold', 'scopedPear'],
    );
  });

  for (const { name, path, table, role, own, other } of [
    {
      name: 'Workflows',
      path: 'workflows',
      table: 'Workflow runs',
      role: 'treegrid',
      own: 'scopedEve',
      other: 'bob',
    },
    {
      name: 'VQueues',
      path: 'flow-control/vqueues',
      table: 'VQueues',
      role: 'grid',
      own: 'scopedPear',
      other: 'pear',
    },
  ] as const) {
    test(`${name} lists only the scope`, async ({ page, seed }) => {
      const rows = page
        .getByRole(role, { name: table, exact: true })
        .getByRole('row');
      const ownRow = rows.filter({ hasText: seed.invocations[own] });
      const otherRow = rows.filter({ hasText: seed.invocations[other] });
      const ownScope = ownRow.locator('[data-scope="eu"]');
      await page.goto(`/ui/scopes/us/${path}`);
      await expect(page.getByText(/^No .* in this scope$/)).toBeVisible();
      await page.goto(`/ui/${path}`);
      await expect(ownScope).toBeVisible();
      await expect(otherRow).toBeVisible();
      await ownRow.getByRole('link', { name: 'Show only scope eu' }).click();
      await expect(page).toHaveURL(new RegExp(`/ui/scopes/eu/${path}`));
      await expect(ownRow).toBeVisible();
      await expect(ownScope).toHaveCount(0);
      await expect(otherRow).toHaveCount(0);
    });
  }

  test('Virtual Objects lists and opens the object of the scope', async ({
    page,
    seed,
  }) => {
    await page.goto('/ui/scopes/eu/virtual-objects');
    const carts = page
      .getByRole('treegrid', { name: 'Virtual Objects', exact: true })
      .getByRole('row')
      .filter({ hasText: 'cart.1' });
    await expect(carts).toHaveCount(1);
    await carts.getByRole('button', { name: 'Expand' }).click();
    await expect(
      page.getByRole('row').filter({ hasText: 'plum' }),
    ).toBeVisible();
    await page.getByPlaceholder('Filter, or open by key…').fill('cart.1');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(
      /\/ui\/scopes\/eu\/virtual-objects\/acme\.Cart\/cart\.1\?scope=eu/,
    );
    await expect(
      page.getByRole('main').getByRole('link', {
        name: `Open invocation ${seed.invocations.scopedHold}`,
      }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Show all scopes' }).click();
    await expect(page).toHaveURL(
      /\/ui\/virtual-objects\/acme\.Cart\/cart\.1\?scope=eu/,
    );
    await page.getByRole('link', { name: 'Show only scope eu' }).click();
    await expect(page).toHaveURL(
      /\/ui\/scopes\/eu\/virtual-objects\/acme\.Cart\/cart\.1\?scope=eu/,
    );
  });

  test('Limit counters shows only the scope, Rules says it shows all', async ({
    page,
  }) => {
    const counters = page
      .getByRole('grid', { name: 'Limit counters', exact: true })
      .getByRole('row')
      .filter({ hasText: 'eu' });
    await page.goto('/ui/scopes/eu/flow-control/counters');
    await expect(counters).toContainText('10%');
    await expect(page.getByRole('button', { name: 'Scope eu' })).toBeVisible();
    await page.getByRole('tab', { name: 'Rules' }).click();
    await expect(
      page.getByRole('button', { name: 'Scope eu, not applied on this page' }),
    ).toBeVisible();
    await expect(
      page
        .getByRole('grid', { name: 'Limit rules', exact: true })
        .getByRole('row', { name: /^Limit rule eu/ }),
    ).toContainText('10');
    await page.goto('/ui/scopes/us/flow-control/counters');
    await expect(
      page.getByText('No active limit counters', { exact: true }),
    ).toBeVisible();
    await expect(counters).toHaveCount(0);
    await page.getByRole('tab', { name: 'Rules' }).click();
    await page
      .getByRole('grid', { name: 'Limit rules', exact: true })
      .getByRole('row', { name: /^Limit rule eu/ })
      .getByRole('link')
      .first()
      .click();
    await expect(page).toHaveURL(/\/ui\/flow-control\/counters\?rule=rule/);
    await expect(counters).toContainText('10%');
  });

  test('an object outside the scope opens outside it', async ({
    page,
    seed,
  }) => {
    await page.goto(`/ui/scopes/eu/invocations/${seed.invocations.hold}`);
    await page
      .getByRole('main')
      .getByRole('link', { name: 'Open Virtual Object acme.Cart / cart.1' })
      .first()
      .click();
    await expect(page).toHaveURL(
      /\/ui\/virtual-objects\/acme\.Cart\/cart\.1(?!.*scope=)/,
    );
    await expect(
      page.getByRole('button', { name: 'All scopes' }),
    ).toBeVisible();
  });

  test('a queue outside the scope opens outside it', async ({ page, seed }) => {
    const openQueue = () =>
      page
        .getByRole('main')
        .getByRole('link', { name: /^Open VQueue vq_/ })
        .click();
    const inbox = page.getByRole('grid', {
      name: 'Inbox VQueue entries',
      exact: true,
    });

    await page.goto(`/ui/scopes/eu/invocations/${seed.invocations.scopedHold}`);
    await openQueue();
    await expect(inbox).toContainText(seed.invocations.scopedPear);
    await expect(page).toHaveURL(
      /\/ui\/scopes\/eu\/flow-control\/vqueues\/vq_/,
    );

    await page.goto(`/ui/scopes/eu/invocations/${seed.invocations.hold}`);
    await openQueue();
    await expect(page).toHaveURL(/\/ui\/flow-control\/vqueues\/vq_/);
    await expect(
      page.getByRole('button', { name: 'All scopes' }),
    ).toBeVisible();
  });

  test('Quick run follows the picked scope', async ({ page }) => {
    const isSend = (url: URL) => url.pathname.includes('/send/acme.Cart/');
    await page.route(isSend, (route) => route.abort());
    const send = async () => {
      await page
        .getByRole('button', { name: 'Quick run acme.Cart', exact: true })
        .click();
      const form = page.getByRole('form', { name: 'Run' });
      await form.getByRole('textbox', { name: /Object key/ }).fill('cart.1');
      const request = page.waitForRequest(
        (candidate) =>
          candidate.method() === 'POST' && isSend(new URL(candidate.url())),
      );
      await form.getByRole('button', { name: 'Send', exact: true }).click();
      return new URL((await request).url()).pathname;
    };

    await page.goto('/ui/scopes/eu/overview');
    expect(await send()).toBe('/restate/scope/eu/send/acme.Cart/cart.1/add');
    await expect(
      page.getByRole('button', { name: 'Back', exact: true }),
    ).toBeFocused();
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'Show all scopes' }).click();
    await expect(
      page.getByRole('button', { name: 'All scopes' }),
    ).toBeVisible();
    expect(await send()).toBe('/restate/send/acme.Cart/cart.1/add');
  });

  test('the command palette stays inside the scope', async ({ page }) => {
    await page.goto('/ui/scopes/eu/overview');
    const search = page.getByRole('searchbox', { name: 'Search commands' });
    const openPalette = () =>
      page.getByRole('button', { name: 'Search', exact: true }).click();

    await openPalette();
    await search.fill('kill');
    await page
      .getByRole('menuitem', { name: /^Kill all Not completed invocations/ })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Kill Invocations' });
    await expect(dialog).toContainText(/Scope\s*is\s*eu/);
    await expect(dialog).toContainText(/kill 3\+? invocations/);
    await page.keyboard.press('Escape');

    await openPalette();
    await search.fill('acme.Cart/cart.1');
    await page.getByRole('menuitem', { name: 'acme.Cart/cart.1' }).click();
    await expect(page).toHaveURL(
      /\/ui\/scopes\/eu\/virtual-objects\/acme\.Cart\/cart\.1\?scope=eu/,
    );

    await openPalette();
    await search.fill('query inspector');
    await page.getByRole('menuitem', { name: 'Query inspector' }).click();
    await expect(page).toHaveURL(/\/ui\/scopes\/eu\/query-stats/);
    await expect(
      page.getByRole('button', { name: 'Scope eu, not applied on this page' }),
    ).toBeVisible();
  });
});
