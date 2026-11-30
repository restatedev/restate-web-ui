import { act, cleanup, renderHook } from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { useCancelInvocation, useKillInvocation } from './hooks';

const { mutationFn } = vi.hoisted(() => ({
  mutationFn: vi.fn<() => Promise<unknown>>(),
}));

vi.mock('@restate/data-access-admin-api', () => ({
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

  async function observe(path: string) {
    const queryFn = vi.fn(async () => ({ rows: [] }));
    const observer = new QueryObserver(client, {
      queryKey: [path, { body: {} }],
      queryFn,
      meta: { path, method: 'post' },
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
