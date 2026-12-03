import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Spinner } from '@restate/ui-loading';
import { Cell } from '@restate/ui-table';
import { DateTooltip } from '@restate/ui-tooltip';
import { formatNumber, formatRoundedDuration } from '@restate/util-intl';
import { useEffect, useRef, useState } from 'react';

export type LoadMoreState =
  | {
      isAvailable: true;
      isLoading: boolean;
      isBusy: boolean;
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
    const rows = page.rows.filter((row) => !shownIds.has(row.id));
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
    rows.forEach((row) => shownIds.add(row.id));
    items.push(...rows);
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
        canLoad: !state.isBusy && !state.error,
        error: state.error,
      },
    });
  } else if (state) {
    items.push({
      id: '__batch_unavailable__',
      batchBanner: { kind: 'unavailable', shown, reason: state.reason },
    });
  } else if (loadedPages.length > 1) {
    items.push({ id: '__batch_end__', batchBanner: { kind: 'end', shown } });
  }
  return items;
}

function rowRange(first: number, last: number) {
  return `${formatNumber(first)}–${formatNumber(last)}`;
}

function LoadedAgo({ loadedAt }: { loadedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  const age = Math.max(0, now - loadedAt);
  useEffect(() => {
    const step = age < 60_000 ? 10_000 : 60_000;
    const timeout = setTimeout(() => setNow(Date.now()), step - (age % step));
    return () => clearTimeout(timeout);
  }, [age]);
  const isNew = age < 10_000;
  return (
    <span className="ml-auto font-normal text-tertiary">
      loaded{' '}
      <DateTooltip date={new Date(loadedAt)} title="Loaded at">
        {isNew
          ? 'just now'
          : formatRoundedDuration(age - (age % 10_000), { relative: true })}
      </DateTooltip>
      {!isNew && ' ago'}
    </span>
  );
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
      className="absolute inset-0 z-1 flex min-w-0 items-center gap-2.5 border-y bg-muted pr-4 pl-4.5 text-xs font-medium whitespace-nowrap text-secondary"
    >
      {banner.kind === 'loaded' && (
        <>
          <Icon name={IconName.ArrowDown} size="sm" tone="muted" />
          <span>Rows {rowRange(banner.first, banner.last)}</span>
          {banner.loadedAt !== undefined && (
            <LoadedAgo loadedAt={banner.loadedAt} />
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
              load when you scroll here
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

export function LoadMoreRetry({
  state,
  onLoadMore,
}: {
  state: LoadMoreState;
  onLoadMore: VoidFunction;
}) {
  if (!state.isAvailable || !state.error) return null;
  return (
    <Button variant="secondary" size="xs" onClick={onLoadMore}>
      Try again
    </Button>
  );
}
