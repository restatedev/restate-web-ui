import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { metaQueryKey } from '@restate/data-access-admin-api';
import { FeatureFlags } from '@restate/util-feature-flag';
import { useDeploymentStageCounts } from './DeploymentsTable';

const api = vi.hoisted(() => ({
  request: vi.fn<() => Promise<unknown>>(),
}));

vi.mock('@restate/data-access-admin-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/data-access-admin-api')>()),
  adminApi: (
    _kind: string,
    path: string,
    _method: string,
    options?: { body?: unknown },
  ) => ({ queryKey: [path, options], queryFn: api.request }),
}));

vi.mock('./OverviewContext', () => ({
  useOverviewContext: () => ({ overviewRefetchInterval: () => 60_000 }),
}));

vi.mock('@restate/data-access-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/data-access-query')>()),
  usesStatsTables: () => true,
}));

function summary(queryDurationMs: number, count: number) {
  return {
    queryDurationMs,
    deploymentBuckets: [
      {
        deployment: 'dp_1',
        count,
        statusBuckets: [{ key: 'running', count }],
      },
    ],
  };
}

describe('useDeploymentStageCounts', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(metaQueryKey(''), { version: '1.8.1', features: {} });
    api.request.mockReset().mockResolvedValue(summary(1, 5));
  });

  afterEach(() => {
    cleanup();
    client.clear();
  });

  it('renders again only when a refresh changes the counts', async () => {
    let renders = 0;
    const { result } = renderHook(
      () => {
        renders++;
        return useDeploymentStageCounts();
      },
      {
        wrapper: ({ children }: PropsWithChildren) => (
          <QueryClientProvider client={client}>
            <FeatureFlags>{children}</FeatureFlags>
          </QueryClientProvider>
        ),
      },
    );
    const refresh = () =>
      act(async () => {
        await client.refetchQueries({
          queryKey: ['/query/v2/invocations/summary'],
        });
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    const running = () => result.current.stageCounts.get('dp_1')?.[0]?.count;
    await waitFor(() => expect(running()).toBe(5));

    const before = renders;
    api.request.mockResolvedValue(summary(2, 5));
    await refresh();
    expect(renders).toBe(before);

    api.request.mockResolvedValue(summary(3, 6));
    await refresh();
    expect(running()).toBe(6);
  });
});
