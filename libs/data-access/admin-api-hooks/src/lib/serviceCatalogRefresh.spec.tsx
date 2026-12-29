import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  type Query,
} from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import {
  useBulkDeleteDeployments,
  useDeleteDeployment,
  useListDeployments,
  useListDrainedDeployments,
  useListServices,
  useModifyService,
  usePromoteDeployment,
  useRegisterDeployment,
  useServiceCatalog,
  useServiceDetails,
  useServiceOpenApi,
  useUpdateDeployment,
} from './hooks';
import { refreshAfterDeploymentChange } from './queryMatchers';

const { fetchApi, useAPIStatus } = vi.hoisted(() => ({
  fetchApi: vi.fn(),
  useAPIStatus: vi.fn(() => true),
}));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({}),
}));

vi.mock('@restate/data-access-admin-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/data-access-admin-api')>()),
  useAPIStatus,
  useAdminBaseUrl: () => 'http://localhost:9070',
  getOverviewRefreshMeta: () => ({}),
  adminApi: (
    _type: string,
    path: string,
    method: string,
    init?: { body?: unknown; parameters?: unknown },
  ) => ({
    queryKey: [
      path,
      { method, body: init?.body, parameters: init?.parameters },
    ],
    meta: {},
    queryFn: () => fetchApi(path),
    mutationFn: () => fetchApi(path, 'mutate'),
  }),
}));

const isCatalogQuery = ({ queryKey }: Query) => queryKey[0] === '/query';

