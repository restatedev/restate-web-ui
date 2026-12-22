import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { RestateError } from '@restate/util-errors';
import { useInvocationPageData } from './useInvocationPageData';

const { fetchInvocation } = vi.hoisted(() => ({
  fetchInvocation: vi.fn<(id: string) => Promise<{ id: string }>>(),
}));

vi.mock('@restate/data-access-admin-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/data-access-admin-api')>()),
  useAPIStatus: () => true,
  useAdminBaseUrl: () => 'http://localhost:9070',
  adminApi: (
    _type: string,
    path: string,
    _method: string,
    { parameters }: { parameters: { path: { invocationId: string } } },
  ) => ({
    queryKey: [path, parameters.path.invocationId],
    queryFn: () => fetchInvocation(parameters.path.invocationId),
  }),
}));

const failure = (status: number) =>
  new RestateError('Request failed', undefined, false, undefined, status);

describe('useInvocationPageData', () => {
  let client: QueryClient;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchInvocation.mockReset();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(() => {
    cleanup();
    client.clear();
    vi.useRealTimers();
  });

  function render() {
    return renderHook(({ id }) => useInvocationPageData(id), {
      initialProps: { id: 'inv_1' },
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
  }

  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('loads the invocation again after the first request failed', async () => {
    fetchInvocation.mockRejectedValueOnce(failure(500));
    fetchInvocation.mockResolvedValue({ id: 'inv_1' });
    const { result } = render();

    await wait(100);
    expect(result.current.loadError).toMatchObject({ status: 500 });

    await wait(10_000);
    expect(result.current.data).toEqual({ id: 'inv_1' });
    expect(result.current.loadError).toBeNull();

    await wait(60_000);
    expect(fetchInvocation).toHaveBeenCalledTimes(2);
  });

  it('keeps showing the error while it tries again', async () => {
    fetchInvocation.mockRejectedValueOnce(failure(500));
    fetchInvocation.mockReturnValue(new Promise(() => undefined));
    const { result } = render();

    await wait(10_100);
    expect(fetchInvocation).toHaveBeenCalledTimes(2);
    expect(result.current.isPending).toBe(true);
    expect(result.current.loadError).toMatchObject({ status: 500 });
  });

  it("doesn't show the error of the previous invocation", async () => {
    fetchInvocation.mockRejectedValueOnce(failure(500));
    fetchInvocation.mockReturnValue(new Promise(() => undefined));
    const { result, rerender } = render();
    await wait(100);

    rerender({ id: 'inv_2' });
    expect(result.current.loadError).toBeNull();
  });

  it("doesn't show another invocation's error on the way back", async () => {
    fetchInvocation.mockRejectedValueOnce(failure(500));
    fetchInvocation.mockRejectedValueOnce(failure(503));
    fetchInvocation.mockReturnValue(new Promise(() => undefined));
    const { result, rerender } = render();
    await wait(100);
    rerender({ id: 'inv_2' });
    await wait(100);
    expect(result.current.loadError).toMatchObject({ status: 503 });

    rerender({ id: 'inv_1' });
    await wait(100);
    expect(fetchInvocation).toHaveBeenCalledTimes(3);
    expect(result.current.loadError).toBeNull();
  });

  it("doesn't ask again for an invocation that doesn't exist", async () => {
    fetchInvocation.mockRejectedValue(failure(404));
    render();

    await wait(60_000);
    expect(fetchInvocation).toHaveBeenCalledTimes(1);
  });
});
