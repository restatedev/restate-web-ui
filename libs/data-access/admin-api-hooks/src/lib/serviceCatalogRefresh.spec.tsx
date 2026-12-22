import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import {
  useListDeployments,
  useListDrainedDeployments,
  useListServices,
  usePromoteDeployment,
  useServiceDetails,
  useServiceOpenApi,
} from './hooks';

const { fetchApi } = vi.hoisted(() => ({ fetchApi: vi.fn() }));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({}),
}));

vi.mock('@restate/data-access-admin-api', () => ({
  useAPIStatus: () => true,
  useAdminBaseUrl: () => 'http://localhost:9070',
  getOverviewRefreshMeta: () => ({}),
  adminApi: (
    _type: string,
    path: string,
    method: string,
    init?: { body?: unknown },
  ) => ({
    queryKey: [path, method, init?.body],
    meta: {},
    queryFn: () => fetchApi(path),
    mutationFn: () => fetchApi(path),
  }),
}));

describe('service catalog refresh', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    fetchApi.mockReset();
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

      client.setQueryData(['/services', 'get', undefined], {
        services: [{ name: 'Greeter', ty: 'Service', handlers: [], ...latest }],
      });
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
          client.getQueryData(['/query/deployments/drained', 'get', undefined]),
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