describe('service catalog refresh', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    fetchApi.mockReset();
    useAPIStatus.mockReturnValue(true);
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

  it.each(['catalog', 'fallback', 'failure'])(
    'waits for fresh latest revisions before cleanup (%s)',
    async (source) => {
      let gate: Promise<void> = Promise.resolve();
      let latest = { revision: 3, deployment_id: 'dp_3' };
      fetchApi.mockImplementation(async (path: string) => {
        if (path === '/query') {
          if (source !== 'catalog' && latest.revision === 1) {
            throw new Error('Catalog unavailable');
          }
          await gate;
          return { rows: [{ name: 'Greeter', ty: 'service', ...latest }] };
        }
        if (path === '/services') {
          await gate;
          if (source === 'failure') {
            throw new Error('Services unavailable');
          }
          return {
            services: [
              { name: 'Greeter', ty: 'Service', handlers: [], ...latest },
            ],
          };
        }
        if (path === '/deployments') {
          return {
            deployments: [1, 2, 3].map((revision) => ({
              id: `dp_${revision}`,
              services: [{ name: 'Greeter', revision }],
            })),
          };
        }
        if (path === '/query/deployments/drained') {
          return { deployment_ids: ['dp_2', 'dp_3'] };
        }
        return { services: [] };
      });

      const warmUp = renderHook(() => useListDeployments(), { wrapper });
      await waitFor(() =>
        expect(warmUp.result.current.data?.roles).toBeDefined(),
      );
      warmUp.unmount();

      client.setQueryData(
        ['/services', { method: 'get' }],
        {
          services: [
            { name: 'Greeter', ty: 'Service', handlers: [], ...latest },
          ],
        },
        { updatedAt: Date.now() + 1000 },
      );
      latest = { revision: 1, deployment_id: 'dp_1' };
      let release = () => undefined as void;
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { result } = renderHook(
        () => useListDrainedDeployments({ refetchOnMount: 'always' }),
        { wrapper },
      );
      await waitFor(() =>
        expect(
          client.getQueryData([
            '/query/deployments/drained',
            { method: 'get' },
          ]),
        ).toBeDefined(),
      );
      expect(result.current.isPending).toBe(true);
      expect(result.current.data).toBeUndefined();

      await act(async () => release());
      await waitFor(() => expect(result.current.isPending).toBe(false));
      if (source === 'failure') {
        expect(result.current.error?.message).toBe('Services unavailable');
        expect(result.current.data).toBeUndefined();
        expect(result.current.idleDeploymentIds).toBeUndefined();
      } else {
        expect(result.current.error).toBeNull();
        expect(result.current.data).toEqual(new Set());
        expect(result.current.idleDeploymentIds).toEqual(
          new Set(['dp_2', 'dp_3']),
        );
      }
    },
  );

  describe('after a deployment change', () => {
    let revision: number;

    beforeEach(() => {
      revision = 1;
      fetchApi.mockImplementation(async (path: string) => {
        if (path === '/query') {
          const row = { name: 'Greeter', ty: 'service', revision };
          await new Promise((resolve) => setTimeout(resolve, 20));
          return { rows: [{ ...row, deployment_id: `dp_${revision}` }] };
        }
        return { services: [], deployments: [], deployment_ids: [] };
      });
    });

    const requests = () => {
      const paths = fetchApi.mock.calls
        .filter(([, type]) => type !== 'mutate')
        .map(([path]) => path);
      return {
        catalog: paths.filter((path) => path === '/query').length,
        services: paths.filter((path) => path === '/services').length,
        deployments: paths.filter((path) => path === '/deployments').length,
        drained: paths.filter((path) => path === '/query/deployments/drained')
          .length,
      };
    };

    async function openPage<T>(useChange: () => T) {
      const page = renderHook(
        () => {
          useListServices();
          useListDrainedDeployments();
          return useChange();
        },
        { wrapper },
      );
      await waitFor(() => expect(client.isFetching()).toBe(0));
      expect(requests()).toEqual({
        catalog: 1,
        services: 1,
        deployments: 1,
        drained: 1,
      });
      return page.result.current;
    }

    it.each([
      { change: 'register', useChange: () => useRegisterDeployment() },
      { change: 'update', useChange: () => useUpdateDeployment('dp_1') },
      { change: 'delete', useChange: () => useDeleteDeployment('dp_1') },
      { change: 'bulk delete', useChange: () => useBulkDeleteDeployments() },
      { change: 'promote', useChange: () => usePromoteDeployment('dp_1') },
      { change: 'edit service', useChange: () => useModifyService('Greeter') },
    ])('loads everything on screen once ($change)', async ({ useChange }) => {
      const change = await openPage(useChange as () => { mutate: unknown });
      revision++;
      await act(async () => {
        (change.mutate as (variables: object) => void)({});
        await new Promise((resolve) => setTimeout(resolve, 60));
      });
      expect(requests()).toEqual({
        catalog: 2,
        services: 2,
        deployments: 2,
        drained: 2,
      });
    });

    it('notices a deployment registered outside the UI', async () => {
      await openPage(() => undefined);
      revision++;
      await act(() => client.refetchQueries({ queryKey: ['/query'] }));
      await waitFor(() =>
        expect(requests()).toEqual({
          catalog: 2,
          services: 2,
          deployments: 2,
          drained: 2,
        }),
      );
    });
  });

  it('keeps deployments on screen while the server is unavailable', async () => {
    const page = renderHook(() => useListDeployments(), { wrapper });
    await waitFor(() => expect(page.result.current.data?.roles).toBeDefined());
    const requests = () =>
      fetchApi.mock.calls.filter(([path]) => path === '/deployments').length;
    const before = requests();

    useAPIStatus.mockReturnValue(false);
    page.rerender();
    await act(() => refreshAfterDeploymentChange(client));
    page.rerender();
    expect(page.result.current.data?.roles).toBeDefined();
    expect(requests()).toBe(before);

    useAPIStatus.mockReturnValue(true);
    page.rerender();
    await waitFor(() => expect(requests()).toBe(before + 1));
  });

  it('keeps the services through an outage and reloads what failed once the server is back', async () => {
    const online = fetchApi.getMockImplementation();
    const { result } = renderHook(
      () => ({
        catalog: useServiceCatalog(),
        deployments: useListDeployments(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.catalog.data.size).toBe(1));
    await waitFor(() =>
      expect(result.current.deployments.isSuccess).toBe(true),
    );

    fetchApi.mockRejectedValue(new Error('Failed to fetch'));
    await act(() => client.refetchQueries({ predicate: isCatalogQuery }));
    await waitFor(() => expect(result.current.deployments.isError).toBe(true));
    expect(result.current.catalog).toMatchObject({
      isPending: false,
      error: null,
    });
    expect([...result.current.catalog.data.keys()]).toEqual(['Greeter']);
    expect(result.current.deployments.data?.roles).toBeDefined();

    fetchApi.mockImplementation(online!);
    await act(() => client.refetchQueries({ predicate: isCatalogQuery }));
    await waitFor(() => expect(result.current.deployments.isError).toBe(false));
    expect(result.current.catalog.isSuccess).toBe(true);
  });

  it('reports the error when the services never loaded', async () => {
    fetchApi.mockRejectedValue(new Error('Failed to fetch'));
    const { result } = renderHook(() => useServiceCatalog(), { wrapper });
    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.data.size).toBe(0);
  });

  it('does not ask again for a service that is gone when the services load', async () => {
    const online = fetchApi.getMockImplementation();
    fetchApi.mockImplementation(async (path: string) => {
      if (path === '/services/{service}') throw new Error('Not found');
      return online?.(path);
    });
    const page = renderHook(
      () => ({
        catalog: useServiceCatalog(),
        service: useServiceDetails('Gone'),
      }),
      { wrapper },
    );
    await waitFor(() => expect(page.result.current.service.isError).toBe(true));
    await waitFor(() =>
      expect(page.result.current.catalog.isSuccess).toBe(true),
    );
    const requests = () =>
      fetchApi.mock.calls.filter(([path]) => path === '/services/{service}')
        .length;
    const before = requests();
    await act(() => client.refetchQueries({ predicate: isCatalogQuery }));
    expect(requests()).toBe(before);
  });

  it('loads the new service and OpenAPI when Playground reopens after a promotion', async () => {
    let revision = 1;
    fetchApi.mockImplementation(async (path: string) => {
      if (path === '/deployments/{deployment}/promote') {
        revision++;
        return { services: [{ name: 'acme.Cart' }] };
      }
      if (path === '/services/{service}/openapi') {
        return { info: { version: String(revision) } };
      }
      return { name: 'acme.Cart', revision, handlers: [] };
    });
    const usePlaygroundData = () => ({
      service: useServiceDetails('acme.Cart', { refetchOnMount: false }),
      spec: useServiceOpenApi('acme.Cart'),
    });
    const first = renderHook(usePlaygroundData, { wrapper });
    await waitFor(() =>
      expect(first.result.current.service.data?.revision).toBe(1),
    );
    first.unmount();
    const promote = renderHook(() => usePromoteDeployment('dp_2'), { wrapper });
    await act(() =>
      promote.result.current.mutateAsync({
        parameters: { path: { deployment: 'dp_2' } },
        body: { dry_run: false },
      }),
    );
    const reopened = renderHook(usePlaygroundData, { wrapper });
    await waitFor(() =>
      expect(reopened.result.current.spec.data).toMatchObject({
        info: { version: '2' },
      }),
    );
    expect(reopened.result.current.service.data?.revision).toBe(2);
  });

  it.each(['rollback', 'failure', 'cancellation'])(
    'checks drained deployments again with fresh data (%s)',
    async (change) => {
      let latest = 3;
      let catalogError: Error | undefined;
      let gate: Promise<void> | undefined;
      fetchApi.mockImplementation(async (path: string) => {
        if (path === '/query/deployments/drained') {
          return { deployment_ids: ['dp_1', 'dp_2', 'dp_3'] };
        }
        await gate;
        if (catalogError && path !== '/deployments') {
          throw catalogError;
        }
        if (path === '/query') {
          return {
            rows: [
              {
                name: 'Greeter',
                ty: 'service',
                revision: latest,
                deployment_id: `dp_${latest}`,
              },
            ],
          };
        }
        return {
          services: [],
          deployments: [1, 2, 3].map((revision) => ({
            id: `dp_${revision}`,
            services: [{ name: 'Greeter', revision }],
          })),
        };
      });
      const { result } = renderHook(
        () => useListDrainedDeployments({ refetchOnMount: 'always' }, true),
        { wrapper },
      );
      await waitFor(() =>
        expect(result.current.data).toEqual(new Set(['dp_1', 'dp_2'])),
      );
      if (change === 'rollback') {
        latest = 1;
      } else if (change === 'failure') {
        catalogError = new Error('Catalog unavailable');
      } else {
        gate = new Promise(() => undefined);
      }
      await act(() => new Promise((resolve) => setTimeout(resolve, 2)));

      const current = await act(() => {
        const check = result.current.recheck();
        if (change === 'cancellation') {
          void client.cancelQueries();
        }
        return check;
      });

      expect(current).toEqual(
        change === 'rollback'
          ? { idleIds: new Set(['dp_2', 'dp_3']), drainedIds: new Set() }
          : undefined,
      );
    },
  );

  it('picks up a new latest deployment while the page stays open', async () => {
    const { result } = renderHook(
      () => useServiceCatalog({ refetchInterval: 20 }),
      { wrapper },
    );
    const latest = () => result.current.data.get('Greeter')?.deployment_id;
    await waitFor(() => expect(latest()).toBe('dp_1'));

    fetchApi.mockImplementation(async (path: string) =>
      path === '/query'
        ? {
            rows: [
              {
                name: 'Greeter',
                ty: 'service',
                revision: 2,
                deployment_id: 'dp_2',
              },
            ],
          }
        : { services: [], deployments: [] },
    );

    await waitFor(() => expect(latest()).toBe('dp_2'));
  });

  it('does not retry a failed catalog for each row but refreshes for a new dialog', async () => {
    const list = renderHook(() => useListDeployments(), { wrapper });
    await waitFor(() => expect(list.result.current.data?.roles).toBeDefined());
    fetchApi.mockImplementation(async (path: string) => {
      if (path === '/query') {
        throw new Error('Catalog unavailable');
      }
      return path === '/deployments' ? { deployments: [] } : { services: [] };
    });
    const requests = () =>
      fetchApi.mock.calls.filter(([path]) => path === '/query').length;
    await act(() => client.refetchQueries({ queryKey: ['/query'] }));
    await waitFor(() => expect(fetchApi).toHaveBeenCalledWith('/services'));
    const before = requests();
    renderHook(() => useListDeployments({ refetchOnMount: false }), {
      wrapper,
    });
    expect(requests()).toBe(before);
    const dialog = renderHook(
      () => useListDeployments({ refetchOnMount: 'always' }),
      { wrapper },
    );
    await waitFor(() => expect(dialog.result.current.isPending).toBe(false));
    expect(requests()).toBe(before + 1);
    expect(dialog.result.current.error).toBeNull();
  });

  it('gives every caller of useListDeployments the same data', async () => {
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
        return {
          deployments: [
            { id: 'dp_1', services: [{ name: 'Greeter', revision: 1 }] },
          ],
        };
      }
      return { services: [] };
    });

    const { result } = renderHook(
      () => ({ first: useListDeployments(), second: useListDeployments() }),
      { wrapper },
    );

    await waitFor(() =>
      expect(
        result.current.first.data?.services.get('Greeter')?.latestDeploymentId,
      ).toBe('dp_1'),
    );
    expect(result.current.second.data).toBe(result.current.first.data);
  });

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
});
