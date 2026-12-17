import {
  hashKey,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useHref, useLocation, useNavigationType } from 'react-router';

const RETAINED_PAGES = 4;
const RETAINED_LISTS = 20;
const RETURN_WINDOW_MS = 5 * 60_000;
const RESTORE_BUDGET_MS = 3_000;
const ROW_ATTRIBUTE = 'data-list-position-id';

interface Position {
  source: string;
  historyKey: string;
  query: string;
  sampledOverride: boolean | null;
  id: string;
  index: number;
  top: number;
  height: number;
  scrollY: number;
  pageCount: number;
  time: number;
}

const positions = new WeakMap<QueryClient, Map<string, Position>>();

function listPositions(client: QueryClient) {
  let saved = positions.get(client);
  if (!saved) {
    saved = new Map<string, Position>();
    positions.set(client, saved);
  }
  return saved;
}

export function useListOrigin() {
  const client = useQueryClient();
  const { pathname, search, key } = useLocation();
  const navigationType = useNavigationType();
  const [origin] = useState(() => {
    const saved = positions.get(client)?.get(pathname);
    if (
      !saved ||
      Date.now() - saved.time > RETURN_WINDOW_MS ||
      saved.source !== pathname + search ||
      (navigationType === 'POP' && saved.historyKey !== key)
    )
      return;
    return saved;
  });
  const pagesOnLeave = useCallback(
    (query: string) => {
      const position = positions.get(client)?.get(pathname);
      return position?.query === query
        ? Math.min(position.pageCount, RETAINED_PAGES)
        : 1;
    },
    [client, pathname],
  );
  return {
    origin: origin?.source === pathname + search ? origin : undefined,
    pagesOnLeave,
  };
}

type Row = { id: string };

function findRow(id: string) {
  return document.querySelector<HTMLElement>(
    `[${ROW_ATTRIBUTE}="${CSS.escape(id)}"]`,
  );
}

function getTriggerRow(target: Element) {
  const selector = '[' + ROW_ATTRIBUTE + ']';
  const row = target.closest(selector);
  if (row) return row;
  const triggerId = target
    .closest('[data-trigger][aria-labelledby]')
    ?.getAttribute('aria-labelledby');
  return triggerId
    ? document.getElementById(triggerId)?.closest(selector)
    : null;
}

function readAnchor(row?: Element | null) {
  const id = row?.getAttribute(ROW_ATTRIBUTE);
  if (!row || !id) return;
  const { top, height } = row.getBoundingClientRect();
  return { id, top, height, scrollY: window.scrollY };
}

export function useListPosition({
  queryKey,
  sampledOverride,
  tableItems,
  pages,
  waiting,
  isRefreshing = false,
  failed,
  hasNextPage,
  fetchNextPage,
}: {
  queryKey: readonly unknown[];
  sampledOverride: boolean | null;
  tableItems: Row[];
  pages: ({ rows: Row[] } | undefined)[] | undefined;
  waiting: boolean;
  isRefreshing?: boolean;
  failed: boolean;
  hasNextPage: boolean;
  fetchNextPage: (options: { cancelRefetch: false }) => Promise<unknown>;
}) {
  const client = useQueryClient();
  const { pathname, search, key } = useLocation();
  const listPath = useHref(pathname);
  const query = hashKey(queryKey);
  const { origin } = useListOrigin();
  const pending = useRef(origin);
  const [restoreDeadline] = useState(() => Date.now() + RESTORE_BUDGET_MS);
  const activated = useRef<ReturnType<typeof readAnchor>>(undefined);

  useLayoutEffect(() => {
    positions.get(client)?.delete(pathname);
    const capture = (event: Event) => {
      pending.current = undefined;
      const activates =
        event.type === 'click' ||
        event.type === 'pointerdown' ||
        (event instanceof KeyboardEvent && event.key === 'Enter');
      activated.current =
        activates && event.target instanceof Element
          ? readAnchor(getTriggerRow(event.target))
          : undefined;
    };
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'click'];
    for (const event of events)
      window.addEventListener(event, capture, { capture: true, passive: true });
    return () => {
      for (const event of events)
        window.removeEventListener(event, capture, true);
    };
  }, [client, pathname]);

  useLayoutEffect(
    () => () => {
      const destination = window.location.pathname;
      if (destination === listPath || !pages?.length) return;
      const anchor =
        activated.current ??
        (destination.startsWith(listPath + '/')
          ? readAnchor(findRow(destination.slice(listPath.length + 1)))
          : undefined);
      if (!anchor) return;
      const { id } = anchor;
      const index = tableItems.findIndex((item) => item.id === id);
      const page = pages.findIndex((batch) =>
        batch?.rows.some((item) => item.id === id),
      );
      if (index < 0 || page < 0) return;
      const saved = listPositions(client);
      if (saved.size >= RETAINED_LISTS)
        saved.delete(saved.keys().next().value!);
      saved.set(pathname, {
        source: pathname + search,
        historyKey: key,
        query,
        sampledOverride,
        ...anchor,
        index,
        pageCount: page + 1,
        time: Date.now(),
      });
    },
    [
      client,
      key,
      listPath,
      pages,
      pathname,
      query,
      sampledOverride,
      search,
      tableItems,
    ],
  );

  useLayoutEffect(() => {
    const saved = pending.current;
    if (!saved || (waiting && !failed && !isRefreshing)) return;
    if (failed || saved.query !== query || saved.source !== pathname + search) {
      pending.current = undefined;
      return;
    }
    const index = tableItems.findIndex((item) => item.id === saved.id);
    if (index < 0 && isRefreshing) return;
    if (index < 0 && hasNextPage && (pages?.length ?? 0) <= saved.pageCount) {
      if (Date.now() < restoreDeadline) {
        void fetchNextPage({ cancelRefetch: false });
      } else {
        pending.current = undefined;
      }
      return;
    }
    const target =
      index < 0 ? Math.min(saved.index, tableItems.length - 1) : index;
    const item = tableItems[target];
    if (!item) {
      pending.current = undefined;
      return;
    }
    let frame: number;
    let attempts = 0;
    let stableFrames = 0;
    const restore = () => {
      if (!pending.current) return;
      if (
        window.getSelection()?.isCollapsed === false ||
        document.querySelector('[role=menu], [role=dialog]')
      ) {
        pending.current = undefined;
        return;
      }
      const row = findRow(item.id);
      if (row) {
        const shift = row.getBoundingClientRect().top - saved.top;
        if (Math.abs(shift) > 0.5) {
          stableFrames = 0;
          window.scrollBy({ top: shift, behavior: 'instant' });
        } else {
          stableFrames++;
        }
      } else {
        stableFrames = 0;
        window.scrollTo({
          top: saved.scrollY + (target - saved.index) * saved.height,
          behavior: 'instant',
        });
      }
      if (++attempts < 8 && stableFrames < 2)
        frame = requestAnimationFrame(restore);
      else if (!isRefreshing) pending.current = undefined;
    };
    frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [
    failed,
    fetchNextPage,
    hasNextPage,
    isRefreshing,
    pages,
    pathname,
    query,
    restoreDeadline,
    search,
    tableItems,
    waiting,
  ]);
}
