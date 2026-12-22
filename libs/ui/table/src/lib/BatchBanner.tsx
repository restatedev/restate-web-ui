import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Spinner } from '@restate/ui-loading';
import { Cell } from './Row';
import { useListPosition } from './useListPosition';
import { RelativeDate } from '@restate/ui-tooltip';
import { formatNumber } from '@restate/util-intl';
import { useCallback, useEffect, useMemo, useRef } from 'react';

export type LoadMoreState =
  | {
      isAvailable: true;
      isLoading: boolean;
      isBusy: boolean;
      isPaused: boolean;
      error?: Error | null;
    }
  | { isAvailable: false; reason: string };

type BatchBanner =
  | { kind: 'loaded'; first: number; last: number; loadedAt?: number }
  | {
      kind: 'next';
      first: number;
      last: number;
      isLoading: boolean;
      isPaused: boolean;
      canLoad: boolean;
      error?: Error | null;
    }
  | { kind: 'unavailable'; shown: number; reason: string }
  | { kind: 'end'; shown: number };

export type BatchBannerRow = { id: string; batchBanner: BatchBanner };

export function isBatchBannerRow<T extends object>(
  row: T | BatchBannerRow,
): row is BatchBannerRow {
  return 'batchBanner' in row;
}

type BatchPage<T> = { rows: T[]; limit: number; fetchedAt?: number };

export function useBatchTable<T extends { id: string }>({
  pages,
  hasNextPage,
  isFetching,
  isFetchingNextPage,
  isFetchNextPageError,
  error,
  fetchNextPage,
  unavailableReason,
  queryKey,
  sampledOverride = null,
  isPending,
}: {
  queryKey: readonly unknown[];
  sampledOverride?: boolean | null;
  isPending?: boolean;
  pages: (BatchPage<T> | undefined)[] | undefined;
  hasNextPage: boolean;
  isFetching: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  error: Error | null;
  fetchNextPage: (options: { cancelRefetch: false }) => Promise<unknown>;
  unavailableReason?: string;
}) {
  const last = pages?.at(-1);
  const isPaused = !!last && last.rows.length < last.limit;
  const loadMoreState = useMemo<LoadMoreState | undefined>(
    () =>
      hasNextPage
        ? {
            isAvailable: true,
            isLoading: isFetchingNextPage,
            isBusy: isFetching,
            isPaused,
            error: isFetchNextPageError ? error : null,
          }
        : unavailableReason
          ? { isAvailable: false, reason: unavailableReason }
          : undefined,
    [
      hasNextPage,
      isFetchingNextPage,
      isFetching,
      isPaused,
      isFetchNextPageError,
      error,
      unavailableReason,
    ],
  );
  const tableItems = useMemo(
    () => withBatchBanners(pages, loadMoreState),
    [pages, loadMoreState],
  );
  const loadNextPage = useCallback(() => {
    void fetchNextPage({ cancelRefetch: false });
  }, [fetchNextPage]);

  useListPosition({
    queryKey,
    sampledOverride,
    tableItems,
    pages,
    waiting: !!isPending || isFetching || isFetchingNextPage,
    failed: !!error || isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
  });
  return { tableItems, loadMoreState, loadNextPage, rowDataAttributes };
}

function rowDataAttributes(row: { id: string }) {
  return { 'data-list-position-id': row.id };
}

export function withBatchBanners<T extends { id: string }>(
  pages: (BatchPage<T> | undefined)[] | undefined,
  state: LoadMoreState | undefined,
) {
  const items: (T | BatchBannerRow)[] = [];
  const shownIds = new Set<string>();
  const loadedPages = (pages ?? []).filter((page) => page !== undefined);
  loadedPages.forEach((page, index) => {
    const banner = {
      kind: 'loaded' as const,
      first: shownIds.size + 1,
      last: shownIds.size,
      loadedAt: page.fetchedAt,
    };
    for (const row of page.rows) {
      const previous = shownIds.size;
      shownIds.add(row.id);
      if (shownIds.size === previous) continue;
      if (index > 0 && shownIds.size === banner.first) {
        items.push({ id: `__batch_${index}__`, batchBanner: banner });
      }
      items.push(row);
    }
    banner.last = shownIds.size;
  });
  const shown = shownIds.size;
  const pageSize = loadedPages[0]?.limit ?? 250;
  const waitsForButton =
    state?.isAvailable && state.isPaused && !state.isBusy && !state.error;
  if (shown === 0 && waitsForButton) return items;
  if (state?.isAvailable) {
    items.push({
      id: `__batch_${loadedPages.length}__`,
      batchBanner: {
        kind: 'next',
        first: shown + 1,
        last: shown + pageSize,
        isLoading: state.isLoading || state.isBusy,
        isPaused: state.isPaused,
        canLoad: !state.isBusy && !state.isPaused && !state.error,
        error: state.error,
      },
    });
  } else if (state) {
    items.push({
      id: '__batch_unavailable__',
      batchBanner: { kind: 'unavailable', shown, reason: state.reason },
    });
  } else if (loadedPages.length > 1 && shown > 0) {
    items.push({ id: '__batch_end__', batchBanner: { kind: 'end', shown } });
  }
  return items;
}

