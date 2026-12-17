import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import {
  metaQueryKey,
  type MetaSnapshot,
} from '@restate/data-access-admin-api';
import { FeatureFlags } from '@restate/util-feature-flag';
import {
  useHasInvocationEntryIndexes,
  useInvocationTransitionSort,
  useListInvocationsV2,
  useProgressiveInvocationSummaryV2,
} from './invocationV2Hooks';

const summaryApi = vi.hoisted(() => ({
  request: vi.fn<(path: string, body: { view?: string }) => Promise<unknown>>(),
}));

vi.mock('@restate/data-access-admin-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/data-access-admin-api')>()),
  adminApi: (
    _kind: string,
    path: string,
    _method: string,
    { body }: { body: { view?: string } },
  ) => ({
    queryKey: [path, body],
    queryFn: () => summaryApi.request(path, body),
  }),
}));

describe('useInvocationTransitionSort', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient();
  });

  afterEach(() => {
    cleanup();
    client.clear();
    localStorage.clear();
  });

  function render(meta: MetaSnapshot) {
    client.setQueryData(metaQueryKey(''), { version: '1.8.1', ...meta });
    return renderHook(() => useInvocationTransitionSort(), {
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={client}>
          <FeatureFlags>{children}</FeatureFlags>
        </QueryClientProvider>
      ),
    });
  }

  it('sorts by transition with any filter when the server has the stage columns', async () => {
    const { result } = render({ invocation_stage_columns: true });
    await waitFor(() => expect(result.current).toBe('stage-columns'));
  });

  it('reads the transition from the entry index with V2 by default and complete indexes', async () => {
    const { result } = render({
      invocation_stage_columns: true,
      features: { indexes: true, query_engine_v2_default: true },
      query_engine: { stats_tables: true },
    });
    await waitFor(() => expect(result.current).toBe('stage-index'));
  });

  it('sorts by transition with the entry tables when the flag and the server feature are on', async () => {
    localStorage.setItem('FEATURE_INDEXES_V1', 'true');
    const { result } = render({ features: { indexes_v1: true } });
    await waitFor(() => expect(result.current).toBe('entry-tables'));
  });

  it('rejects the transition sort when the server does not report indexes_v1', async () => {
    localStorage.setItem('FEATURE_INDEXES_V1', 'true');
    const { result } = render({ features: { indexes_v1: false } });
    await new Promise((resolve) => setTimeout(resolve));
    expect(result.current).toBeUndefined();
  });

  it('rejects the transition sort when the flag is off', async () => {
    const { result } = render({ features: { indexes_v1: true } });
    await new Promise((resolve) => setTimeout(resolve));
    expect(result.current).toBeUndefined();
  });
});

describe('useHasInvocationEntryIndexes', () => {
  it.each([
    [true, true],
    [false, false],
  ])('needs V2 by default: %s', async (v2, expected) => {
    const client = new QueryClient();
    client.setQueryData(metaQueryKey(''), {
      version: '1.8.2',
      features: { indexes: true, query_engine_v2_default: v2 },
      query_engine: { stats_tables: true },
    } satisfies MetaSnapshot);
    const { result } = renderHook(() => useHasInvocationEntryIndexes(), {
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={client}>
          <FeatureFlags>{children}</FeatureFlags>
        </QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current).toBe(expected));
    cleanup();
  });

  it('is unknown until the server version is loaded', () => {
    const { result } = renderHook(() => useHasInvocationEntryIndexes(), {
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={new QueryClient()}>
          <FeatureFlags>{children}</FeatureFlags>
        </QueryClientProvider>
      ),
    });
    expect(result.current).toBeUndefined();
    cleanup();
  });
});

