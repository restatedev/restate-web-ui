import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { useFindVirtualObjects, useFindWorkflowRuns } from './hooks';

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
    queryFn: () => fetchApi(path, init?.body),
    staleTime: 0,
  }),
}));

describe('useFindVirtualObjects', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 5 * 60 * 1000 } },
    });
    fetchApi.mockReset();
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

  it('finds an object created after the first lookup of its key', async () => {
    const created = { service: 'acme.Cart', key: 'cart.1' };
    let exists = false;
    fetchApi.mockImplementation(async () => ({
      rows: exists ? [created] : [],
    }));
    const { result } = renderHook(() => useFindVirtualObjects(), { wrapper });

    expect(await result.current(['acme.Cart'], 'cart.1')).toEqual([]);
    exists = true;
    expect(await result.current(['acme.Cart'], 'cart.1')).toEqual([created]);
    expect(fetchApi).toHaveBeenCalledWith('/query/virtual-objects', {
      services: ['acme.Cart'],
      filters: [
        {
          field: 'key',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'cart.1',
        },
      ],
    });
  });

  it('looks the key up only in the filtered scope', async () => {
    fetchApi.mockResolvedValue({ rows: [] });
    const scope = {
      field: 'scope',
      type: 'STRING',
      operation: 'EQUALS',
      value: 'eu',
    } as const;
    const { result } = renderHook(
      () => ({ objects: useFindVirtualObjects(), runs: useFindWorkflowRuns() }),
      { wrapper },
    );

    await result.current.objects(['acme.Cart'], 'sam', [scope]);
    await result.current.runs(['Signup'], 'sam', [scope]);

    expect(fetchApi).toHaveBeenCalledWith('/query/virtual-objects', {
      services: ['acme.Cart'],
      filters: [
        { field: 'key', type: 'STRING', operation: 'EQUALS', value: 'sam' },
        scope,
      ],
    });
    expect(fetchApi).toHaveBeenCalledWith('/query/workflows', {
      services: ['Signup'],
      filters: [
        { field: 'id', type: 'STRING', operation: 'EQUALS', value: 'sam' },
        scope,
      ],
    });
  });

  it('does not open a single result when another match may be missing', async () => {
    const { result } = renderHook(
      () => ({ objects: useFindVirtualObjects(), runs: useFindWorkflowRuns() }),
      { wrapper },
    );
    const services = ['acme.Cart', 'acme.Signup'];
    const identity = { service: 'acme.Cart', key: 'cart.1' };
    const rows = [
      { target_service_name: 'acme.Cart', target_service_key: 'cart.1' },
    ];
    fetchApi
      .mockResolvedValueOnce({ rows: [identity], isIncomplete: true })
      .mockResolvedValueOnce({ rows: [identity], nextCursor: identity })
      .mockResolvedValueOnce({
        rows,
        next: { value: '2026-03-01T00:00:00Z', ids: ['inv_1'] },
      })
      .mockResolvedValueOnce({ rows });

    expect(await result.current.objects(services, 'cart.1')).toEqual([]);
    expect(await result.current.objects(services, 'cart.1')).toEqual([]);
    expect(await result.current.runs(services, 'cart.1')).toEqual([]);
    expect(await result.current.runs(services, 'cart.1')).toEqual([identity]);
  });
});
