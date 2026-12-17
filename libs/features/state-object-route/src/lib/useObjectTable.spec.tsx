import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { MemoryRouter } from 'react-router';
import { type ObjectTableList, useObjectTable } from './useObjectTable';

const { previews } = vi.hoisted(() => ({
  previews: {
    pages: [] as { key: string }[][],
    states: new Map<string, { status: 'loading' | 'empty' | 'unknown' }>(),
    refetch: vi.fn(),
  },
}));

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  isServiceStateQuery: () => true,
}));
vi.mock('./useStatePreviews', () => ({
  useStatePreviews: (pages: { key: string }[][]) => {
    previews.pages = pages;
    return {
      states: previews.states,
      isFetching: false,
      refetch: previews.refetch,
    };
  },
}));

const row = (key: string, name = key) => ({
  id: `acme.Cart/${key}`,
  service: 'acme.Cart',
  key,
  name,
});
const page = (...rows: ReturnType<typeof row>[]) => ({
  rows,
  limit: rows.length || 250,
});

function list(overrides: Partial<ObjectTableList> = {}): ObjectTableList {
  return {
    queryKey: ['objects'],
    data: {},
    dataUpdatedAt: 1,
    error: null,
    isPending: false,
    isFetching: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    hasNextPage: false,
    fetchNextPage: vi.fn(() => Promise.resolve()),
    refetch: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

function renderTable(
  source: ObjectTableList,
  initialProps: ReturnType<typeof page>[],
) {
  const client = new QueryClient();
  return renderHook((pages) => useObjectTable(source, pages), {
    initialProps,
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    ),
  });
}

function render(source: ObjectTableList, pages: ReturnType<typeof page>[]) {
  return renderTable(source, pages).result.current;
}

describe('useObjectTable', () => {
  beforeEach(() => {
    previews.refetch.mockClear();
    previews.states = new Map();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  });

  it('shows an object once, as it was on the page where it came first', () => {
    const result = render(list({ hasNextPage: true }), [
      page(row('a', 'first'), row('b')),
      page(row('c'), row('a', 'second')),
    ]);

    expect(result.rows.map(({ name }) => name)).toEqual(['first', 'b', 'c']);
    expect(result.bannerIds).toHaveLength(2);
    expect(previews.pages.map((rows) => rows.length)).toEqual([2, 2]);
  });

  it('refreshes the list, the previews and the open state together', async () => {
    const source = list();
    const result = render(source, [page(row('a')), page(row('b'))]);

    await act(() => result.refetch());

    expect(source.refetch).toHaveBeenCalledOnce();
    expect(previews.refetch).toHaveBeenCalledOnce();
    expect(window.scrollTo).toHaveBeenCalledWith({
      top: 0,
      behavior: 'instant',
    });
  });

  it('keeps a row as it is when a refresh brings the same object again', () => {
    previews.states = new Map([['acme.Cart/a', { status: 'unknown' }]]);
    const { result, rerender } = renderTable(list(), [page(row('a'))]);
    const [first] = result.current.rows;

    previews.states = new Map([
      ['acme.Cart/new', { status: 'loading' }],
      ['acme.Cart/a', { status: 'loading' }],
    ]);
    rerender([page(row('new'), row('a'))]);

    expect(result.current.rows[0]?.state).toEqual({ status: 'loading' });
    expect(result.current.rows[1]).toBe(first);

    previews.states = new Map([['acme.Cart/a', { status: 'empty' }]]);
    rerender([page(row('new'), row('a'))]);

    expect(result.current.rows[1]?.state).toEqual({ status: 'empty' });
  });

  it('keeps the rows and reports the error when a refresh fails', () => {
    const error = new Error('unavailable');

    const failedRefresh = render(list({ error }), [page(row('a'))]);
    expect(failedRefresh.rows).toHaveLength(1);
    expect(failedRefresh.error).toBeNull();
    expect(failedRefresh.refresh.error).toBe(error);

    const failedLoad = render(list({ error, data: undefined }), []);
    expect(failedLoad.error).toBe(error);
    expect(failedLoad.refresh.error).toBeNull();
  });

  it('leaves a failed next page to the end of the table', () => {
    const error = new Error('unavailable');
    const result = render(
      list({ error, hasNextPage: true, isFetchNextPageError: true }),
      [page(row('a'))],
    );

    expect(result.error).toBeNull();
    expect(result.refresh.error).toBeNull();
    expect(result.loadMoreState).toMatchObject({ isAvailable: true, error });
  });
});
