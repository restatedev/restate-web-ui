import { Button } from '@restate/ui-button';
import {
  BatchBannerCell,
  isBatchBannerRow,
  LoadMoreButton,
  PanelTable,
  type PanelTableProps,
  useBatchTable,
} from '@restate/ui-table';
import { formatNumber } from '@restate/util-intl';
import { useMemo } from 'react';

type LimitPanelTableProps<T extends { id: string }, C extends string> = Pick<
  PanelTableProps<T, C>,
  | 'aria-label'
  | 'columns'
  | 'columnWidthsStorageKey'
  | 'sortDescriptor'
  | 'onSortChange'
  | 'bodyDependencies'
  | 'renderCell'
  | 'toolbar'
  | 'caption'
  | 'numOfRows'
  | 'emptyPlaceholder'
> & {
  pages:
    | ({ rows: T[]; limit: number; fetchedAt?: number } | undefined)[]
    | undefined;
  pagination: {
    queryKey: readonly unknown[];
    isPending: boolean;
    data?: { hasMore: boolean };
    error: Error | null;
    hasNextPage: boolean;
    isFetching: boolean;
    isFetchingNextPage: boolean;
    nextPageError: Error | null;
    fetchNextPage: (options: { cancelRefetch: false }) => Promise<unknown>;
  };
  label: 'rules' | 'VQueues' | 'limit counters';
  rowClassName: string;
  rowHref: (row: T) => string | undefined;
  onSortForPagination?: () => void;
};

export function LimitPanelTable<T extends { id: string }, C extends string>({
  pages,
  pagination,
  label,
  renderCell,
  rowHref,
  rowClassName,
  numOfRows,
  onSortForPagination,
  ...props
}: LimitPanelTableProps<T, C>) {
  const { tableItems, loadMoreState, loadNextPage, rowDataAttributes } =
    useBatchTable({
      pages,
      queryKey: pagination.queryKey,
      isPending: pagination.isPending,
      hasNextPage: pagination.hasNextPage,
      isFetching: pagination.isFetching || pagination.isFetchingNextPage,
      isFetchingNextPage: pagination.isFetchingNextPage,
      fetchNextPage: pagination.fetchNextPage,
      isFetchNextPageError: !!pagination.nextPageError,
      error: pagination.nextPageError ?? pagination.error,
    });
  const disabledKeys = useMemo(
    () => tableItems.filter(isBatchBannerRow).map((row) => row.id),
    [tableItems],
  );
  const shown = tableItems.length - disabledKeys.length;
  const truncated = pagination.data?.hasMore && !pagination.hasNextPage;
  return (
    <PanelTable
      {...props}
      allowColumnSelection
      items={tableItems}
      listKey={JSON.stringify(pagination.queryKey)}
      disabledKeys={disabledKeys}
      isLoading={pagination.isFetching}
      error={pagination.error}
      numOfRows={numOfRows ?? Math.max(shown, 6)}
      rowDataAttributes={rowDataAttributes}
      getRowHref={(id) => {
        const row = tableItems.find((item) => item.id === id);
        return row && !isBatchBannerRow(row) ? rowHref(row) : undefined;
      }}
      rowClassName={rowClassName}
      footer={
        !pagination.isFetching &&
        (truncated || loadMoreState || (pages?.length ?? 0) > 1) && (
          <div
            role="status"
            className="flex w-full flex-wrap items-center justify-end gap-3 px-4 pt-3 pb-2 text-xs text-subtle"
          >
            <span>
              {truncated && 'Showing the first '}
              <span className="font-medium text-muted tabular-nums">
                {formatNumber(shown)}
              </span>{' '}
              {label}
              {truncated ? '' : ' loaded'}
            </span>
            {loadMoreState && (
              <LoadMoreButton state={loadMoreState} onLoadMore={loadNextPage} />
            )}
            {truncated && onSortForPagination && (
              <Button
                variant="secondary"
                size="xs"
                onClick={onSortForPagination}
              >
                {label === 'VQueues'
                  ? 'Sort by VQueue ID to load more'
                  : 'Sort by limit counter to load more'}
              </Button>
            )}
          </div>
        )
      }
      renderCell={(row, column) =>
        isBatchBannerRow(row) ? (
          <BatchBannerCell
            banner={row.batchBanner}
            hasContent={!!column.isRowHeader}
            onLoadMore={loadNextPage}
          />
        ) : (
          renderCell(row, column)
        )
      }
    />
  );
}
