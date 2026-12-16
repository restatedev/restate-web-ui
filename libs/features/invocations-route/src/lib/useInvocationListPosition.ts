import {
  hashKey,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useHref, useLocation, useNavigationType } from 'react-router';

const RETAINED_PAGES = 4;
const RETURN_WINDOW_MS = 5 * 60_000;
const ROW_ATTRIBUTE = 'data-invocation-list-id';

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

const positions = new WeakMap<QueryClient, Position>();

export function useInvocationListOrigin() {
  const client = useQueryClient();
  const { pathname, search, key } = useLocation();
  const navigationType = useNavigationType();
  const [origin] = useState(() => {
    const saved = positions.get(client);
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
      const position = positions.get(client);
      return position?.query === query
        ? Math.min(position.pageCount, RETAINED_PAGES)
        : 1;
    },
    [client],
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

export function useInvocationListPosition({
  origin,
  queryKey,
  sampledOverride,
  tableItems,
  pages,
  waiting,
  failed,
  hasNextPage,
  fetchNextPage,
}: {
  origin?: Position;
  queryKey: readonly unknown[];
  sampledOverride: boolean | null;
  tableItems: Row[];
  pages: ({ rows: Row[] } | undefined)[] | undefined;
  waiting: boolean;
  failed: boolean;
  hasNextPage: boolean;
  fetchNextPage: (options: { cancelRefetch: false }) => Promise<unknown>;
}) {
  const client = useQueryClient();
  const { pathname, search, key } = useLocation();
  const listPath = useHref(pathname);
  const query = hashKey(queryKey);
  const pending = useRef(origin);

  useLayoutEffect(() => {
    positions.delete(client);
    if (!origin) return;
    const stop = () => {
      pending.current = undefined;
    };
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    for (const event of events)
      window.addEventListener(event, stop, { capture: true, passive: true });
    return () => {
      for (const event of events) window.removeEventListener(event, stop, true);
    };
  }, [client, origin]);

  useLayoutEffect(
    () => () => {
      const destination = window.location.pathname;
      if (!destination.startsWith(listPath + '/') || !pages?.length) return;
      const id = destination.slice(listPath.length + 1);
      const row = findRow(id);
      if (!row) return;
      const index = tableItems.findIndex((item) => item.id === id);
      const page = pages.findIndex((batch) =>
        batch?.rows.some((item) => item.id === id),
      );
      if (index < 0 || page < 0) return;
      const { top, height } = row.getBoundingClientRect();
      positions.set(client, {
        source: pathname + search,
        historyKey: key,
        query,
        sampledOverride,
        id,
        index,
        top,
        height,
        scrollY: window.scrollY,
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
    if (!saved || waiting) return;
    if (failed || saved.query !== query || saved.source !== pathname + search) {
      pending.current = undefined;
      return;
    }
    const index = tableItems.findIndex((item) => item.id === saved.id);
    if (index < 0 && hasNextPage && (pages?.length ?? 0) < saved.pageCount) {
      void fetchNextPage({ cancelRefetch: false });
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
        if (Math.abs(shift) > 0.5)
          window.scrollBy({ top: shift, behavior: 'instant' });
        pending.current = undefined;
        return;
      }
      window.scrollTo({
        top: saved.scrollY + (target - saved.index) * saved.height,
        behavior: 'instant',
      });
      if (++attempts < 8) frame = requestAnimationFrame(restore);
      else pending.current = undefined;
    };
    frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [
    failed,
    fetchNextPage,
    hasNextPage,
    pages,
    pathname,
    query,
    search,
    tableItems,
    waiting,
  ]);
}
