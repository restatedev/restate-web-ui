import {
  BreadcrumbsProvider,
  type PageDefinition,
} from '@restate/ui-breadcrumbs';
import { IconName } from '@restate/ui-icons';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import {
  DeleteDeployment,
  useDeploymentAffinityWarning,
} from './DeleteDeployment';

const server = vi.hoisted(() => ({
  adminApiVersion: 5,
  features: new Set<string>(),
}));

vi.mock('@restate/data-access-admin-api', () => ({
  useFeatures: () => server.features,
}));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({
    baseUrl: '/env',
    adminApiVersion: server.adminApiVersion,
  }),
}));

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useListDeployments: () => ({
    data: { deployments: new Map() },
    refetch: vi.fn(),
  }),
  useDeleteDeployment: (
    _id: string,
    options: { onSuccess: (data: unknown, variables: unknown) => void },
  ) => ({
    mutate: (variables: unknown) => options.onSuccess(undefined, variables),
  }),
}));

afterEach(() => {
  cleanup();
  server.adminApiVersion = 5;
  server.features.clear();
  sessionStorage.clear();
});

it('warns for both affinity policies on servers with affinity columns or version routing', () => {
  const { result, rerender } = renderHook(
    (count) => useDeploymentAffinityWarning(count),
    { initialProps: 1 },
  );
  expect(result.current).toBeNull();
  server.features.add('sys_invocation.affinity_columns');
  rerender(1);
  expect(result.current).toContain('require or prefer this deployment');
  server.features.clear();
  server.adminApiVersion = 6;
  rerender(2);
  expect(result.current).toContain(
    'require or prefer one of these deployments',
  );
});

const pages: PageDefinition[] = [
  {
    pattern: '/env/services',
    kind: 'list',
    resource: 'services',
    label: 'Services',
    icon: IconName.Box,
  },
  {
    pattern: '/env/deployments/:id',
    kind: 'detail',
    resource: 'deployments',
    label: 'Deployment',
    icon: IconName.Box,
  },
];

async function confirm(path: string) {
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <BreadcrumbsProvider pages={pages}>
            <DeleteDeployment />
          </BreadcrumbsProvider>
        ),
      },
    ],
    { initialEntries: ['/env/services?filter=payments'] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(async () => {
    await router.navigate(path);
  });
  const user = userEvent.setup();
  await user.type(await screen.findByRole('textbox'), 'delete');
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  return router.state.location;
}

it('returns from a deleted deployment to the filtered list it came from', async () => {
  const destination = await confirm(
    '/env/deployments/dp_1?deleteDeployment=dp_1',
  );
  expect(destination.pathname + destination.search).toBe(
    '/env/services?filter=payments',
  );
});

it('only closes the dialog when another deployment is on screen', async () => {
  const destination = await confirm(
    '/env/deployments/dp_2?tab=invocations&deleteDeployment=dp_1',
  );
  expect(destination.pathname + destination.search).toBe(
    '/env/deployments/dp_2?tab=invocations',
  );
});