function rowRange(first: number, last: number) {
  return `${formatNumber(first)}–${formatNumber(last)}`;
}

function BatchBannerContent({
  banner,
  onLoadMore,
}: {
  banner: BatchBanner;
  onLoadMore: VoidFunction;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  useEffect(() => {
    onLoadMoreRef.current = onLoadMore;
  });
  const canLoad = banner.kind === 'next' && banner.canLoad;
  useEffect(() => {
    const element = ref.current;
    if (!element || !canLoad) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        onLoadMoreRef.current();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [canLoad]);

  return (
    <div
      ref={ref}
      data-batch-banner={banner.kind}
      className="absolute inset-0 z-1 border-y bg-muted text-xs font-medium whitespace-nowrap text-secondary"
    >
      <div className="sticky left-0 flex h-full w-(--panel-table-viewport-width,100%) min-w-0 items-center gap-2.5 pr-4 pl-4.5">
        {banner.kind === 'loaded' && (
          <>
            <Icon name={IconName.ArrowDown} size="sm" tone="muted" />
            <span>Rows {rowRange(banner.first, banner.last)}</span>
            {banner.loadedAt !== undefined && (
              <span className="ml-auto font-normal text-tertiary">
                loaded{' '}
                <RelativeDate
                  date={new Date(banner.loadedAt).toISOString()}
                  title="Loaded at"
                  live
                />
              </span>
            )}
          </>
        )}
        {banner.kind === 'next' &&
          (banner.isLoading ? (
            <>
              <Spinner size="sm" />
              <span>Loading rows {rowRange(banner.first, banner.last)}…</span>
            </>
          ) : banner.error ? (
            <span className="flex min-w-0 items-center gap-2.5 text-danger">
              <Icon name={IconName.TriangleAlert} size="sm" />
              <span className="truncate">
                Couldn’t load rows {rowRange(banner.first, banner.last)}:{' '}
                {banner.error.message}
              </span>
            </span>
          ) : (
            <>
              <Icon name={IconName.ArrowDown} size="sm" tone="muted" />
              <span>Rows {rowRange(banner.first, banner.last)}</span>
              <span className="font-normal text-tertiary">
                {banner.isPaused
                  ? 'load with the button below'
                  : 'load when you scroll here'}
              </span>
            </>
          ))}
        {banner.kind === 'unavailable' && (
          <>
            <Icon name={IconName.Info} size="sm" tone="muted" />
            <span>First {formatNumber(banner.shown)} shown</span>
            <span className="font-normal text-tertiary">{banner.reason}</span>
          </>
        )}
        {banner.kind === 'end' && (
          <>
            <Icon name={IconName.Check} size="sm" tone="muted" />
            <span>End of the list</span>
            <span className="font-normal text-tertiary">
              all {formatNumber(banner.shown)} loaded
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export function BatchBannerCell({
  banner,
  hasContent,
  onLoadMore,
}: {
  banner: BatchBanner;
  hasContent: boolean;
  onLoadMore: VoidFunction;
}) {
  return (
    <Cell>
      {hasContent && (
        <BatchBannerContent banner={banner} onLoadMore={onLoadMore} />
      )}
    </Cell>
  );
}

export function LoadMoreButton({
  state,
  onLoadMore,
}: {
  state: LoadMoreState;
  onLoadMore: VoidFunction;
}) {
  if (!state.isAvailable) return null;
  const label = state.error
    ? 'Try again'
    : state.isPaused && !state.isBusy
      ? 'Load more'
      : undefined;
  if (!label) return null;
  return (
    <Button variant="secondary" size="xs" onClick={onLoadMore}>
      {label}
    </Button>
  );
}
