import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { createElement, type PropsWithChildren } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  isInvocationQuery,
  isServiceStateQuery,
  isStateQuery,
  refreshServiceState,
  useIsRefreshingServiceState,
} from './queryMatchers';

async function cachedQuery(path: string, pathParams: Record<string, string>) {
  const queryClient = new QueryClient();
  const queryKey = [path, { parameters: { path: pathParams } }];
  await queryClient.fetchQuery({
    queryKey,
    queryFn: async () => ({}),
    meta: { path, method: 'get' },
  });
  const query = queryClient.getQueryCache().find({ queryKey, exact: true });
  if (!query) throw new Error('Expected query');
  return query;
}

describe('isStateQuery', () => {
  it('matches every state query of the service', async () => {
    for (const path of [
      '/query/services/{name}/state',
      '/query/services/{name}/state/query',
      '/query/services/{name}/keys/{key}/state',
      '/query/services/{name}/scopes/{scope}/keys/{key}/state',
      '/query/services/{name}/keys/{key}/state/entries',
    ]) {
      const query = await cachedQuery(path, { name: 'Counter', key: 'a' });
      expect(isStateQuery(query, 'Counter', 'a')).toBe(true);
      expect(isStateQuery(query, 'Count', 'a')).toBe(false);
    }
  });

  it('matches the stats of the edited object only', async () => {
    const objectStats = await cachedQuery(
      '/query/virtual-objects/{service}/instances/{key}/stats',
      { service: 'Counter', key: 'a' },
    );
    const workflowStats = await cachedQuery(
      '/query/workflows/{service}/runs/{workflowId}/stats',
      { service: 'Checkout', workflowId: 'order-1' },
    );

    expect(isStateQuery(objectStats, 'Counter', 'a')).toBe(true);
    expect(isStateQuery(objectStats, 'Counter', 'b')).toBe(false);
    expect(isStateQuery(workflowStats, 'Checkout', 'order-1')).toBe(true);
    expect(isStateQuery(workflowStats, 'Checkout', 'order-2')).toBe(false);
  });

  it('limits the service-wide matcher to state queries', async () => {
    const entries = await cachedQuery(
      '/query/services/{name}/keys/{key}/state/entries',
      { name: 'Counter', key: 'a' },
    );
    const objectStats = await cachedQuery(
      '/query/virtual-objects/{service}/instances/{key}/stats',
      { service: 'Counter', key: 'a' },
    );

    expect(isServiceStateQuery(entries, 'Counter')).toBe(true);
    expect(isServiceStateQuery(entries, 'CounterTwo')).toBe(false);
    expect(isServiceStateQuery(objectStats, 'Counter')).toBe(false);
  });

  it('ignores other query handlers', async () => {
    const lock = await cachedQuery(
      '/query/virtual-objects/{service}/instances/{key}/lock',
      { service: 'Counter', key: 'a' },
    );

    expect(isStateQuery(lock, 'Counter', 'a')).toBe(false);
  });
});

describe('refreshServiceState', () => {
  it('refetches the shown queries, then clears the rest', async () => {
    const queryClient = new QueryClient();
    const observe = async (key: string, service = 'Counter') => {
      const path = '/query/services/{name}/keys/{key}/state/entries';
      const queryFn = vi.fn(async () => `${key} ${queryFn.mock.calls.length}`);
      const options = {
        queryKey: [path, { parameters: { path: { name: service, key } } }],
        queryFn,
        meta: { path, method: 'get' },
      };
      await queryClient.fetchQuery(options);
      const observer = new QueryObserver(queryClient, {
        ...options,
        staleTime: Infinity,
        enabled: key === 'expanded',
      });
      observer.subscribe(() => undefined);
      return { queryFn, data: () => observer.getCurrentResult().data };
    };
    const expanded = await observe('expanded');
    const collapsed = await observe('collapsed');
    const other = await observe('other', 'Cart');

    const refresh = refreshServiceState(queryClient, 'Counter');
    expect(expanded.data()).toBe('expanded 1');
    expect(collapsed.data()).toBe('collapsed 1');

    await refresh;
    expect(expanded.data()).toBe('expanded 2');
    expect(collapsed.data()).toBeUndefined();
    expect(collapsed.queryFn).toHaveBeenCalledTimes(1);
    expect(other.data()).toBe('other 1');
    queryClient.clear();
  });
});

