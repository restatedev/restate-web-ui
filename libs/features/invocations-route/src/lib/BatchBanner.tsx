import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Spinner } from '@restate/ui-loading';
import { Cell } from '@restate/ui-table';
import { RelativeDate } from '@restate/ui-tooltip';
import { formatNumber } from '@restate/util-intl';
import { useEffect, useRef } from 'react';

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

export function withBatchBanners<T extends { id: string }>(
  pages:
    | ({ rows: T[]; limit: number; fetchedAt?: number } | undefined)[]
    | undefined,
  state: LoadMoreState | undefined,
) {
  const items: (T | BatchBannerRow)[] = [];
  const shownIds = new Set<string>();
  const loadedPages = (pages ?? []).filter((page) => page !== undefined);
  loadedPages.forEach((page, index) => {
    const rows =
      index === 0
        ? page.rows
        : page.rows.filter((row) => !shownIds.has(row.id));
    if (index > 0 && rows.length > 0) {
      items.push({
        id: `__batch_${index}__`,
        batchBanner: {
          kind: 'loaded',
          first: shownIds.size + 1,
          last: shownIds.size + rows.length,
          loadedAt: page.fetchedAt,
        },
      });
    }
    for (const row of rows) {
      shownIds.add(row.id);
      items.push(row);
    }
  });
  const shown = shownIds.size;
  const pageSize = loadedPages[0]?.limit ?? 250;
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
