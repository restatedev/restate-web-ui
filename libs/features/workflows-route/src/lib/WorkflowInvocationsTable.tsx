import type { components } from '@restate/data-access-admin-api-spec';
import {
  INVOCATION_TABLE_COLUMN_CONFIG,
  InvocationTableCell,
  type InvocationTableColumnKey,
} from '@restate/features-invocation-ui';
import { useRestateContext } from '@restate/features-restate-context';
import { EmptyState } from '@restate/ui-empty-state';
import { IconName } from '@restate/ui-icons';
import {
  Cell,
  PanelTable,
  TruncatedListNotice,
  type PanelTableColumn,
} from '@restate/ui-table';
import { getSearchParams } from '@restate/util-panel';
import { useLocation } from 'react-router';

type Invocation = components['schemas']['InvocationV2'];
type ColumnId = InvocationTableColumnKey;

export const WORKFLOW_INTERACTION_COLUMNS = [
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.id,
    id: 'id',

    isRowHeader: true,
    minWidth: 250,
  },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.created_at, id: 'created_at' },
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.target_handler_name,
    id: 'target_handler_name',
  },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.status, id: 'status' },
] satisfies PanelTableColumn<ColumnId>[];

export function WorkflowInvocationsTable({
  ariaLabel,
  rows,
  isPending,
  error,
  truncated,
  emptyTitle,
  emptyDescription,
}: {
  ariaLabel: string;
  rows: Invocation[];
  isPending: boolean;
  error: Error | null;
  truncated?: boolean;
  emptyTitle: string;
  emptyDescription: string;
}) {
  const { baseUrl } = useRestateContext();
  const location = useLocation();

  return (
    <>
      <PanelTable
        aria-label={ariaLabel}
        columns={WORKFLOW_INTERACTION_COLUMNS}
        allowColumnSelection
        columnWidthsStorageKey="workflow-invocations-user-col-widths"
        items={rows}
        isLoading={isPending}
        error={error}
        numOfRows={6}
        bodyDependencies={[rows, error, WORKFLOW_INTERACTION_COLUMNS]}
        getRowHref={(rowId) =>
          `${baseUrl}/invocations/${String(rowId)}${getSearchParams(location.search)}`
        }
        rowClassName="cursor-pointer [content-visibility:auto]"
        emptyPlaceholder={
          <EmptyState
            icon={IconName.History}
            title={emptyTitle}
            description={emptyDescription}
          />
        }
        renderCell={(invocation, column) =>
          column.id in INVOCATION_TABLE_COLUMN_CONFIG ? (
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
      {truncated && (
        <TruncatedListNotice count={rows.length} label={'Interactions'} />
      )}
    </>
  );
}