describe('refreshServiceState for data that must not stay', () => {
  const observe = (path: string, queryFn: () => Promise<string>) => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const observer = new QueryObserver(queryClient, {
      queryKey: [path, { parameters: { path: { name: 'Counter', key: 'a' } } }],
      queryFn,
      staleTime: Infinity,
      meta: { path, method: 'get' },
    });
    observer.subscribe(() => undefined);
    return { queryClient, result: () => observer.getCurrentResult() };
  };

  it.each([
    '/query/services/{name}/keys/{key}/state',
    '/query/services/{name}/scopes/{scope}/keys/{key}/state',
  ])('drops the state of one object at once: %s', async (path) => {
    const queryFn = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce('old')
      .mockRejectedValueOnce(new Error('failed'));
    const { queryClient, result } = observe(path, queryFn);
    await vi.waitFor(() => expect(result().data).toBe('old'));

    const refresh = refreshServiceState(queryClient, 'Counter');
    expect(result()).toMatchObject({ isPending: true, data: undefined });
    await refresh;
    await vi.waitFor(() => expect(result().isError).toBe(true));
    expect(result().data).toBeUndefined();
    queryClient.clear();
  });

  it('asks again for rows that were still loading', async () => {
    const answers: ((value: string) => void)[] = [];
    const { queryClient, result } = observe(
      '/query/services/{name}/keys/{key}/state/entries',
      () => new Promise((resolve) => answers.push(resolve)),
    );
    await vi.waitFor(() => expect(answers).toHaveLength(1));

    void refreshServiceState(queryClient, 'Counter');
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[0]?.('before the refresh');
    answers[1]?.('after the refresh');
    await vi.waitFor(() => expect(result().data).toBe('after the refresh'));
    queryClient.clear();
  });
});

describe('a value opened while the state refreshes', () => {
  it('refetches too', async () => {
    const queryClient = new QueryClient();
    const path = '/query/services/{name}/keys/{key}/state';
    const queryFn = vi.fn(async () => `value ${queryFn.mock.calls.length}`);
    const options = (key: string) => ({
      queryKey: [path, { parameters: { path: { name: 'Counter', key } } }],
      queryFn,
      staleTime: Infinity,
      meta: { path, method: 'get' },
    });
    await queryClient.fetchQuery(options('shown'));
    await queryClient.fetchQuery(options('closed'));
    new QueryObserver(queryClient, options('shown')).subscribe(() => undefined);

    const refresh = refreshServiceState(queryClient, 'Counter');
    const opened = new QueryObserver(queryClient, options('closed'));
    opened.subscribe(() => undefined);
    await refresh;
    await vi.waitFor(() =>
      expect(opened.getCurrentResult().data).toBe('value 4'),
    );
    queryClient.clear();
  });
});

describe('useIsRefreshingServiceState', () => {
  it('is true until the slowest refetch ends, but not on a first load', async () => {
    const queryClient = new QueryClient();
    const path = '/query/services/{name}/keys/{key}/state/entries';
    let finish: (value: string) => void = () => undefined;
    const observer = new QueryObserver(queryClient, {
      queryKey: [path, { parameters: { path: { name: 'Counter', key: 'a' } } }],
      queryFn: () => new Promise<string>((resolve) => (finish = resolve)),
      meta: { path, method: 'get' },
    });
    const { result } = renderHook(
      () => [
        useIsRefreshingServiceState('Counter'),
        useIsRefreshingServiceState('Cart'),
      ],
      {
        wrapper: ({ children }: PropsWithChildren) =>
          createElement(QueryClientProvider, { client: queryClient }, children),
      },
    );
    const settle = (run: () => void) =>
      act(async () => {
        run();
        await new Promise((resolve) => setTimeout(resolve, 10));
      });

    await settle(() => observer.subscribe(() => undefined));
    expect(queryClient.isFetching()).toBe(1);
    expect(result.current).toEqual([false, false]);
    await settle(() => finish('first'));

    await settle(() => void refreshServiceState(queryClient, 'Counter'));
    expect(result.current).toEqual([true, false]);
    await settle(() => finish('second'));
    expect(result.current).toEqual([false, false]);
    queryClient.clear();
  });
});

describe('isInvocationQuery', () => {
  it('matches the queries that show an invocation or its status', async () => {
    for (const path of [
      '/query/v2/invocations',
      '/query/v2/invocations/summary',
      '/query/v2/invocations/inbox',
      '/query/v2/invocations/{invocationId}',
      '/query/invocations/{invocationId}',
      '/query/invocations/{invocationId}/paused-error',
      '/query/virtual-objects/{service}/instances/{key}/lock',
      '/query/virtual-objects/{service}/instances/{key}/stats',
      '/query/workflows/{service}/runs/{workflowId}',
      '/query/vqueues/{vqueueId}',
      '/query/limits/vqueues',
    ]) {
      expect(isInvocationQuery(await cachedQuery(path, {})), path).toBe(true);
    }
  });

  it('ignores journal payloads, call statuses, ancestors and unrelated queries', async () => {
    for (const path of [
      '/query/invocations/statuses',
      '/query/invocations/statuses/latest',
      '/query/invocations/ancestors',
      '/query/invocations/{invocationId}/journal/{entryIndex}/payloads',
      '/query/invocations/{invocationId}/journal/{entryIndex}/metadata',
      '/query/services/{name}/keys/{key}/state',
      '/query/deployments/drained',
      '/services',
    ]) {
      expect(isInvocationQuery(await cachedQuery(path, {})), path).toBe(false);
    }
  });
});
