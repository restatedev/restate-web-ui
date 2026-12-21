import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { PromoteDeployment } from './PromoteDeployment';

const { fetchDeployments } = vi.hoisted(() => ({ fetchDeployments: vi.fn() }));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({ adminApiVersion: 6 }),
}));

vi.mock('@restate/data-access-admin-api', () => ({
  useAPIStatus: () => true,
  useAdminBaseUrl: () => '',
  getOverviewRefreshMeta: () => ({}),
  adminApi: (_type: string, path: string) => ({
    queryKey: [path],
    queryFn: () =>
      path === '/deployments' ? fetchDeployments() : { rows: latest },
  }),
}));

const latest = ['acme.Cart', 'acme.Stock'].map((name) => ({
  name,
  revision: 1,
  ty: 'service',
  deployment_id: 'dp_1',
}));

function deployments(names: string[]) {
  return {
    deployments: [
      { id: 'dp_1', services: latest },
      { id: 'dp_2', services: names.map((name) => ({ name, revision: 2 })) },
    ],
  };
}

afterEach(() => {
  cleanup();
  fetchDeployments.mockReset();
});

async function openPromotion() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }
  fetchDeployments.mockResolvedValueOnce(deployments(['acme.Cart']));
  const cached = renderHook(() => useListDeployments(), { wrapper });
  await waitFor(() => expect(cached.result.current.data?.roles).toBeDefined());
  const router = createMemoryRouter([
    { path: '/', element: <PromoteDeployment /> },
  ]);
  render(<RouterProvider router={router} />, { wrapper });
  expect(fetchDeployments).toHaveBeenCalledTimes(1);
  return router;
}

it('waits for deployment membership even when the latest revisions did not change', async () => {
  const router = await openPromotion();
  let resolve = () => undefined as void;
  fetchDeployments.mockReturnValueOnce(
    new Promise((done) => {
      resolve = () => done(deployments(['acme.Cart', 'acme.Stock']));
    }),
  );
  await act(() => router.navigate('/?promoteDeployment=dp_2'));
  const button = screen.getByRole('button', { name: 'Promote' });
  expect(button.hasAttribute('disabled')).toBe(true);
  expect(screen.queryByText('acme.Cart')).toBeNull();

  await act(async () => resolve());
  expect(await screen.findByText('acme.Stock')).toBeTruthy();
  expect(screen.getByText('acme.Cart')).toBeTruthy();
  expect(button.hasAttribute('disabled')).toBe(false);
});

it('blocks promotion when the refresh fails with a cached deployment', async () => {
  const router = await openPromotion();
  fetchDeployments.mockRejectedValueOnce(
    new Error('Deployment list unavailable'),
  );
  await act(() => router.navigate('/?promoteDeployment=dp_2'));
  expect(await screen.findByText(/Deployment list unavailable/)).toBeTruthy();
  expect(
    screen.getByRole('button', { name: 'Promote' }).hasAttribute('disabled'),
  ).toBe(true);
});
