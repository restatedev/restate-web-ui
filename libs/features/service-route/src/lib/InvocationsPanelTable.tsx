import type { components } from '@restate/data-access-admin-api-spec';
import {
  INVOCATION_TABLE_COLUMN_CONFIG,
  InvocationTableCell,
  isVqueueEntry,
  type InvocationTableColumnKey,
  VqueueEntryCell,
} from '@restate/features-invocation-ui';
import { Actions } from '@restate/features-invocation-route';
import {
  CountsDisagreeEmptyState,
  ResultsNotice,
} from '@restate/features-invocations-route';
import { useRestateContext } from '@restate/features-restate-context';
import { EmptyState } from '@restate/ui-empty-state';
import { IconName } from '@restate/ui-icons';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import { formatNumber } from '@restate/util-intl';
import { getSearchParams } from '@restate/util-panel';
import type { Key } from 'react-aria-components';
import { useLocation, useNavigate } from 'react-router';

type InvocationListRow =
  components['schemas']['ListInvocationsV2Response']['rows'][number];
type InvocationsResponse = components['schemas']['ListInvocationsV2Response'];
type InvocationSort = components['schemas']['InvocationV2Sort'];
export type InvocationsPanelColumn = PanelTableColumn<
  InvocationTableColumnKey | 'actions'
>;

const ID_COLUMN = {
  ...INVOCATION_TABLE_COLUMN_CONFIG.id,
  id: 'id',
  name: 'Invocation',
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
  { ...INVOCATION_TABLE_COLUMN_CONFIG.created_at, id: 'created_at' },
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.target_handler_name,
    id: 'target_handler_name',
  },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.status, id: 'status' },
  ACTIONS_COLUMN,
] satisfies InvocationsPanelColumn[];

export const DEPLOYMENT_INVOCATION_COLUMNS = [
  ID_COLUMN,
  { ...INVOCATION_TABLE_COLUMN_CONFIG.created_at, id: 'created_at' },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.target, id: 'target' },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.status, id: 'status' },
  ACTIONS_COLUMN,
] satisfies InvocationsPanelColumn[];

export function InvocationsPanelTable({
  ariaLabel,
  columns,
  data,
  listKey,
  isLoading,
  error,
  emptyTitle,
  emptyDescription,
  selectedKeys,
  onSelectionChange,
  sort,
  notice,
  countsDisagree,
}: {
  ariaLabel: string;
  columns: InvocationsPanelColumn[];
  data?: InvocationsResponse;
  listKey: string;
  isLoading: boolean;
  error: Error | null;
  emptyTitle: string;
  emptyDescription: string;
  selectedKeys?: Set<string>;
  onSelectionChange?: (keys: Set<string>) => void;
  sort?: InvocationSort;
  notice?: string;
  countsDisagree?: boolean;
}) {
  const { baseUrl } = useRestateContext();
  const location = useLocation();
  const navigate = useNavigate();
  const rows: InvocationListRow[] = data?.rows ?? [];
  const entryRowIds = rows
    .filter((row) => isVqueueEntry(row))
    .map(({ id }) => id);
  const isTruncated = data !== undefined && rows.length >= data.limit;

  return (
    <>
      <PanelTable
        aria-label={ariaLabel}
        columns={columns}
        columnWidthsStorageKey="service-invocations-user-col-widths"
        items={rows}
        listKey={listKey}
        isLoading={isLoading}
        error={error}
        numOfRows={6}
        bodyDependencies={[rows, error, columns]}
        {...(selectedKeys && {
          selectionMode: 'multiple' as const,
          selectedKeys,
          onSelectionChange: (keys: Set<Key>) =>
            onSelectionChange?.(new Set(Array.from(keys, String))),
        })}
        disabledKeys={entryRowIds}
        onRowAction={(rowId) => {
          navigate(
            `${baseUrl}/invocations/${String(rowId)}${getSearchParams(location.search)}`,
          );
        }}
        rowClassName={(row) =>
          isVqueueEntry(row)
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
          ) : (
            <EmptyState
              icon={IconName.Invocation}
              title={emptyTitle}
              description={emptyDescription}
            />
          )
        }
        renderCell={(invocation, column) =>
          isVqueueEntry(invocation) ? (
            <VqueueEntryCell entry={invocation} column={column.id} />
          ) : column.id === 'actions' ? (
            <Cell overflow="visible">
              <Actions invocation={invocation} />
            </Cell>
          ) : column.id in INVOCATION_TABLE_COLUMN_CONFIG ? (
            <InvocationTableCell
              column={column.id}
              row={{
                ...invocation,
                vqueue_id: invocation.vqueue?.vqueue_id ?? invocation.vqueue_id,
                stage: invocation.vqueue?.stage,
                status: invocation.vqueue?.status ?? invocation.status,
              }}
              invocation={invocation}
            />
          ) : (
            <Cell />
          )
        }
      />
      {isTruncated && (
        <div className="px-4 pt-3 text-xs text-muted">
          {!sort
            ? `Showing ${formatNumber(data.limit)} matching invocations, in no particular order.`
            : sort.order === 'DESC'
              ? `Showing the ${formatNumber(data.limit)} most recent invocations.`
              : `Showing the ${formatNumber(data.limit)} oldest invocations.`}
        </div>
      )}
    </>
  );
}
