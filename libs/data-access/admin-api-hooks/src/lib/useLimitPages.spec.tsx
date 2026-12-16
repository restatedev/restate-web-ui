import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import {
  useListLimitRules,
  useListUserLimits,
  useListVqueues,
  useListWorkflowRuns,
} from './hooks';

const fetchPage = vi.hoisted(() => vi.fn());

vi.mock('@restate/data-access-admin-api', () => ({
  useAPIStatus: () => true,
  useAdminBaseUrl: () => 'http://localhost:9070',
  adminApi: (
    _type: string,
    path: string,
    method: string,
    { body }: { body: unknown },
  ) => ({
    queryKey: [path, { method, body }],
    meta: { path, method },
    queryFn: () => fetchPage(body),
  }),
}));

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient();
  fetchPage.mockReset();
});
afterEach(() => {
  cleanup();
  client.clear();
});

function wrapper({ children }: PropsWithChildren) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

it('keeps the paged rule list separate from filter options and refreshes from the start', async () => {
  const request = {
    limit: 1,
    sort: { field: 'pattern', order: 'ASC' },
  } as const;
  const first = { rules: [{ pattern: 'a' }], hasMore: true, next: 'a' };
  fetchPage.mockImplementation(({ after }) =>
    after ? { rules: [{ pattern: 'b' }], hasMore: false } : first,
  );
  const { result } = renderHook(
    () => ({
      list: useListLimitRules(request, { paginated: true }),
      options: useListLimitRules(request),
    }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.list.hasNextPage).toBe(true));
  expect(result.current.options.hasNextPage).toBe(false);
  await act(async () => {
    await result.current.list.fetchNextPage();
  });
  await waitFor(() =>
    expect(result.current.list.data?.rules.map((rule) => rule.pattern)).toEqual(
      ['a', 'b'],
    ),
  );
  expect(fetchPage).toHaveBeenLastCalledWith({ ...request, after: 'a' });
  expect(result.current.list.hasNextPage).toBe(false);
  expect(result.current.options.data).toEqual(first);
  expect(
    client.getQueryCache().find({ queryKey: result.current.list.queryKey })
      ?.meta,
  ).toMatchObject({ path: '/query/limits/rules', method: 'post' });
  await act(async () => {
    await result.current.list.refetch();
  });
  await waitFor(() => expect(result.current.list.data).toEqual(first));
  expect(fetchPage).toHaveBeenLastCalledWith(request);
});

it('preserves the first VQueue page when a continuation fails and retries the same cursor', async () => {
  const first = { vqueues: [{ id: 'vq_1' }], hasMore: true, next: 'vq_1' };
  fetchPage
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new Error('Retry later'))
    .mockResolvedValueOnce({
      vqueues: [{ id: 'vq_1' }, { id: 'vq_2' }],
      hasMore: false,
    });
  const request = { limit: 2, sort: { field: 'id', order: 'DESC' } } as const;
  const { result } = renderHook(
    () => useListVqueues(request, { paginated: true }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  await act(async () => {
    await result.current.fetchNextPage();
  });
  await waitFor(() =>
    expect(result.current.nextPageError?.message).toBe('Retry later'),
  );
  expect(result.current.error).toBeNull();
  expect(result.current.data).toEqual(first);
  await act(async () => {
    await result.current.fetchNextPage();
  });
  await waitFor(() =>
    expect(result.current.data?.vqueues.map((q) => q.id)).toEqual([
      'vq_1',
      'vq_2',
    ]),
  );
  expect(result.current.pages?.[1]?.fetchedAt).toEqual(expect.any(Number));
  expect(fetchPage.mock.calls.slice(1)).toEqual([
    [{ ...request, after: 'vq_1' }],
    [{ ...request, after: 'vq_1' }],
  ]);
});

it('keeps the selected rule and nullable counter key for the next page, and resets after changing the rule', async () => {
  const counter = { scope: 'one', l1: null, l2: null, level: 'Scope' };
  const second = { ...counter, l1: 'alpha', level: 'Level1' };
  fetchPage
    .mockResolvedValueOnce({ limits: [counter], hasMore: true, next: counter })
    .mockResolvedValueOnce({ limits: [second], hasMore: false })
    .mockResolvedValueOnce({ limits: [], hasMore: false });
  const { result, rerender } = renderHook(
    (rulePattern: string) =>
      useListUserLimits(
        { sort: { field: 'counter', order: 'ASC' }, rulePattern },
        { paginated: true },
      ),
    { wrapper, initialProps: 'one' },
  );
  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  await act(async () => {
    await result.current.fetchNextPage();
  });
  await waitFor(() =>
    expect(result.current.data?.limits).toEqual([counter, second]),
  );
  expect(fetchPage).toHaveBeenLastCalledWith({
    sort: { field: 'counter', order: 'ASC' },
    rulePattern: 'one',
    after: counter,
  });
  rerender('another');
  await waitFor(() => expect(result.current.data?.limits).toEqual([]));
  expect(fetchPage).toHaveBeenLastCalledWith({
    sort: { field: 'counter', order: 'ASC' },
    rulePattern: 'another',
  });
});

it('stops automatic loading when the continuation cursor does not advance', async () => {
  const page = { vqueues: [{ id: 'vq_1' }], hasMore: true, next: 'vq_1' };
  fetchPage.mockResolvedValue(page);
  const { result } = renderHook(
    () =>
      useListVqueues(
        { limit: 1, sort: { field: 'id', order: 'ASC' } },
        { paginated: true },
      ),
    { wrapper },
  );
  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  await act(async () => {
    await result.current.fetchNextPage();
  });
  await waitFor(() =>
    expect(result.current.nextPageError?.message).toContain('same cursor'),
  );
  expect(result.current.pages).toHaveLength(1);

  expect(fetchPage).toHaveBeenCalledTimes(2);
});

it('keeps the previous workflow runs when a cursor repeats', async () => {
  const next = { id: 'run-1', createdAt: '2026-12-01T10:00:00Z' };
  const page = { rows: [{ id: 'run-1' }], limit: 1, truncated: true, next };
  fetchPage.mockResolvedValueOnce(page).mockResolvedValueOnce({
    rows: [],
    next: { createdAt: next.createdAt, id: next.id },
  });
  const { result } = renderHook(
    () => useListWorkflowRuns('acme.Order', { order: 'DESC' }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  await act(async () => {
    await result.current.fetchNextPage();
  });
  await waitFor(() => expect(result.current.isFetchNextPageError).toBe(true));
  expect(result.current.error?.message).toContain('same cursor');
  expect(result.current.data?.pages).toHaveLength(1);
  expect(result.current.data?.pages[0]).toMatchObject(page);
  expect(fetchPage).toHaveBeenCalledTimes(2);
});
