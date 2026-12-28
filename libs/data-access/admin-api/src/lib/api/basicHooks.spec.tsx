import { act, renderHook, waitFor } from '@testing-library/react';
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureFlags, setQueryEngine } from '@restate/util-feature-flag';
import { setQueryClient } from '@restate/util-react-query';
import { AdminBaseURLProvider } from '../AdminBaseUrlProvider';
import { useFeatures, useQueryHealthCheck } from './basicHooks';

describe('server info', () => {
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
    focusManager.setFocused(undefined);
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

  it('checks SQL again after a failure when the user returns to the tab', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useQueryHealthCheck(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));

    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });
});
