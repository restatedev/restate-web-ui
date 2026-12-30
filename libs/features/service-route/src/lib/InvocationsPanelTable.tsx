import {
  INVOCATION_TABLE_COLUMN_CONFIG,
  InvocationTableCell,
  isVqueueEntry,
  type InvocationTableColumnKey,
  VqueueEntryCell,
} from '@restate/features-invocation-ui';
import { Actions } from '@restate/features-invocation-route';
import {
  invocationHeaderSort,
  invocationSortFromHeader,
  CountsDisagreeEmptyState,
  ResultsNotice,
} from '@restate/features-invocations-route';
import { useRestateContext } from '@restate/features-restate-context';
import { EmptyState } from '@restate/ui-empty-state';
import {
  BatchBannerCell,
  Cell,
  isBatchBannerRow,
  LoadMoreButton,
  PanelTable,
  type PanelTableColumn,
  useBatchTable,
} from '@restate/ui-table';
import type { useInvocationsTab } from './useInvocationsTab';
import { getSearchParams } from '@restate/util-panel';
import { useMemo } from 'react';
import { useLocation } from 'react-router';

export type InvocationsPanelColumn = PanelTableColumn<
  InvocationTableColumnKey | 'actions'
>;

const ID_COLUMN = {
  ...INVOCATION_TABLE_COLUMN_CONFIG.id,
  id: 'id',
  isRowHeader: true,
  minWidth: 250,
} satisfies InvocationsPanelColumn;

const ACTIONS_COLUMN = {
  id: 'actions',
  name: 'Actions',
  width: 40,
  hideLabel: true,
} satisfies InvocationsPanelColumn;

export const SERVICE_INVOCATION_COLUMNS = [
  ID_COLUMN,
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.created_at,
    id: 'created_at',
    allowsSorting: true,
    preferredSortDirection: 'descending',
  },
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.target_handler_name,
    id: 'target_handler_name',
  },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.status, id: 'status' },
  ACTIONS_COLUMN,
] satisfies InvocationsPanelColumn[];

export const DEPLOYMENT_INVOCATION_COLUMNS = [
  ID_COLUMN,
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.created_at,
    id: 'created_at',
    allowsSorting: true,
    preferredSortDirection: 'descending',
  },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.target, id: 'target' },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.status, id: 'status' },
  ACTIONS_COLUMN,
] satisfies InvocationsPanelColumn[];

export function InvocationsPanelTable({
  ariaLabel,
  columns,
  invocationsTab,
  emptyDescription,
}: {
  ariaLabel: string;
  columns: InvocationsPanelColumn[];
  invocationsTab: ReturnType<typeof useInvocationsTab>;
  emptyDescription: string;
}) {
  const { baseUrl } = useRestateContext();
  const location = useLocation();
  const {
    list,
    isRefreshing,
    sort,
    setSortParams,
    selectedInvocationIds,
    setSelectedIds,
    resultsNotice: notice,
    countsDisagree,
    scan,
    isMissingMatches,
    clearFilters,
  } = invocationsTab;
  const { tableItems, loadMoreState, loadNextPage, rowDataAttributes } =
    useBatchTable({
      ...list,
      unavailableReason:
        scan === 'partial' &&
        list.data &&
        list.data.rows.length >= list.data.limit
          ? 'Run a complete scan to load more'
          : undefined,
    });
  const error = list.isFetchNextPageError ? null : list.error;
  const disabledKeys = useMemo(
    () =>
      new Set(
        tableItems
          .filter((row) => isBatchBannerRow(row) || isVqueueEntry(row))
          .map(({ id }) => id),
      ),
    [tableItems],
  );

  return (
    <>
      <PanelTable
        aria-label={ariaLabel}
        columns={columns}
        allowColumnSelection
        columnWidthsStorageKey={
          columns.some(({ id }) => id === 'target')
            ? 'deployment-invocations-user-col-widths'
            : 'service-invocations-user-col-widths'
        }
        sortDescriptor={invocationHeaderSort(sort)}
        onSortChange={(descriptor) =>
          setSortParams(invocationSortFromHeader(descriptor))
        }
        items={tableItems}
        listKey={JSON.stringify(list.queryKey)}
        isLoading={list.isPending || isRefreshing}
        error={error}
        numOfRows={6}
        bodyDependencies={[error, columns]}
        selectionMode="multiple"
        selectedKeys={selectedInvocationIds}
        onSelectionChange={(keys) => setSelectedIds(keys as Set<string>)}
        disabledKeys={disabledKeys}
        rowDataAttributes={rowDataAttributes}
        getRowHref={(rowId) =>
          disabledKeys.has(String(rowId))
            ? undefined
            : `${baseUrl}/invocations/${String(rowId)}${getSearchParams(location.search)}`
        }
        rowClassName={(row) =>
          isBatchBannerRow(row) || isVqueueEntry(row)
            ? 'cursor-default [content-visibility:auto]'
            : 'cursor-pointer [content-visibility:auto]'
        }
        bodyHeadingHeight={notice ? 0 : undefined}
        caption={
          notice ? (
            <div className="mx-4 mt-11 mb-1">
              <ResultsNotice message={notice} />
            </div>
          ) : undefined
        }
        emptyPlaceholder={
          countsDisagree ? (
            <CountsDisagreeEmptyState />
          ) : scan === 'partial' && isMissingMatches ? (
            <EmptyState
              title="No matches in the partial scan"
              description="Choose Complete in the Scan menu to search all invocations."
            />
          ) : (
            <EmptyState
              title={
                clearFilters
                  ? 'No invocations match these filters'
                  : 'No invocations yet'
              }
              description={clearFilters ? undefined : emptyDescription}
              onClearFilters={clearFilters}
            />
          )
        }
        renderCell={(invocation, column) =>
          isBatchBannerRow(invocation) ? (
            <BatchBannerCell
              banner={invocation.batchBanner}
              hasContent={!!column.isRowHeader}
              onLoadMore={loadNextPage}
            />
          ) : isVqueueEntry(invocation) ? (
            <VqueueEntryCell entry={invocation} column={column.id} />
          ) : column.id === 'actions' ? (
            <Cell overflow="visible">
              <Actions invocation={invocation} />
            </Cell>
          ) : column.id in INVOCATION_TABLE_COLUMN_CONFIG ? (
            <InvocationTableCell
              column={column.id}
              row={invocation}
              invocation={invocation}
            />
          ) : (
            <Cell />
          )
        }
      />
      {loadMoreState?.isAvailable &&
        (loadMoreState.isPaused || loadMoreState.error) && (
          <div className="flex justify-center py-3">
            <LoadMoreButton state={loadMoreState} onLoadMore={loadNextPage} />
          </div>
        )}
    </>
  );
}
