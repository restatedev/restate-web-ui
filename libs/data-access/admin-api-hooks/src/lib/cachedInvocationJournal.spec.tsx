import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { uiQueryOptions } from '@restate/data-access-admin-api';
import { invocationJournalQuery } from '@restate/data-access-query';
import { useGetCachedInvocationJournalWithInvocationV2 } from './hooks';

const { fetched } = vi.hoisted(() => ({ fetched: [] as unknown[] }));

vi.mock('@restate/data-access-admin-api', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('@restate/data-access-admin-api')>();
  return {
    ...original,
    useAPIStatus: () => true,
    useAdminBaseUrl: () => 'http://localhost:9070',
    uiQueryOptions: (
      ...[query, baseUrl, args]: Parameters<typeof original.uiQueryOptions>
    ) => ({
      ...original.uiQueryOptions(query, baseUrl, args),
      queryFn: () => {
        fetched.push(args);
        return args;
      },
    }),
  };
});

const withSnapshot = { invocationId: 'inv_1', withVqueueSnapshot: true };
const withoutSnapshot = { invocationId: 'inv_1', withVqueueSnapshot: false };
const snapshotKey = uiQueryOptions(
  invocationJournalQuery,
  'http://localhost:9070',
  withSnapshot,
).queryKey;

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
    client.setQueryData(snapshotKey, withSnapshot as never);

    const { result } = renderHook(
      () => useGetCachedInvocationJournalWithInvocationV2('inv_1'),
      { wrapper },
    );

    expect(result.current.data).toEqual(withSnapshot);
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    expect(fetched).toEqual([withSnapshot]);
  });

  it('asks for the journal without the snapshot otherwise', async () => {
    const { result } = renderHook(
      () => useGetCachedInvocationJournalWithInvocationV2('inv_1'),
      { wrapper },
    );

    await waitFor(() => expect(result.current.data).toEqual(withoutSnapshot));
    expect(fetched).toEqual([withoutSnapshot]);
  });
});
