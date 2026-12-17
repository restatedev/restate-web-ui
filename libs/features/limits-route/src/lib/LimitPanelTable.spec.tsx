import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Cell } from '@restate/ui-table';
import { LimitPanelTable } from './LimitPanelTable';

const intersect = new Map<Element, IntersectionObserverCallback>();
const fetchNextPage = vi.fn();
const sort = vi.fn();
const client = new QueryClient();

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: IntersectionObserverCallback) {}
      observe(element: Element) {
        intersect.set(element, this.callback);
      }
      unobserve(element: Element) {
        intersect.delete(element);
      }
      disconnect() {
        for (const [el, cb] of intersect)
          if (cb === this.callback) intersect.delete(el);
      }
    },
  );
  vi.stubGlobal('CSS', { ...globalThis.CSS, escape: (id: string) => id });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(900);
});

afterEach(() => {
  cleanup();
  intersect.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const firstPage = { rows: [{ id: 'vq_1' }, { id: 'vq_2' }], limit: 2 };
const pagination = {
  queryKey: ['queues'],
  isPending: false,
  data: { hasMore: true },
  error: null,
  hasNextPage: true,
  isFetching: false,
  isFetchingNextPage: false,
  nextPageError: null as Error | null,
  fetchNextPage,
};

function view(changes: Partial<typeof pagination> = {}, pages = [firstPage]) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <LimitPanelTable
          aria-label="VQueues"
          label="VQueues"
          columns={[{ id: 'id', name: 'ID', isRowHeader: true }]}
          pages={pages}
          pagination={{ ...pagination, ...changes }}
          rowHref={(row) => '/queues/' + row.id}
          rowClassName=""
          renderCell={(row) => <Cell>{row.id}</Cell>}
          onSortForPagination={sort}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function showNextBanner() {
  const banner = document.querySelector('[data-batch-banner=next]');
  if (!banner) throw new Error('Missing continuation banner');
  const callback = intersect.get(banner);
  act(() =>
    callback?.(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    ),
  );
}

it('loads on intersection, stops on failure and retries only on request', async () => {
  const { rerender } = render(view());
  await waitFor(() =>
    expect(document.querySelector('[data-batch-banner=next]')).toBeTruthy(),
  );
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  showNextBanner();
  expect(fetchNextPage).toHaveBeenCalledWith({ cancelRefetch: false });
  rerender(view({ isFetchingNextPage: true }));
  showNextBanner();
  rerender(view({ nextPageError: new Error('Offline') }));
  showNextBanner();
  expect(fetchNextPage).toHaveBeenCalledTimes(1);
  expect(screen.getByText('vq_1')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(fetchNextPage).toHaveBeenCalledTimes(2);
  rerender(
    view({ hasNextPage: false, data: { hasMore: false } }, [
      firstPage,
      { limit: 2, rows: [{ id: 'vq_2' }, { id: 'vq_3' }] },
    ]),
  );
  expect(screen.getByText('Rows 3–3')).toBeTruthy();
  expect(screen.getByText('End of the list')).toBeTruthy();
  expect(screen.getAllByText('vq_2')).toHaveLength(1);
  expect(document.querySelector('[data-batch-banner=next]')).toBeNull();
});

it('offers a stable sort only when the server has more rows without a cursor', () => {
  render(view({ hasNextPage: false }));
  expect(document.querySelector('[data-batch-banner=next]')).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Sort by VQueue ID to load more' }),
  );
  expect(sort).toHaveBeenCalledOnce();
  expect(fetchNextPage).not.toHaveBeenCalled();
});
