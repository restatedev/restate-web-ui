import { act, cleanup, renderHook } from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { useCancelInvocation, useKillInvocation } from './hooks';
import { getSkipInvocationActionRefreshMeta } from './queryMatchers';

const { mutationFn } = vi.hoisted(() => ({
  mutationFn: vi.fn<() => Promise<unknown>>(),
}));

vi.mock('@restate/data-access-admin-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/data-access-admin-api')>()),
  useAPIStatus: () => true,
  useAdminBaseUrl: () => 'http://localhost:9070',
  adminApi: (_type: string, path: string) => ({
    queryKey: [path],
    mutationKey: [path],
    mutationFn,
  }),
}));

describe('invocation actions', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    mutationFn.mockReset();
  });

  afterEach(() => {
    cleanup();
    client.clear();
    vi.useRealTimers();
  });

  function wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }

  async function observe(path: string, meta: Record<string, unknown> = {}) {
    const queryFn = vi.fn(async () => ({ rows: [] }));
    const observer = new QueryObserver(client, {
      queryKey: [path, { body: {} }, meta],
      queryFn,
      meta: { path, method: 'post', ...meta },
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
    return { queryFn, unsubscribe };
  }

  async function kill() {
    const { result } = renderHook(() => useKillInvocation('inv_1'), {
      wrapper,
    });
    await act(async () => {
      await result.current.mutateAsync({} as never).catch(() => undefined);
    });
  }

  it('refetches the lists, the inbox and the queues after a kill', async () => {
    mutationFn.mockResolvedValue({});
    const list = await observe('/query/v2/invocations');
    const inbox = await observe(
      '/query/virtual-objects/{service}/instances/{key}/inbox',
    );
    const queues = await observe('/query/limits/vqueues');
    const services = await observe('/services');

    await kill();

    await vi.waitFor(() => expect(list.queryFn).toHaveBeenCalledTimes(2));
    expect(inbox.queryFn).toHaveBeenCalledTimes(2);
    expect(queues.queryFn).toHaveBeenCalledTimes(2);
    expect(services.queryFn).toHaveBeenCalledTimes(1);
    for (const { unsubscribe } of [list, inbox, queues, services]) {
      unsubscribe();
    }
  });

  it('leaves queries that opt out alone after a kill', async () => {
    mutationFn.mockResolvedValue({});
    const list = await observe('/query/v2/invocations');
    const poll = await observe(
      '/query/v2/invocations/summary',
      getSkipInvocationActionRefreshMeta(),
    );

    await kill();

    await vi.waitFor(() => expect(list.queryFn).toHaveBeenCalledTimes(2));
    expect(poll.queryFn).toHaveBeenCalledTimes(1);
    list.unsubscribe();
    poll.unsubscribe();
  });

  it('refetches again while the server applies an accepted action', async () => {
    mutationFn.mockResolvedValue({});
    const list = await observe('/query/v2/invocations');
    vi.useFakeTimers();
    const { result } = renderHook(() => useCancelInvocation('inv_1'), {
      wrapper,
    });

    await act(async () => {
      await result.current.mutateAsync({} as never);
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(list.queryFn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(list.queryFn).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(list.queryFn).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(list.queryFn).toHaveBeenCalledTimes(4);
    list.unsubscribe();
  });

  it('sends a new request once a slow refetch settles', async () => {
    mutationFn.mockResolvedValue({});
    const list = await observe('/query/v2/invocations');
    vi.useFakeTimers();
    const started: number[] = [];
    list.queryFn.mockImplementation(() => {
      started.push(Date.now());
      return new Promise((resolve) =>
        setTimeout(() => resolve({ rows: [] }), 5_000),
      );
    });
    const actionAt = Date.now();
    const { result } = renderHook(() => useCancelInvocation('inv_1'), {
      wrapper,
    });

    await act(async () => {
      await result.current.mutateAsync({} as never);
    });
    await vi.advanceTimersByTimeAsync(4_999);
    expect(started).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20_000);

    const [first, second] = started.map((time) => time - actionAt);
    expect(started).toHaveLength(2);
    expect(first).toBe(0);
    expect(second).toBeGreaterThanOrEqual(5_000);
    expect(second).toBeLessThan(5_100);
    list.unsubscribe();
  });

  it('refetches a kill only once', async () => {
    mutationFn.mockResolvedValue({});
    const list = await observe('/query/v2/invocations');
    vi.useFakeTimers();

    await kill();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(list.queryFn).toHaveBeenCalledTimes(2);
    list.unsubscribe();
  });

  it('refetches the lists when the kill fails, too', async () => {
    mutationFn.mockRejectedValue(new Error('already completed'));
    const list = await observe('/query/v2/invocations');

    await kill();

    await vi.waitFor(() => expect(list.queryFn).toHaveBeenCalledTimes(2));
    list.unsubscribe();
  });
});
