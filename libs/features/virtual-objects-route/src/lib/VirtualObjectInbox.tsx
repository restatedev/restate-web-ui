import type {
  components,
  FilterItem,
} from '@restate/data-access-admin-api-spec';
import {
  BatchActionsTrigger,
  useBatchOperations,
} from '@restate/features-batch-operations';
import { Actions } from '@restate/features-invocation-route';
import {
  INVOCATION_TABLE_COLUMN_CONFIG,
  InvocationTableCell,
  isInvocationTableColumnKey,
  isVqueueEntry,
  type InvocationTableColumnKey,
  VqueueEntryCell,
} from '@restate/features-invocation-ui';
import { useRestateContext } from '@restate/features-restate-context';
import type { VirtualObjectInstanceIdentity } from '@restate/features-virtual-object-instance';
import { ContentPanelToolbar, RefreshButton } from '@restate/ui-content-panel';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownSection,
} from '@restate/ui-dropdown';
import { EmptyState } from '@restate/ui-empty-state';
import { Icon, IconName } from '@restate/ui-icons';
import {
  Cell,
  PanelTable,
  TruncatedListNotice,
  type PanelTableColumn,
} from '@restate/ui-table';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { formatNumber } from '@restate/util-intl';
import { getSearchParams } from '@restate/util-panel';
import { tv } from '@restate/util-styles';
import { useMemo } from 'react';
import { useLocation } from 'react-router';

type InboxEntry = components['schemas']['VirtualObjectInboxEntry'];
type InboxResponse = components['schemas']['VirtualObjectInboxResponse'];
type InvocationsResponse =
  components['schemas']['VirtualObjectInvocationsResponse'];
type InboxColumnId = InvocationTableColumnKey | 'actions';

function getInboxInvocationFilters(
  identity: VirtualObjectInstanceIdentity,
  vqueues: InboxResponse['vqueues'] = [],
): FilterItem[] {
  return [
    {
      field: 'target_service_ty',
      type: 'STRING',
      operation: 'EQUALS',
      value: 'virtual_object',
    },
    {
      field: 'target_service_name',
      type: 'STRING',
      operation: 'EQUALS',
      value: identity.service,
    },
    {
      field: 'target_service_key',
      type: 'STRING',
      operation: 'EQUALS',
      value: identity.key,
    },
    identity.scope === undefined
      ? {
          field: 'scope',
          type: 'NULL',
          operation: 'IS',
        }
      : {
          field: 'scope',
          type: 'STRING',
          operation: 'EQUALS',
          value: identity.scope,
        },
    {
      field: 'status',
      type: 'STRING_LIST',
      operation: 'IN',
      value: ['scheduled', 'new'],
    },
    {
      field: 'vqueue_id',
      type: 'STRING_LIST',
      operation: 'IN',
      value: vqueues.map(({ id }) => id),
    },
  ];
}

const inboxRowStyles = tv({
  base: 'bg-transparent [content-visibility:auto]',
  variants: {
    isClickable: {
      true: 'cursor-pointer',
      false: 'cursor-default',
    },
  },
});

const INBOX_COLUMNS = [
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.id,
    id: 'id',
    name: 'Entry',
    isRowHeader: true,
    minWidth: 250,
  },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.created_at, id: 'created_at' },
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.target_handler_name,
    id: 'target_handler_name',
  },
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.limit_key,
    id: 'limit_key' as const,
  },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.status, id: 'status' },
  {
    id: 'actions',
    name: 'Actions',
    width: 40,
    hideLabel: true,
  },
] satisfies PanelTableColumn<InboxColumnId>[];

function renderInboxCell(
  entry: InboxEntry,
  column: PanelTableColumn<InboxColumnId>,
) {
  if (column.id === 'actions') {
    return (
      <Cell overflow="visible">
        {entry.kind === 'invocation' && (
          <Actions invocation={entry.invocation} />
        )}
      </Cell>
    );
  }
  if (entry.kind !== 'invocation') {
    return <VqueueEntryCell entry={entry} column={column.id} />;
  }
  if (isInvocationTableColumnKey(column.id)) {
    const invocation = entry.invocation;
    return (
      <InvocationTableCell
        column={column.id}
        row={
          invocation
            ? {
                ...invocation,
                vqueue_id: entry.vqueueId ?? invocation.vqueue_id,
              }
            : {
                id: entry.id,
                vqueue_id: entry.vqueueId,
                stage: entry.stage,
                status: entry.status ?? entry.stage,
                created_at: entry.createdAt,
              }
        }
        invocation={invocation}
      />
    );
  }
  return <Cell />;
}

interface InboxRefresh {
  isFetching: boolean;
  onRefresh: VoidFunction;
}

