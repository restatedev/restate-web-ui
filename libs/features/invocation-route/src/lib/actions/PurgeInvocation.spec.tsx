import {
  BreadcrumbsProvider,
  type PageDefinition,
} from '@restate/ui-breadcrumbs';
import { IconName } from '@restate/ui-icons';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PurgeInvocation } from './PurgeInvocation';

vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-restate-context')
  >()),
  useRestateContext: () => ({ baseUrl: '/tenants/acme' }),
}));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  usePurgeInvocation: (
    _id: string,
    options?: { onSuccess?: (...args: unknown[]) => void },
  ) => ({
    mutate: (variables: unknown) =>
      options?.onSuccess?.(undefined, variables, undefined),
    reset: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
});

const pages: PageDefinition[] = [
  {
    pattern: '/tenants/:tenant/workflows',
    kind: 'list',
    resource: 'workflows',
    label: 'Workflows',
    icon: IconName.Workflow,
  },
  {
    pattern: '/tenants/:tenant/invocations/:id',
    kind: 'detail',
    resource: 'invocations',
    label: 'Invocation',
    icon: IconName.Invocation,
    currentOnly: true,
  },
];

async function purge(initialEntry: string, origin?: string) {
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <BreadcrumbsProvider pages={pages}>
            <PurgeInvocation.Dialog />
          </BreadcrumbsProvider>
        ),
      },
    ],
    { initialEntries: [origin ?? initialEntry] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  if (origin) {
    await act(async () => {
      await router.navigate(initialEntry);
    });
  }
  await userEvent
    .setup()
    .click(await screen.findByRole('button', { name: 'Purge' }));
  return router.state.location;
}

describe('PurgeInvocation', () => {
  it('returns to the filtered source list without reopening a dialog', async () => {
    const location = await purge(
      '/tenants/acme/invocations/inv_1?purge-invocation=inv_1',
      '/tenants/acme/workflows?service=Payments&purge-invocation=inv_2',
    );

    expect(location.pathname).toBe('/tenants/acme/workflows');
    expect(location.search).toBe('?service=Payments');
  });

  it('goes to the invocations list after purging from the invocation page', async () => {
    const location = await purge(
      '/tenants/acme/invocations/inv_1?purge-invocation=inv_1',
    );

    expect(location.pathname).toBe('/tenants/acme/invocations');
    expect(location.search).toBe('?restore=1');
  });

  it('stays on the current page after purging from elsewhere', async () => {
    const location = await purge(
      '/tenants/acme/invocations?filter_status=completed&purge-invocation=inv_1',
    );

    expect(location.pathname).toBe('/tenants/acme/invocations');
    expect(location.search).toBe('?filter_status=completed');
  });
});
