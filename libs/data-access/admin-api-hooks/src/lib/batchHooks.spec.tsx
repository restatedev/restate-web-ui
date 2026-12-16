import type { BatchInvocationsResponse } from '@restate/data-access-admin-api-spec';
import {
  isCancelledError,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import {
  useBatchKillInvocations,
  useBatchRestateAsNewInvocations,
} from './batchHooks';

const { mutationFn } = vi.hoisted(() => ({
  mutationFn:
    vi.fn<
      (request: {
        signal: AbortSignal;
        body: unknown;
      }) => Promise<BatchInvocationsResponse>
    >(),
}));

vi.mock('@restate/data-access-admin-api', () => ({
  useAdminBaseUrl: () => 'http://localhost:9070',
  adminApi: () => ({ mutationFn }),
}));

const args = { id: 'batch', body: { filters: [] } };
const lastPage = { successful: 1, failed: 0, hasMore: false };
const firstPage = {
  successful: 2,
  failed: 0,
  hasMore: true,
  next: { value: '2026-12-14T12:00:00Z', ids: ['inv_2'] },
};

describe('batch invocation controls', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient();
    mutationFn.mockReset().mockResolvedValue(lastPage);
  });

  afterEach(() => {
    cleanup();
    client.clear();
    onlineManager.setOnline(true);
  });

  function setup(useBatch = useBatchKillInvocations) {
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onProgress = vi.fn();
    const hook = renderHook(
      () => useBatch(2, { onSuccess, onError, onProgress }),
      {
        wrapper: ({ children }: PropsWithChildren) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    return { ...hook, onSuccess, onError, onProgress };
  }

  it('fails offline without queuing a write on reconnect', async () => {
    const { result, onError, onSuccess } = setup();
    onlineManager.setOnline(false);
    await act(async () => result.current.mutate(args));

    expect(onError.mock.calls[0]?.[0]).toMatchObject({
      message: expect.stringContaining('offline'),
    });
    await act(async () => onlineManager.setOnline(true));

    expect(mutationFn).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('checks connectivity before each page', async () => {
    const page = Promise.withResolvers<BatchInvocationsResponse>();
    mutationFn.mockReturnValueOnce(page.promise);
    const { result, onProgress, onError } = setup();
    await act(async () => result.current.mutate(args));
    onlineManager.setOnline(false);
    await act(async () => page.resolve(firstPage));

    expect(onProgress).toHaveBeenCalledWith(firstPage);
    expect(onError).toHaveBeenCalledOnce();
    await act(async () => onlineManager.setOnline(true));
    expect(mutationFn).toHaveBeenCalledTimes(1);
  });

  it('does not retry a restart after losing the second page response', async () => {
    client.setDefaultOptions({ mutations: { retry: 2, retryDelay: 0 } });
    const error = new Error('Lost restart response');
    mutationFn.mockResolvedValueOnce(firstPage).mockRejectedValueOnce(error);
    const { result, onProgress, onSuccess, onError } = setup(
      useBatchRestateAsNewInvocations,
    );

    await act(async () => {
      await expect(result.current.mutateAsync(args)).rejects.toBe(error);
    });

    expect(mutationFn).toHaveBeenCalledTimes(2);
    expect(mutationFn).toHaveBeenLastCalledWith(
      expect.objectContaining({
        body: { ...args.body, pageSize: 2, after: firstPage.next },
      }),
      expect.anything(),
    );
    expect(onProgress.mock.calls).toEqual([[firstPage]]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
  });

  it('splits selected IDs at the filter limit, retains eligibility and finishes only once', async () => {
    const ids = Array.from({ length: 251 }, (_, i) => 'inv_' + i);
    const id = {
      field: 'id',
      type: 'STRING_LIST',
      operation: 'IN',
      value: ids,
      isActionImplicitFilter: true,
    } as const;
    const status = {
      field: 'status',
      type: 'STRING',
      operation: 'EQUALS',
      value: 'backing-off',
    } as const;
    const { result, onProgress } = setup();
    await act(async () =>
      result.current.mutate({
        id: 'selection',
        body: { filters: [id, status] },
      }),
    );
    expect(mutationFn.mock.calls.map(([{ body }]) => body)).toEqual([
      { filters: [{ ...id, value: ids.slice(0, 250) }, status], pageSize: 2 },
      { filters: [{ ...id, value: ids.slice(250) }, status], pageSize: 2 },
    ]);
    expect(onProgress.mock.calls).toEqual([
      [{ ...lastPage, hasMore: true }],
      [lastPage],
    ]);
  });

  it('stops after the in-flight page on close', async () => {
    const secondPage = Promise.withResolvers<BatchInvocationsResponse>();
    mutationFn
      .mockResolvedValueOnce(firstPage)
      .mockReturnValueOnce(secondPage.promise);
    const { result, onSuccess, onError, onProgress } = setup();

    await act(async () => result.current.mutate(args));
    expect(mutationFn).toHaveBeenCalledTimes(2);
    act(() => result.current.pause(args.id));
    act(() => result.current.cancel(args.id));
    expect(mutationFn.mock.calls[1]?.[0].signal.aborted).toBe(true);
    await act(async () => secondPage.resolve(firstPage));

    expect(mutationFn).toHaveBeenCalledTimes(2);
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(isCancelledError(onError.mock.calls[0]?.[0])).toBe(true);
  });

  it('finishes a running batch in the background after unmount', async () => {
    const secondPage = Promise.withResolvers<BatchInvocationsResponse>();
    mutationFn
      .mockResolvedValueOnce(firstPage)
      .mockReturnValueOnce(secondPage.promise);
    const { result, unmount, onSuccess, onError, onProgress } = setup();

    await act(async () => result.current.mutate(args));
    unmount();
    expect(mutationFn.mock.calls[1]?.[0].signal.aborted).toBe(false);
    await act(async () => secondPage.resolve(firstPage));

    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(mutationFn).toHaveBeenCalledTimes(3);
    expect(onProgress).toHaveBeenCalledTimes(3);
    expect(onSuccess.mock.calls[0]?.[0]).toMatchObject({
      successful: 5,
      hasMore: false,
    });
    expect(onError).not.toHaveBeenCalled();
  });

  it('aborts a pending selection before it can dispatch a write', async () => {
    const gate = Promise.withResolvers<void>();
    const write = vi.fn();
    mutationFn.mockImplementationOnce(async ({ signal }) => {
      await gate.promise;
      signal.throwIfAborted();
      write();
      return lastPage;
    });
    const { result, onError } = setup();
    await act(async () => result.current.mutate(args));
    act(() => result.current.pause(args.id));
    act(() => result.current.cancel(args.id));
    await act(async () => gate.resolve());
    expect(write).not.toHaveBeenCalled();
    expect(isCancelledError(onError.mock.calls[0]?.[0])).toBe(true);
  });

  it('splits and deduplicates selected IDs before sending any pages', async () => {
    const { result, onProgress } = setup();
    await act(async () =>
      result.current.mutate({
        id: args.id,
        body: { invocationIds: ['inv_1', 'inv_2', 'inv_1', 'inv_3'] },
      }),
    );
    expect(mutationFn.mock.calls.map(([{ body }]) => body)).toEqual([
      { invocationIds: ['inv_1', 'inv_2'], pageSize: 2 },
      { invocationIds: ['inv_3'], pageSize: 2 },
    ]);
    expect(onProgress.mock.calls).toEqual([
      [{ ...lastPage, hasMore: true }],
      [lastPage],
    ]);
  });

  it('wakes a paused runner on unmount without sending the next page', async () => {
    const page = Promise.withResolvers<BatchInvocationsResponse>();
    mutationFn.mockReturnValueOnce(page.promise);
    const { result, unmount, onSuccess, onError } = setup();

    await act(async () => result.current.mutate(args));
    act(() => result.current.pause(args.id));
    await act(async () => page.resolve(firstPage));
    expect(mutationFn).toHaveBeenCalledTimes(1);
    unmount();

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(mutationFn).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('keeps a dismissed final page separate from a new run with the same id', async () => {
    const oldPage = Promise.withResolvers<BatchInvocationsResponse>();
    mutationFn.mockReturnValueOnce(oldPage.promise);
    const { result, onSuccess, onProgress } = setup();

    await act(async () => result.current.mutate(args));
    act(() => result.current.pause(args.id));
    act(() => result.current.cancel(args.id));
    await act(async () => result.current.mutate(args));
    await act(async () => oldPage.resolve(lastPage));

    expect(result.current.isPaused(args.id)).toBe(false);
    expect(onProgress).toHaveBeenCalledOnce();
    expect(onSuccess).toHaveBeenCalledOnce();
  });

  it('continues once from the same cursor and reports both pages', async () => {
    const page = Promise.withResolvers<BatchInvocationsResponse>();
    mutationFn.mockReturnValueOnce(page.promise);
    const { result, onSuccess, onProgress } = setup();

    await act(async () => result.current.mutate(args));
    act(() => result.current.pause(args.id));
    expect(result.current.isPaused(args.id)).toBe(true);
    await act(async () => page.resolve(firstPage));
    expect(mutationFn).toHaveBeenCalledTimes(1);

    await act(async () => result.current.resume(args.id));

    expect(result.current.isPaused(args.id)).toBe(false);
    expect(mutationFn).toHaveBeenCalledTimes(2);
    expect(mutationFn).toHaveBeenLastCalledWith(
      expect.objectContaining({
        body: { ...args.body, pageSize: 2, after: firstPage.next },
      }),
      expect.anything(),
    );
    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(onSuccess.mock.calls[0]?.[0]).toMatchObject({
      successful: 3,
      failed: 0,
      hasMore: false,
    });
  });
});