function InboxBatchActions({
  inboxRefresh,
  inboxFilters,
  inboxCount,
}: {
  inboxFilters: FilterItem[];
  inboxCount?: number;
  inboxRefresh?: InboxRefresh;
}) {
  const { batchCancel, batchKill } = useBatchOperations();
  const isDisabled = inboxCount === undefined || inboxCount === 0;
  const title =
    inboxCount === undefined
      ? 'Actions on the whole inbox'
      : `Actions on all ${formatNumber(inboxCount)} inbox ${inboxCount === 1 ? 'entry' : 'entries'}`;

  return (
    <ContentPanelToolbar variant="actions">
      <Dropdown>
        <BatchActionsTrigger
          disabled={isDisabled}
          countLabel={inboxCount ? formatNumber(inboxCount, true) : undefined}
        />
        <DropdownPopover>
          <DropdownSection title={title}>
            <DropdownMenu
              onSelect={(action) => {
                if (action === 'cancel') {
                  batchCancel({ filters: inboxFilters });
                }
                if (action === 'kill') {
                  batchKill({ filters: inboxFilters });
                }
              }}
            >
              <DropdownItem value="cancel" destructive>
                <Icon name={IconName.Cancel} size="sm" tone="dimmed" />
                Cancel…
              </DropdownItem>
              <DropdownItem value="kill" destructive>
                <Icon name={IconName.Kill} size="sm" tone="dimmed" />
                Kill…
              </DropdownItem>
            </DropdownMenu>
          </DropdownSection>
        </DropdownPopover>
      </Dropdown>
      {inboxRefresh && (
        <RefreshButton
          label="Refresh inbox"
          isFetching={inboxRefresh.isFetching}
          onClick={inboxRefresh.onRefresh}
        />
      )}
    </ContentPanelToolbar>
  );
}

function InboxEntriesTable({
  ariaLabel,
  rows,
  isPending,
  error,
  truncated,
  inboxRefresh,
  emptyTitle,
  emptyDescription,
  recent = false,
  batchActions = false,
  inboxFilters = [],
  inboxCount,
}: {
  ariaLabel: string;
  rows: InboxEntry[];
  isPending: boolean;
  error: Error | null;
  truncated?: boolean;
  emptyTitle: string;
  emptyDescription: string;
  recent?: boolean;
  batchActions?: boolean;
  inboxFilters?: FilterItem[];
  inboxCount?: number;
  inboxRefresh?: InboxRefresh;
}) {
  const { baseUrl } = useRestateContext();
  const location = useLocation();

  return (
    <>
      {batchActions && (
        <InboxBatchActions
          inboxFilters={inboxFilters}
          inboxRefresh={inboxRefresh}
          inboxCount={inboxCount}
        />
      )}
      <PanelTable
        aria-label={ariaLabel}
        columns={INBOX_COLUMNS}
        allowColumnSelection
        columnWidthsStorageKey="virtual-object-inbox-user-col-widths"
        items={rows}
        isLoading={isPending}
        error={error}
        numOfRows={6}
        bodyDependencies={[rows, error]}
        getRowHref={(rowId) => {
          const row = rows.find(({ id }) => id === String(rowId));
          if (row?.kind === 'invocation') {
            return `${baseUrl}/invocations/${row.id}${getSearchParams(location.search)}`;
          }
        }}
        rowClassName={(row) =>
          inboxRowStyles({
            isClickable: row.kind === 'invocation',
          })
        }
        emptyPlaceholder={
          <EmptyState
            icon={IconName.History}
            title={emptyTitle}
            description={emptyDescription}
          />
        }
        renderCell={renderInboxCell}
      />
      {truncated && (
        <TruncatedListNotice
          count={rows.length}
          label={recent ? 'Recent entries' : 'Inbox entries'}
        />
      )}
    </>
  );
}

export function VirtualObjectInbox({
  inboxRefresh,
  identity,
  data,
  dataUpdatedAt,
  error,
  isPending,
}: {
  identity: VirtualObjectInstanceIdentity;
  data?: InboxResponse;
  inboxRefresh?: InboxRefresh;
  dataUpdatedAt?: number;
  error: Error | null;
  isPending: boolean;
}) {
  const rows = useMemo(() => data?.rows ?? [], [data?.rows]);
  const inboxFilters = useMemo(
    () => getInboxInvocationFilters(identity, data?.vqueues),
    [identity, data?.vqueues],
  );
  const inboxCount =
    data?.inboxCount ?? (!data?.truncated ? rows.length : undefined);

  return (
    <SnapshotTimeProvider lastSnapshot={dataUpdatedAt}>
      <InboxEntriesTable
        ariaLabel="Virtual Object inbox entries"
        rows={rows}
        isPending={isPending}
        error={error}
        truncated={data?.truncated}
        emptyTitle="No inbox entries"
        emptyDescription="Queued invocations and state mutations will appear here."
        batchActions
        inboxRefresh={inboxRefresh}
        inboxFilters={inboxFilters}
        inboxCount={inboxCount}
      />
    </SnapshotTimeProvider>
  );
}

export function VirtualObjectInvocations({
  data,
  dataUpdatedAt,
  error,
  isPending,
}: {
  data?: InvocationsResponse;
  dataUpdatedAt?: number;
  error: Error | null;
  isPending: boolean;
}) {
  const rows = useMemo<InboxEntry[]>(
    () =>
      data?.rows.map((row) =>
        isVqueueEntry(row)
          ? row
          : { id: row.id, kind: 'invocation' as const, invocation: row },
      ) ?? [],
    [data?.rows],
  );

  return (
    <SnapshotTimeProvider lastSnapshot={dataUpdatedAt}>
      <InboxEntriesTable
        ariaLabel="Recent Virtual Object invocations"
        rows={rows}
        isPending={isPending}
        error={error}
        truncated={data?.truncated}
        emptyTitle="No recent invocations"
        emptyDescription="Invocations for this Virtual Object will appear here while they are retained."
        recent
      />
    </SnapshotTimeProvider>
  );
}
