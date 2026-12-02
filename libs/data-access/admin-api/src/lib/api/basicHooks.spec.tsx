import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureFlags, setQueryEngine } from '@restate/util-feature-flag';
import { setQueryClient } from '@restate/util-react-query';
import { AdminBaseURLProvider } from '../AdminBaseUrlProvider';
import { useFeatures } from './basicHooks';

describe('useFeatures', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    setQueryClient(queryClient);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          version: '1.8.2',
          features: { query_engine_v2_default: false },
          query_engine: { default_engine: 'v1', stats_tables: true },
        }),
      ),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  function wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={queryClient}>
        <AdminBaseURLProvider baseUrl="https://restate.test">
          <FeatureFlags>{children}</FeatureFlags>
        </AdminBaseURLProvider>
      </QueryClientProvider>
    );
  }

  it('follows the query engine chosen in Labs', async () => {
    const { result } = renderHook(() => useFeatures(), { wrapper });
    await waitFor(() =>
      expect(result.current.has('query_engine.stats_tables')).toBe(true),
    );
    expect(result.current.has('query_engine_v2_default')).toBe(false);

    act(() => setQueryEngine('v2'));
    await waitFor(() =>
      expect(result.current.has('query_engine_v2_default')).toBe(true),
    );

    act(() => setQueryEngine(undefined));
    await waitFor(() =>
      expect(result.current.has('query_engine_v2_default')).toBe(false),
    );
  });
});
