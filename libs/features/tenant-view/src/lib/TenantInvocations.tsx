import { TenantServiceTarget } from './TenantServiceTarget';
import { BreadcrumbsProvider } from '@restate/features-breadcrumbs';
import { ServiceTargetProvider } from '@restate/features-service-target';
import {
  BatchOperationsProvider,
  InvocationBatchActions,
  useInvocationSelection,
} from '@restate/features-batch-operations';
import {
  useListInvocationsV2,
  useSummaryInvocationsV2,
} from '@restate/data-access-admin-api-hooks';
import {
  type components,
  getInvocationStatusLabel,
  INVOCATION_STATUSES,
  TERMINAL_INVOCATION_STATUSES,
} from '@restate/data-access-admin-api-spec';
import { useRestateContext } from '@restate/features-restate-context';
import {
  INVOCATION_TABLE_COLUMN_CONFIG,
  InvocationTableCell,
  isVqueueEntry,
  VqueueEntryCell,
} from '@restate/features-invocation-ui';
import { Actions, InvocationActions } from '@restate/features-invocation-route';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  ContentPanelToolbar,
  RefreshButton,
} from '@restate/ui-content-panel';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner } from '@restate/ui-error';
import {
  ToolbarFilterChip,
  QueryClause,
  type QueryClauseSchema,
} from '@restate/ui-filter-builder';
import { IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { ListPageHeader, PageTitle } from '@restate/ui-layout';
import {
  VQueueStageSummaryBar,
  VQueueStageLegend,
  type VQueueSummaryFocus,
} from '@restate/features-status-chart';
import {
  BatchBannerCell,
  Cell,
  isBatchBannerRow,
  LoadMoreButton,
  PanelTable,
  type PanelTableColumn,
  useBatchTable,
} from '@restate/ui-table';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { useSearchParams } from 'react-router';

type Column =
  | 'id'
  | 'target'
  | 'status'
  | 'created_at'
  | 'modified_at'
  | 'duration'
  | 'actions';
const columns: PanelTableColumn<Column>[] = [
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.id,
    id: 'id',
    isRowHeader: true,
    defaultWidth: 190,
  },
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.created_at,
    id: 'created_at',
    defaultWidth: 120,
  },
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.modified_at,
    id: 'modified_at',
    defaultWidth: 120,
  },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.duration, id: 'duration' },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.target, id: 'target', minWidth: 240 },
  { ...INVOCATION_TABLE_COLUMN_CONFIG.status, id: 'status', minWidth: 320 },
  { id: 'actions', name: 'Actions', width: 40, hideLabel: true },
];

const snapshotOptions = {
  staleTime: Infinity,
  refetchInterval: false,
  refetchOnReconnect: false,
  retry: false,
} as const;
const serviceSchema: QueryClauseSchema<'STRING'> = {
  id: 'service',
  label: 'Service',
  type: 'STRING',
  operations: [{ value: 'EQUALS', label: 'is' }],
};
const statusSchema: QueryClauseSchema<'STRING_LIST'> = {
  id: 'status',
  label: 'Status',
  type: 'STRING_LIST',
  operations: [{ value: 'IN', label: 'is' }],
  options: INVOCATION_STATUSES.map((value) => ({
    value,
    label: getInvocationStatusLabel(value) ?? value,
  })),
};

const batchSchema: QueryClauseSchema<'STRING_LIST'>[] = [
  {
    ...serviceSchema,
    id: 'target_service_name',
    type: 'STRING_LIST',
    options: [],
  },
  statusSchema,
];

export interface TenantInvocationsProps {
  scope: string;
}

export function TenantInvocations({ scope }: TenantInvocationsProps) {
  const { baseUrl } = useRestateContext();
  return (
    <ServiceTargetProvider component={TenantServiceTarget}>
      <BreadcrumbsProvider patternPrefix={baseUrl.replace(/\/$/, '')}>
        <BatchOperationsProvider showScope={false}>
          <TenantInvocationsContent key={scope} scope={scope} />
        </BatchOperationsProvider>
        <InvocationActions />
      </BreadcrumbsProvider>
    </ServiceTargetProvider>
  );
}