describe('useListInvocationsV2', () => {
  it.each([
    ['fresh', 60_000, false, 2, 0],
    ['stale', 0, false, 1, 1],
    ['changed', 60_000, true, 1, 1],
  ])(
    'returns to a %s list without re-reading every kept page',
    async (_age, staleTime, isInvalidated, pageCount, requests) => {
      const client = new QueryClient();
      client.setQueryData(metaQueryKey(''), { version: '1.8.1', features: {} });
      summaryApi.request.mockReset().mockImplementation(async (_path, body) => {
        const { after } = body as { after?: { value: string } };
        return {
          rows: [{ id: after ? 'inv_2' : 'inv_1' }],
          limit: 1,
          next: { value: after ? 't2' : 't1', ids: [] },
        };
      });
      const mount = () =>
        renderHook(
          () =>
            useListInvocationsV2(
              { sort: { field: 'created_at', order: 'DESC' } },
              { staleTime, pagesOnLeave },
            ),
          {
            wrapper: ({ children }: PropsWithChildren) => (
              <QueryClientProvider client={client}>
                <FeatureFlags>{children}</FeatureFlags>
              </QueryClientProvider>
            ),
          },
        );
      const pagesOnLeave = () => 4;
      const list = mount();
      await waitFor(() => expect(list.result.current.hasNextPage).toBe(true));
      await act(async () => {
        await list.result.current.fetchNextPage();
      });
      await waitFor(() => expect(list.result.current.pages).toHaveLength(2));
      list.unmount();
      if (isInvalidated) await client.invalidateQueries();
      summaryApi.request.mockClear();

      const { result } = mount();
      await waitFor(() => expect(result.current.isFetching).toBe(false));
      expect(result.current.pages).toHaveLength(pageCount);
      expect(summaryApi.request).toHaveBeenCalledTimes(requests);
      cleanup();
      client.clear();
    },
  );
});

describe('useProgressiveInvocationSummaryV2', () => {
  const finished = {
    key: 'finished',
    label: 'Completed',
    statuses: ['succeeded'],
    count: 30,
    breakdownIsPartial: false,
    breakdownCoverage: 'missing',
    breakdownCanRefine: true,
    isIncluded: true,
  };
  const succeeded = {
    key: 'succeeded',
    label: 'Succeeded',
    statuses: ['succeeded'],
    count: 0,
    isIncluded: true,
  };
  const stages = {
    queryDurationMs: 1,
    mode: 'exact',
    isPartial: false,
    stageCountsArePartial: false,
    total: 30,
    appliedFilters: [],
    stageBuckets: [finished],
    statusBuckets: [succeeded],
    serviceBuckets: [],
  };
  const breakdowns = {
    ...stages,
    stageBuckets: [
      { ...finished, breakdownCoverage: 'full', breakdownCanRefine: false },
    ],
    statusBuckets: [{ ...succeeded, count: 30 }],
  };
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(metaQueryKey(''), { version: '1.8.1', features: {} });
    summaryApi.request
      .mockReset()
      .mockImplementation(async (_path, body) =>
        body.view === 'breakdowns' ? breakdowns : stages,
      );
  });

  afterEach(() => {
    cleanup();
    client.clear();
  });

  function render(withBreakdowns?: boolean) {
    return renderHook(
      () =>
        useProgressiveInvocationSummaryV2(
          { filters: [], mode: { type: 'exact' } },
          undefined,
          { withBreakdowns },
        ),
      {
        wrapper: ({ children }: PropsWithChildren) => (
          <QueryClientProvider client={client}>
            <FeatureFlags>{children}</FeatureFlags>
          </QueryClientProvider>
        ),
      },
    );
  }

  it('refines the stage counts with the breakdown request by default', async () => {
    const { result } = render();
    await waitFor(() =>
      expect(
        result.current.data?.statusBuckets.find(
          ({ key }) => key === 'succeeded',
        )?.count,
      ).toBe(30),
    );
    expect(summaryApi.request.mock.calls.map(([, body]) => body.view)).toEqual([
      'stages',
      'breakdowns',
    ]);
    expect(result.current.queryKeys).toHaveLength(2);
  });

  it('sends only the stage request without breakdowns', async () => {
    const { result } = render(false);
    await waitFor(() => expect(result.current.data).toEqual(stages));
    expect(summaryApi.request.mock.calls.map(([, body]) => body.view)).toEqual([
      'stages',
    ]);
    expect(result.current.isBreakdownLoading('finished')).toBe(false);
    expect(result.current.isBreakdownError('finished')).toBe(false);
    expect(result.current.queryKeys).toHaveLength(1);
  });
});
