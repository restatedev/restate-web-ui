import { act, cleanup, renderHook } from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  hashKey,
} from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  useInvocationListOrigin,
  useInvocationListPosition,
} from './useInvocationListPosition';

const list = '/invocations?sort_order=DESC';
const key = ['list', { scope: 'acme', sort: 'desc' }];
const scrollBy = vi.fn();
const fetchNextPage = vi.fn();
const ids = ['one', 'two', 'three', 'four', 'five'];

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient();
  vi.useFakeTimers();
  vi.stubGlobal('scrollBy', scrollBy);
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  window.history.replaceState(null, '', list);
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  document
    .querySelectorAll('[data-invocation-list-id]')
    .forEach((row) => row.remove());
  client.clear();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function mount({
  queryKey = key,
  source = list,
  items = ids,
  hasNextPage = false,
} = {}) {
  const tableItems = items.map((id) => ({ id }));
  const pages = tableItems.map((row) => ({ rows: [row] }));
  return renderHook(
    () => {
      const { origin, pagesOnLeave } = useInvocationListOrigin();
      useInvocationListPosition({
        origin,
        queryKey,
        sampledOverride: false,
        tableItems,
        pages,
        waiting: false,
        failed: false,
        hasNextPage,
        fetchNextPage,
      });
      return { origin, pagesOnLeave };
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[source]}>{children}</MemoryRouter>
        </QueryClientProvider>
      ),
    },
  );
}

function showRow(id: string, top: number) {
  const row = document.createElement('div');
  row.setAttribute('data-invocation-list-id', id);
  vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({
    top,
    height: 43,
  } as DOMRect);
  document.body.append(row);
  return row;
}

function leaveList() {
  const listView = mount();
  const row = showRow('five', 360);
  window.history.replaceState(null, '', '/invocations/five');
  listView.unmount();
  row.remove();
  window.history.replaceState(null, '', list);
  return listView.result.current;
}

it('bounds cached pages and returns to a moved ID at its previous viewport offset', () => {
  const { pagesOnLeave } = leaveList();
  expect(pagesOnLeave(hashKey(key))).toBe(4);
  expect(pagesOnLeave(hashKey(['other']))).toBe(1);
  showRow('five', 403);
  const { result } = mount({ items: ['new', ...ids] });
  expect(result.current.origin?.sampledOverride).toBe(false);
  act(() => vi.advanceTimersByTime(40));
  expect(scrollBy).toHaveBeenCalledWith({ top: 43, behavior: 'instant' });
});

it('requests missing pages up to the saved page', () => {
  leaveList();
  mount({ items: ids.slice(0, 4), hasNextPage: true });
  expect(fetchNextPage).toHaveBeenCalledWith({ cancelRefetch: false });
});

it('uses a nearby row when the selected invocation disappeared', () => {
  leaveList();
  showRow('four', 317);
  mount({ items: ids.slice(0, 4) });
  act(() => vi.advanceTimersByTime(40));
  expect(scrollBy).toHaveBeenCalledWith({ top: -43, behavior: 'instant' });
});

it.each(['scope', 'sort', 'scroll', 'expired'])(
  'skips restoration after a change in %s',
  (change) => {
    leaveList();
    showRow('five', 500);
    if (change === 'expired') vi.advanceTimersByTime(6 * 60_000);
    mount({
      queryKey:
        change === 'scope' ? ['list', { scope: 'other', sort: 'desc' }] : key,
      source: change === 'sort' ? '/invocations?sort_order=ASC' : list,
    });
    if (change === 'scroll') window.dispatchEvent(new WheelEvent('wheel'));
    act(() => vi.advanceTimersByTime(40));
    expect(scrollBy).not.toHaveBeenCalled();
    expect(fetchNextPage).not.toHaveBeenCalled();
  },
);