function TenantInvocationsContent({ scope }: { scope: string }) {
  const { baseUrl } = useRestateContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const service = searchParams.get('service')?.trim() ?? '';
  const status: string[] = INVOCATION_STATUSES.filter((value) =>
    searchParams.get('status')?.split(',').includes(value),
  );
  const clearFilters =
    service || status.length > 0
      ? () => setSearchParams({}, { preventScrollReset: true })
      : undefined;
  const completedStatuses = new Set<string>(TERMINAL_INVOCATION_STATUSES);
  const focus: VQueueSummaryFocus =
    status.length === 0
      ? 'all'
      : status.every((value) => completedStatuses.has(value))
        ? 'completed'
        : status.every((value) => !completedStatuses.has(value))
          ? 'not-completed'
          : 'all';
  const filters: components['schemas']['InvocationV2FilterItem'][] = [
    { field: 'scope', type: 'STRING', operation: 'EQUALS', value: scope },
  ];
  if (service) {
    filters.push({
      field: 'target_service_name',
      type: 'STRING',
      operation: 'EQUALS',
      value: service,
    });
  }
  if (status.length > 0) {
    filters.push({
      field: 'status',
      type: 'STRING_LIST',
      operation: 'IN',
      value: status,
    });
  }
  const list = useListInvocationsV2(
    {
      filters,
      sort: { field: 'created_at', order: 'DESC' },
      mode: { type: 'exact' },
    },
    snapshotOptions,
  );
  const { data, isPending, isFetching, refetch, dataUpdatedAt } = list;
  const error = list.isFetchNextPageError ? null : list.error;
  const { tableItems, loadMoreState, loadNextPage, rowDataAttributes } =
    useBatchTable(list);
  const summary = useSummaryInvocationsV2(
    {
      filters: filters.filter((filter) => filter.field !== 'status'),
      mode: { type: 'exact' },
      view: 'all',
    },
    snapshotOptions,
  );
  const byStage =
    summary.data?.stageBuckets.map((bucket) => ({
      ...bucket,
      name: bucket.key,
    })) ?? [];
  const byStatus =
    summary.data?.statusBuckets.map((bucket) => ({
      ...bucket,
      name: bucket.key,
    })) ?? [];
  const chartProps = {
    byStage,
    byStatus,
    focus,
    isBreakdownSampled: false,
    areStageCountsPartial: summary.data?.stageCountsArePartial,
    isLoading: summary.isPending,
    isDimmed: (_name: string, represented: string[] = []) =>
      status.length > 0 && !represented.some((value) => status.includes(value)),
    getHref: (_name: string, represented: string[] = []) => {
      const next = new URLSearchParams(listSearch);
      const selected =
        represented.length === status.length &&
        represented.every((value) => status.includes(value));
      if (selected || represented.length === 0) next.delete('status');
      else next.set('status', represented.join(','));
      return `${baseUrl}/invocations?${next}`;
    },
  };
  const rows = data?.rows ?? [];
  const entryRowIds = tableItems
    .filter((row) => isBatchBannerRow(row) || isVqueueEntry(row))
    .map(({ id }) => id);
  const { selectedIds: selectedInvocationIds, setSelectedIds } =
    useInvocationSelection(data?.rows, JSON.stringify(list.queryKey));
  const rowsSnapshot = Math.max(
    dataUpdatedAt ?? 0,
    ...(list.pages ?? []).map((page) => page?.fetchedAt ?? 0),
  );
  const listSearch = new URLSearchParams();
  if (service) listSearch.set('service', service);
  if (status.length > 0) listSearch.set('status', status.join(','));

  return (
    <SnapshotTimeProvider lastSnapshot={rowsSnapshot}>
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <PageTitle name="Invocations" scope={scope} />
        <ListPageHeader icon={IconName.Invocation} title="Invocations">
          Browse invocations and their journals in{' '}
          <span className="font-mono">{scope}</span>.{' '}
          <Link
            href="https://docs.restate.dev/services/invocation/managing-invocations"
            variant="secondary"
            target="_blank"
            rel="noopener noreferrer"
          >
            Learn more
          </Link>
        </ListPageHeader>
        <ContentPanel>
          <ContentPanelToolbar variant="search" wrap>
            <TenantFilters
              key={`${service}:${status.join(',')}`}
              service={service}
              status={status}
              onApply={(selectedService, selectedStatus) => {
                const next = new URLSearchParams();
                if (selectedService.trim())
                  next.set('service', selectedService.trim());
                if (selectedStatus.length > 0)
                  next.set('status', selectedStatus.join(','));
                setSearchParams(next, { preventScrollReset: true });
              }}
            />
            <InvocationBatchActions
              schema={batchSchema}
              filters={filters}
              invocationIds={Array.from(selectedInvocationIds)}
            />
            <RefreshButton
              label="Refresh invocations"
              isFetching={isFetching || summary.isFetching}
              onClick={() => {
                if ((list.pages?.length ?? 0) > 1)
                  window.scrollTo({ top: 0, behavior: 'instant' });
                void refetch();
                void summary.refetch();
              }}
            />
          </ContentPanelToolbar>
          <ContentPanelBody className="pb-8">
            {(error || summary.error) && (
              <ContentPanelSection>
                <div className="px-4">
                  <ErrorBanner error={error ?? summary.error} />
                </div>
              </ContentPanelSection>
            )}
            <div className="border-b border-default/80 px-5 pt-8 pb-4">
              <div className="flex w-full flex-col gap-3">
                <VQueueStageSummaryBar
                  {...chartProps}
                  onFocusChange={(nextFocus) => {
                    const next = new URLSearchParams(listSearch);
                    if (nextFocus === 'all') next.delete('status');
                    else
                      next.set(
                        'status',
                        INVOCATION_STATUSES.filter(
                          (value) =>
                            completedStatuses.has(value) ===
                            (nextFocus === 'completed'),
                        ).join(','),
                      );
                    setSearchParams(next, { preventScrollReset: true });
                  }}
                  breakdownMode="exact"
                  canSampleBreakdown={false}
                  onBreakdownModeChange={() => undefined}
                  isFetching={summary.isFetching}
                />
                <VQueueStageLegend {...chartProps} isError={summary.isError} />
              </div>
            </div>
            <ContentPanelSection flush>
              <PanelTable
                aria-label="Tenant invocations"
                columns={columns}
                allowColumnSelection
                columnWidthsStorageKey="tenant-invocations-user-col-widths"
                items={tableItems}
                listKey={JSON.stringify(list.queryKey)}
                selectionMode="multiple"
                selectedKeys={selectedInvocationIds}
                disabledKeys={entryRowIds}
                onSelectionChange={(keys) =>
                  setSelectedIds(keys as Set<string>)
                }
                isLoading={isPending}
                numOfRows={8}
                rowDataAttributes={rowDataAttributes}
                getRowHref={(id) => ({
                  pathname: `${baseUrl}/invocations/${encodeURIComponent(String(id))}`,
                  search: listSearch.toString(),
                })}
                emptyPlaceholder={
                  error ? (
                    <EmptyState
                      icon={IconName.TriangleAlert}
                      intent="danger"
                      title="Couldn’t load invocations"
                    />
                  ) : (
                    <EmptyState
                      title={
                        clearFilters
                          ? 'No invocations match these filters'
                          : 'No invocations yet'
                      }
                      description={
                        clearFilters
                          ? undefined
                          : 'Invocations of this tenant will appear here.'
                      }
                      onClearFilters={clearFilters}
                    />
                  )
                }
                footer={
                  data && (
                    <div
                      role="status"
                      className="flex items-center justify-end gap-3 px-4 pt-3 text-xs text-muted"
                    >
                      <span>
                        {rows.length}{' '}
                        {rows.length === 1 ? 'invocation' : 'invocations'}
                        {list.hasNextPage
                          ? ' loaded'
                          : data.isPartial
                            ? ' shown. Narrow your filters to find older results.'
                            : ''}
                      </span>
                      {loadMoreState && (
                        <LoadMoreButton
                          state={loadMoreState}
                          onLoadMore={loadNextPage}
                        />
                      )}
                    </div>
                  )
                }
                rowClassName={(row) =>
                  isBatchBannerRow(row) || isVqueueEntry(row)
                    ? 'cursor-default'
                    : ''
                }
                renderCell={(row, column) =>
                  isBatchBannerRow(row) ? (
                    <BatchBannerCell
                      banner={row.batchBanner}
                      hasContent={!!column.isRowHeader}
                      onLoadMore={loadNextPage}
                    />
                  ) : isVqueueEntry(row) ? (
                    <VqueueEntryCell entry={row} column={column.id} />
                  ) : column.id === 'actions' ? (
                    <Cell overflow="visible">
                      <Actions invocation={row} />
                    </Cell>
                  ) : (
                    <InvocationTableCell
                      column={column.id}
                      row={row}
                      invocation={row}
                    />
                  )
                }
              />
            </ContentPanelSection>
          </ContentPanelBody>
        </ContentPanel>
      </div>
    </SnapshotTimeProvider>
  );
}

interface TenantFiltersProps {
  service: string;
  status: string[];
  onApply: (service: string, status: string[]) => void;
}

function TenantFilters({ service, status, onApply }: TenantFiltersProps) {
  return (
    <div className="mr-auto flex min-w-0 flex-wrap items-center gap-2">
      <ToolbarFilterChip
        item={
          new QueryClause(serviceSchema, {
            operation: 'EQUALS',
            value: service,
          })
        }
        emptyValueLabel="Any"
        valueClassName="max-w-52"
        onUpdate={({ value }) => onApply(String(value.value ?? ''), status)}
        showRemove={Boolean(service)}
        onRemove={() => {
          if (service) onApply('', status);
        }}
      />
      <ToolbarFilterChip
        item={new QueryClause(statusSchema, { operation: 'IN', value: status })}
        onUpdate={({ value }) =>
          onApply(service, Array.isArray(value.value) ? value.value : [])
        }
        showRemove={status.length > 0}
        onRemove={() => {
          if (status.length) onApply(service, []);
        }}
      />
    </div>
  );
}
