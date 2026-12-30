import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isOverviewRefreshQuery,
  metaQueryKey,
} from '@restate/data-access-admin-api';
import { FeatureFlags } from '@restate/util-feature-flag';
import { useOverviewData } from './useOverviewData';

const api = vi.hoisted(() => ({
  request: vi.fn<(path: string, body?: unknown) => Promise<unknown>>(),
}));
const context = vi.hoisted(() => ({
  baseUrl: '',
  scope: undefined as string | undefined,
}));

vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-restate-context')
  >()),
  useRestateContext: () => context,
}));

vi.mock('@restate/data-access-admin-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/data-access-admin-api')>()),
  adminApi: (
    _kind: string,
    path: string,
    _method: string,
    options?: { body?: unknown },
  ) => ({
    queryKey: [path, options],
    queryFn: () => api.request(path, options?.body),
  }),
}));

function summary(queryDurationMs: number, count: number) {
  const inbox = {
    key: 'inbox',
    label: 'Inbox',
    statuses: ['new'],
    count,
    isIncluded: true,
  };
  return {
    queryDurationMs,
    mode: 'exact',
    isPartial: false,
    stageCountsArePartial: false,
    total: count,
    appliedFilters: [],
    stageBuckets: [
      {
        ...inbox,
        breakdownIsPartial: false,
        breakdownCoverage: 'full',
        breakdownCanRefine: false,
      },
    ],
    statusBuckets: [{ ...inbox, key: 'new', label: 'New' }],
    serviceBuckets: [{ service: 'Greeter', count, statusBuckets: [inbox] }],
  };
}

describe('useOverviewData', () => {
  let client: QueryClient;
  let current: ReturnType<typeof summary>;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(metaQueryKey(''), { version: '1.8.1', features: {} });
    current = summary(1, 5);
    api.request.mockReset().mockImplementation(async (path) => {
      if (path === '/query/v2/invocations/summary') return current;
      return path === '/query'
        ? { rows: [] }
        : { deployments: [], services: [] };
    });
  });

  afterEach(() => {
    context.scope = undefined;
    cleanup();
    client.clear();
  });

  async function renderOverviewData() {
    let renders = 0;
    const { result } = renderHook(
      () => {
        renders++;
        return useOverviewData({ deploymentStatusEnabled: false });
      },
      {
        wrapper: ({ children }: PropsWithChildren) => (
          <QueryClientProvider client={client}>
            <FeatureFlags>{children}</FeatureFlags>
          </QueryClientProvider>
        ),
      },
    );
    await waitFor(() => expect(result.current.totalCount).toBe(5));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    return { result, getRenders: () => renders };
  }

  const refreshSummary = () =>
    act(async () => {
      await client.refetchQueries({
        predicate: (query) =>
          isOverviewRefreshQuery(query) &&
          query.queryKey[0] === '/query/v2/invocations/summary',
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

  it('does not render again when a refresh returns the same counts', async () => {
    const { getRenders } = await renderOverviewData();
    const before = getRenders();
    current = summary(2, 5);
    await refreshSummary();
    expect(getRenders()).toBe(before);
  });

  it('renders again when a refresh changes the polling interval', async () => {
    const { result, getRenders } = await renderOverviewData();
    current = summary(3_000, 5);
    await refreshSummary();
    expect(result.current.overviewRefetchInterval()).toBe(30_000);
    const before = getRenders();
    current = summary(2, 5);
    await refreshSummary();
    expect(result.current.overviewRefetchInterval()).toBe(10_000);
    expect(getRenders()).toBeGreaterThan(before);
  });

  it.each([undefined, 'acme.eu'])(
    'asks for counts of scope %s',
    async (scope) => {
      context.scope = scope;
      await renderOverviewData();
      const [, body] =
        api.request.mock.calls.find(
          ([path]) => path === '/query/v2/invocations/summary',
        ) ?? [];
      expect((body as { filters?: unknown }).filters).toEqual(
        scope
          ? [
              {
                field: 'scope',
                type: 'STRING',
                operation: 'EQUALS',
                value: scope,
              },
            ]
          : undefined,
      );
    },
  );

  it('shows new counts after a refresh', async () => {
    const { result } = await renderOverviewData();
    current = summary(2, 6);
    await refreshSummary();
    await waitFor(() => expect(result.current.totalCount).toBe(6));
    expect(result.current.invocationCounts.get('Greeter')).toBe(6);
  });
});
