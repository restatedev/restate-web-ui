import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { useGetCachedInvocationJournalWithInvocationV2 } from './hooks';

const { fetched } = vi.hoisted(() => ({ fetched: [] as unknown[] }));

vi.mock('@restate/data-access-admin-api', () => ({
  useAPIStatus: () => true,
  useAdminBaseUrl: () => 'http://localhost:9070',
  adminApi: (
    _type: string,
    path: string,
    _method: string,
    { parameters }: { parameters: { query?: unknown } },
  ) => ({
    queryKey: [path, { parameters }],
    queryFn: () => {
      fetched.push(parameters.query);
      return { withVqueueSnapshot: !parameters.query };
    },
  }),
}));

const path = '/query/v2/invocations/{invocationId}';
const snapshotKey = [path, { parameters: { path: { invocationId: 'inv_1' } } }];

describe('useGetCachedInvocationJournalWithInvocationV2', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient();
    fetched.length = 0;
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

  it('reuses the cached journal that has the VQueue snapshot', async () => {
    client.setQueryData(snapshotKey, { withVqueueSnapshot: true });

    const { result } = renderHook(
      () => useGetCachedInvocationJournalWithInvocationV2('inv_1'),
      { wrapper },
    );

    expect(result.current.data).toEqual({ withVqueueSnapshot: true });
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    expect(fetched).toEqual([undefined]);
  });

  it('asks for the journal without the snapshot otherwise', async () => {
    const { result } = renderHook(
      () => useGetCachedInvocationJournalWithInvocationV2('inv_1'),
      { wrapper },
    );

    await waitFor(() =>
      expect(result.current.data).toEqual({ withVqueueSnapshot: false }),
    );
    expect(fetched).toEqual([{ vqueueSnapshot: false }]);
  });
});
