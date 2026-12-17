import { act, cleanup, renderHook } from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  hashKey,
} from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { MemoryRouter, Navigate, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useListOrigin, useListPosition } from './useListPosition';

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
  vi.stubGlobal('CSS', { escape: (id: string) => id.replaceAll('"', '\\"') });
  window.history.replaceState(null, '', list);
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  document
    .querySelectorAll('[data-list-position-id]')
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
  header = false,
  failed = false,
  isRefreshing = false,
} = {}) {
  const tableItems = items.map((id) => ({ id }));
  const pages = tableItems.map((row) => ({ rows: [row] }));
  return renderHook(
    (props: { isRefreshing: boolean }) => {
      const { origin, pagesOnLeave } = useListOrigin();
      useListPosition({
        queryKey,
        sampledOverride: false,
        tableItems,
        pages,
        waiting: props.isRefreshing,
        isRefreshing: props.isRefreshing,
        failed,
        hasNextPage,
        fetchNextPage,
      });
      return { origin, pagesOnLeave };
    },
    {
      initialProps: { isRefreshing },
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[header ? '/detail' : source]}>
            <Routes>
              <Route path="/detail" element={<Navigate to={source} />} />
              <Route path="*" element={children} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      ),
    },
  );
}

function showRow(id: string, top: number) {
  const row = document.createElement('div');
  row.setAttribute('data-list-position-id', id);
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

it('corrects a late offset change while the table settles', () => {
  leaveList();
  const row = showRow('five', 360);
  vi.mocked(row.getBoundingClientRect)
    .mockReturnValueOnce({ top: 360 } as DOMRect)
    .mockReturnValueOnce({ top: 349 } as DOMRect);
  mount();
  act(() => vi.advanceTimersByTime(96));
  expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
    top: -11,
    behavior: 'instant',
  });
});

it('returns to the row before a refresh ends and again after it', () => {
  leaveList();
  const row = showRow('five', 500);
  vi.spyOn(row, 'getBoundingClientRect')
    .mockReturnValueOnce({ top: 500 } as DOMRect)
    .mockReturnValue({ top: 360 } as DOMRect);
  const { rerender } = mount({ isRefreshing: true });
  act(() => vi.advanceTimersByTime(200));
  expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
    top: 140,
    behavior: 'instant',
  });

  vi.mocked(row.getBoundingClientRect)
    .mockReturnValueOnce({ top: 403 } as DOMRect)
    .mockReturnValue({ top: 360 } as DOMRect);
  rerender({ isRefreshing: false });
  act(() => vi.advanceTimersByTime(200));
  expect(scrollBy).toHaveBeenCalledTimes(2);
  expect(scrollBy).toHaveBeenLastCalledWith({ top: 43, behavior: 'instant' });
});

it('waits for the refresh when the row is not in the kept rows', () => {
  leaveList();
  const { rerender } = mount({
    items: ids.slice(0, 2),
    hasNextPage: true,
    isRefreshing: true,
  });
  expect(fetchNextPage).not.toHaveBeenCalled();
  rerender({ isRefreshing: false });
  expect(fetchNextPage).toHaveBeenCalledOnce();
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

it.each([
  [
    '/workflows?service=acme.Cart&sort_order=ASC',
    '/workflows/acme.Cart/cart.1?scope=eu',
    '["cart.1","eu"]',
  ],
  ['/services/acme.Cart?tab=invocations', '/invocations/inv_1', 'inv_1'],
  [
    '/flow-control/rules?sort=pattern:ascending',
    '/flow-control/counters?rule=eu',
    'rule:eu',
  ],
  [
    '/tenants/acme/invocations?service=acme.Cart',
    '/tenants/acme/invocations/inv_1',
    'inv_1',
  ],
])(
  'returns from a detail or related list to the activated row in %s',
  (source, destination, id) => {
    const items = ['other', id];
    window.history.replaceState(null, '', source);
    const view = mount({ source, items });
    const row = showRow(id, 260);
    const link = document.createElement('span');
    row.appendChild(link);
    link.click();
    vi.mocked(row.getBoundingClientRect).mockReturnValue({
      top: 249,
      height: 43,
    } as DOMRect);
    window.history.replaceState(null, '', destination);
    view.unmount();
    row.remove();
    window.history.replaceState(null, '', source);
    showRow(id, 350);
    mount({ source, items, header: true });
    act(() => vi.advanceTimersByTime(40));
    expect(scrollBy).toHaveBeenCalledWith({ top: 90, behavior: 'instant' });
  },
);

it('restores a service row opened through its portalled status popover', () => {
  const source = '/services/acme.Cart?tab=invocations';
  window.history.replaceState(null, '', source);
  const view = mount({ source });
  const row = showRow('five', 260);
  const trigger = document.createElement('button');
  trigger.id = 'status';
  row.appendChild(trigger);
  const popover = document.createElement('div');
  popover.dataset.trigger = 'DialogTrigger';
  popover.setAttribute('aria-labelledby', trigger.id);
  const link = document.createElement('a');
  popover.appendChild(link);
  document.body.appendChild(popover);
  trigger.click();
  link.click();
  popover.remove();
  window.history.replaceState(null, '', '/invocations/five#command-3');
  view.unmount();
  row.remove();
  window.history.replaceState(null, '', source);
  showRow('five', 350);
  mount({ source });
  act(() => vi.advanceTimersByTime(40));
  expect(scrollBy).toHaveBeenCalledWith({ top: 90, behavior: 'instant' });
});

it('checks the following batch when new rows pushed the anchor past a boundary', () => {
  leaveList();
  mount({ items: ['new', ...ids.slice(0, 4)], hasNextPage: true });
  expect(fetchNextPage).toHaveBeenCalledWith({ cancelRefetch: false });
});

it('does not continue loading after an error on return', () => {
  leaveList();
  mount({ items: ids.slice(0, 2), hasNextPage: true, failed: true });
  expect(fetchNextPage).not.toHaveBeenCalled();
});

it('stays at the top instead of loading more pages once the list took too long', () => {
  leaveList();
  const { rerender } = mount({ items: ids.slice(0, 2), hasNextPage: true });
  expect(fetchNextPage).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(3_000);
  rerender({ isRefreshing: false });
  act(() => vi.advanceTimersByTime(40));
  expect(fetchNextPage).toHaveBeenCalledOnce();
  expect(scrollBy).not.toHaveBeenCalled();
});
