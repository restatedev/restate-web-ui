import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import {
  metaQueryKey,
  type MetaSnapshot,
} from '@restate/data-access-admin-api';
import { FeatureFlags } from '@restate/util-feature-flag';
import {
  useInvocationTransitionSort,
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
