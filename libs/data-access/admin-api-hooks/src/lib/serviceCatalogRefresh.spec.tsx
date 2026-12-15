import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import {
  useListDeployments,
  useListServices,
  useServiceCatalog,
  useServiceRoutes,
} from './hooks';

const { fetchApi, features } = vi.hoisted(() => ({
  fetchApi: vi.fn(),
  features: new Set<string>(),
}));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({}),
}));

vi.mock('@restate/data-access-admin-api', () => ({
  useAPIStatus: () => true,
  useAdminBaseUrl: () => 'http://localhost:9070',
  useFeatures: () => features,
  getOverviewRefreshMeta: () => ({}),
  adminApi: (
    _type: string,
    path: string,
    method: string,
    init?: { body?: unknown },
  ) => ({
    queryKey: [path, method, init?.body],
    meta: {},
    queryFn: () => fetchApi(path, init?.body),
  }),
}));

describe('service catalog refresh', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    fetchApi.mockReset();
    features.clear();
    fetchApi.mockImplementation(async (path: string) => {
      if (path === '/query') {
        return {
          rows: [
            {
              name: 'Greeter',
              ty: 'service',
              revision: 1,
              deployment_id: 'dp_1',
            },
          ],
        };
      }
      if (path === '/deployments') {
        return { deployments: [] };
      }
      return { services: [] };
    });
  });

  afterEach(() => {
    cleanup();
    client.clear();
  });

  function wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }

  it.each([
    { hook: 'useListDeployments', useList: () => useListDeployments() },
    { hook: 'useListServices', useList: () => useListServices() },
  ])(
    'refetches the catalog without re-rendering $hook',
    async ({ useList }) => {
      let renders = 0;
      const { result } = renderHook(
        () => {
          renders++;
          return useList();
        },
        { wrapper },
      );
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      await waitFor(() =>
        expect(
          client.getQueryCache().find({ queryKey: ['/query'], exact: false })
            ?.state.status,
        ).toBe('success'),
      );
      const catalogRequests = () =>
        fetchApi.mock.calls.filter(([path]) => path === '/query').length;
      const requestsBefore = catalogRequests();
      const rendersBefore = renders;

      await act(async () => {
        await client.refetchQueries({ queryKey: ['/query'] });
        await new Promise((resolve) => setTimeout(resolve, 50));
      });

      expect(catalogRequests()).toBe(requestsBefore + 1);
      expect(renders).toBe(rendersBefore);
    },
  );

  it('reads every route of a service, tagged-only services included', async () => {
    features.add('sys_service_deployment.table');
    fetchApi.mockImplementation(
      async (path: string, body?: { query: string }) => {
        if (path === '/query') {
          expect(body?.query).toContain('FROM sys_service_deployment s');
          return {
            rows: [
              {
                name: 'Greeter',
                ty: 'service',
                revision: 1,
                deployment_id: 'dp_1',
              },
              {
                name: 'Cart',
                ty: 'virtual_object',
                revision: 4,
                deployment_id: 'dp_1',
              },
              {
                name: 'Greeter',
                tag: 'v2',
                ty: 'service',
                revision: 2,
                deployment_id: 'dp_2',
              },
              {
                name: 'Cart',
                tag: 'v2',
                ty: 'virtual_object',
                revision: 4,
                deployment_id: 'dp_1',
              },
              {
                name: 'Counter',
                tag: 'canary',
                ty: 'virtual_object',
                revision: 3,
                deployment_id: 'dp_2',
              },
              { id: 'dp_3' },
            ],
          };
        }
        return { services: [] };
      },
    );

    const { result } = renderHook(
      () => ({ routes: useServiceRoutes(), catalog: useServiceCatalog() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.routes.isLoaded).toBe(true));

    const { byService, byDeployment, allTags } = result.current.routes;
    expect(allTags).toEqual(['canary', 'v2']);
    expect(byService.get('Greeter')?.defaultRoute?.deploymentId).toBe('dp_1');
    expect(byService.get('Greeter')?.taggedRoutes.get('v2')?.deploymentId).toBe(
      'dp_2',
    );
    expect(byService.get('Counter')?.defaultRoute).toBeUndefined();
    expect(byDeployment.get('dp_1')?.get('Cart')).toEqual({
      servesDefault: true,
      tags: ['v2'],
    });
    expect(byDeployment.get('dp_1')?.get('Greeter')).toEqual({
      servesDefault: true,
      tags: [],
    });
    expect(byDeployment.get('dp_2')?.get('Greeter')).toEqual({
      servesDefault: false,
      tags: ['v2'],
    });
    expect(byDeployment.has('dp_3')).toBe(false);
    expect(result.current.catalog.data.get('Counter')).toEqual({
      name: 'Counter',
      ty: 'VirtualObject',
      revision: 3,
      public: false,
      deployment_id: 'dp_2',
      hasDefaultRoute: false,
      tags: ['canary'],
    });
    expect(result.current.catalog.data.get('Greeter')).toMatchObject({
      deployment_id: 'dp_1',
      hasDefaultRoute: true,
      tags: ['v2'],
    });
  });

  it('keeps the default routes of older servers', async () => {
    const { result } = renderHook(() => useServiceRoutes(), { wrapper });
    await waitFor(() => expect(result.current.isLoaded).toBe(true));

    expect(
      fetchApi.mock.calls.find(([path]) => path === '/query')?.[1],
    ).toEqual(
      expect.objectContaining({
        query: expect.stringContaining('FROM sys_service s'),
      }),
    );
    expect(result.current.byService.get('Greeter')?.defaultRoute).toEqual({
      deploymentId: 'dp_1',
      revision: 1,
      public: false,
    });
    expect(result.current.allTags).toEqual([]);
  });
});
