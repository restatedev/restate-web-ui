import { useFeatures } from '@restate/data-access-admin-api';
import { usesStatsTables } from '@restate/data-access-query';
import { useListVirtualObjectInstances } from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import {
  InvocationId,
  InvocationTableDate,
  InvocationTableLookContext,
} from '@restate/features-invocation-ui';
import {
  virtualObjectInstanceHref,
  type VirtualObjectInstanceIdentity,
  VirtualObjectInstanceTarget,
} from '@restate/features-virtual-object-instance';
import { useRestateContext } from '@restate/features-restate-context';
import { Button } from '@restate/ui-button';
import {
  ContentPanelBody,
  ContentPanelSection,
  ContentPanelToolbar,
} from '@restate/ui-content-panel';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner } from '@restate/ui-error';
import {
  AddFilterTrigger,
  ClearFiltersButton,
  FilterBuilder,
  FilterChip,
  QueryClause,
  QueryClauseType,
  useFilterBuilder,
} from '@restate/ui-filter-builder';
import { Icon, IconName } from '@restate/ui-icons';
import { getHrefWithQueryParams } from '@restate/ui-link';
import {
  Rail,
  RailLayout,
  RailMain,
  RailNav,
  RailNavPicker,
  type RailNavGroup,
  useIsRailVisible,
} from '@restate/ui-rail';
import {
  Cell,
  PanelTable,
  PanelTableQuickOpenCaption,
  type PanelTableColumn,
} from '@restate/ui-table';
import {
  InlineTooltip,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@restate/ui-tooltip';
import { formatNumber } from '@restate/util-intl';
import { PRESERVED_QUERY_PARAMS } from '@restate/util-panel';
import { useRecentVirtualObjectInstance } from '@restate/util-sidebar-nav';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import { useCallback, useMemo, useRef, useState } from 'react';
import { type SortDescriptor } from 'react-aria-components';
import { Form, useNavigate, useSearchParams } from 'react-router';
import {
  createVirtualObjectKeyFilter,
  readVirtualObjectFilters,
  toVirtualObjectFilters,
  VIRTUAL_OBJECT_FILTER_SCHEMA,
  writeVirtualObjectFilters,
} from './virtual-objects.filters';
import {
  type VirtualObjectOpenDraft,
  virtualObjectIdentityFromOpenDraft,
} from './virtual-objects.open';
import { VirtualObjectQuickOpen } from './VirtualObjectQuickOpen';

const SORT_QUERY_PARAM = 'sort';
const BACKLOG_SORT = 'backlog';
const NO_SORT = 'none';

const toolbarStyles = tv({
  slots: {
    root: 'flex w-full min-w-0 flex-wrap items-end justify-end gap-2',
    goTo: 'min-w-0 flex-[1_1_30rem]',
    form: 'min-w-0 flex-[1_1_16rem]',
    actions: 'flex shrink-0 items-end gap-2',
    refreshIcon: 'h-3.5 w-3.5',
  },
  variants: {
    isFetching: { true: { refreshIcon: 'animate-spin' } },
  },
});

type ColumnId = 'identity' | 'backlog' | 'lockHolder' | 'lockAcquired';
type VirtualObjectInstanceSummary =
  components['schemas']['VirtualObjectInstanceSummary'];
type VirtualObjectLockHolder = components['schemas']['VirtualObjectLockHolder'];

interface VirtualObjectInstanceRow extends VirtualObjectInstanceSummary {
  id: string;
}

function virtualObjectIdentity(
  service: string,
  instance: VirtualObjectInstanceRow,
): VirtualObjectInstanceIdentity {
  return {
    service,
    key: instance.key,
    ...(instance.scope !== undefined ? { scope: instance.scope } : {}),
  };
}

function virtualObjectInstanceRouteHref(
  baseUrl: string,
  identity: VirtualObjectInstanceIdentity,
  searchParams: URLSearchParams,
) {
  return getHrefWithQueryParams({
    href: virtualObjectInstanceHref(baseUrl, identity),
    preserveQueryParams: PRESERVED_QUERY_PARAMS,
    searchParams,
  });
}

function InFlightInstancesExplainer() {
  return (
    <InlineTooltip
      variant="indicator-button"
      title="Instances with in-flight invocations"
      ariaLabel="Explain which instances are listed"
      description={
        <p className="max-w-72 text-xs leading-4 text-faint">
          This list shows instances while they have in-flight invocations. Use
          “Go to instance” to open any other instance by key.
        </p>
      }
    >
      Instance
    </InlineTooltip>
  );
}

const identityColumn: PanelTableColumn<ColumnId> = {
  id: 'identity',
  name: <InFlightInstancesExplainer />,
  isRowHeader: true,
  minWidth: 200,
};

const statsIdentityColumn: PanelTableColumn<ColumnId> = {
  ...identityColumn,
  name: 'Instance',
};

const columns: PanelTableColumn<ColumnId>[] = [
  {
    id: 'backlog',
    name: 'Inbox',
    allowsSorting: true,
    preferredSortDirection: 'descending',
    sortDirections: ['descending'],
    defaultWidth: 160,
    minWidth: 120,
  },
  {
    id: 'lockHolder',
    name: 'Lock holder',
    defaultWidth: 184,
    minWidth: 150,
  },
];

const lockAcquiredColumn: PanelTableColumn<ColumnId> = {
  id: 'lockAcquired',
  name: 'Lock acquired',
  defaultWidth: 120,
  minWidth: 96,
};

const backlogMeterStyles = tv({
  slots: {
    root: 'flex w-full max-w-48 items-center gap-2 pr-2',
    track:
      'flex h-3 min-w-0 flex-1 overflow-hidden rounded-lg border border-default bg-muted p-0.5',
    fill: 'h-full rounded-full outline-1 transition-[width]',
    value:
      'min-w-5 shrink-0 text-right text-xs font-medium text-tertiary tabular-nums',
  },
  variants: {
    severity: {
      warning: {
        fill: 'bg-pending-emphasis outline-pending-strong',
      },
      alert: {
        fill: 'bg-danger-emphasis outline-danger-strong',
      },
    },
  },
});

function BacklogCell({
  backlog,
  maxBacklog,
}: {
  backlog: number;
  maxBacklog: number;
}) {
  if (backlog <= 0) {
    return (
      <span className="text-xs font-medium text-faint tabular-nums">0</span>
    );
  }

  const ratio = backlog / Math.max(maxBacklog, 1);
  const severity = ratio >= 0.5 ? 'alert' : 'warning';
  const { root, track, fill, value } = backlogMeterStyles({ severity });

  return (
    <div className={root()}>
      <div className={track()}>
        <div
          className={fill()}
          style={{
            width: `${Math.max(4, ratio * 100)}%`,
            minWidth: 4,
          }}
        />
      </div>
      <span className={value()}>{formatNumber(backlog)}</span>
    </div>
  );
}

function LockHolderCell({
  lockHolder,
}: {
  lockHolder?: VirtualObjectLockHolder;
}) {
  if (!lockHolder) {
    return <span className="text-subtle">—</span>;
  }
  if (lockHolder.kind === 'invocation') {
    return <InvocationId id={lockHolder.id} />;
  }
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Icon
        name={
          lockHolder.kind === 'state-mutation'
            ? IconName.Database
            : IconName.Security
        }
        size="md"
        tone="subtle"
      />
      <span className="shrink-0 text-sm text-tertiary">
        {lockHolder.kind === 'state-mutation' ? 'State mutation' : 'Other'}
      </span>
      <code className="truncate text-xs text-muted">{lockHolder.id}</code>
    </div>
  );
}

export function VirtualObjectInstances({
  service,
  serviceGroups = [],
  hasServices = true,
  isServicesPending = false,
  servicesError = null,
}: {
  service: string;
  serviceGroups?: RailNavGroup[];
  hasServices?: boolean;
  isServicesPending?: boolean;
  servicesError?: Error | null;
}) {
  const isRailVisible = useIsRailVisible();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { baseUrl } = useRestateContext();
  const recentVirtualObject = useRecentVirtualObjectInstance(baseUrl);
  const features = useFeatures();
  const listsFromStats = usesStatsTables({ features });
  const searchString = searchParams.toString();
  const committedFilters = useMemo(
    () =>
      readVirtualObjectFilters(
        new URLSearchParams(searchString),
        VIRTUAL_OBJECT_FILTER_SCHEMA,
      ),
    [searchString],
  );
  const filterQuery = useFilterBuilder(committedFilters);
  const formRef = useRef<HTMLFormElement | null>(null);
  const [openVirtualObjectDraft, setOpenVirtualObjectDraft] =
    useState<VirtualObjectOpenDraft>({ key: '', scope: '' });
  const submitTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Removing a filter updates the list before this callback runs, but the
  // current render still exposes the old items. Defer submission until React
  // commits the removal so the URL is written from the updated list.
  // TODO: Have FilterBuilder provide the next items and remove this timer.
  const scheduleSubmit = useCallback(() => {
    clearTimeout(submitTimerRef.current);
    submitTimerRef.current = setTimeout(
      () => formRef.current?.requestSubmit(),
      0,
    );
  }, []);
  const filters = useMemo(
    () => toVirtualObjectFilters(committedFilters),
    [committedFilters],
  );
  const hasFilters = filters.length > 0;
  const applyKeyFilter = useCallback(
    (input: string) => {
      const clause = createVirtualObjectKeyFilter(input);
      if (!clause) return false;
      if (filterQuery.getItem(clause.id)) {
        filterQuery.update(clause.id, clause);
      } else {
        filterQuery.append(clause);
      }
      scheduleSubmit();
      return true;
    },
    [filterQuery, scheduleSubmit],
  );
  const renderFilterOption = useCallback(
    (item: QueryClause<QueryClauseType>) => (
      <div className="flex items-baseline gap-2">
        <span>{item.label}</span>
        <span className="font-mono text-xs opacity-60">
          {item.operations.map((operation) => operation.label).join(' / ')}
        </span>
      </div>
    ),
    [],
  );
  const confirmOpenVirtualObject = useCallback(() => {
    if (!service) return;
    const identity = virtualObjectIdentityFromOpenDraft(
      service,
      openVirtualObjectDraft,
    );
    if (!identity) return;
    navigate(virtualObjectInstanceRouteHref(baseUrl, identity, searchParams));
  }, [baseUrl, navigate, openVirtualObjectDraft, searchParams, service]);
  const sortParam = searchParams.get(SORT_QUERY_PARAM);

  const handleBacklogSortChange = (descriptor: SortDescriptor | undefined) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (descriptor) {
          next.set(SORT_QUERY_PARAM, BACKLOG_SORT);
        } else {
          next.set(SORT_QUERY_PARAM, NO_SORT);
        }
        return next;
      },
      { preventScrollReset: true },
    );
  };

  const {
    data,
    dataUpdatedAt,
    error: instancesError,
    isFetching: isInstancesFetching,
    refetch: refetchInstances,
  } = useListVirtualObjectInstances(
    service,
    {
      ...(recentVirtualObject?.service === service
        ? {
            candidates: [
              {
                key: recentVirtualObject.key,
                ...(recentVirtualObject.scope !== undefined
                  ? { scope: recentVirtualObject.scope }
                  : {}),
              },
            ],
          }
        : {}),
      ...(filters.length > 0 ? { filters } : {}),
      ...(sortParam === BACKLOG_SORT
        ? { sort: { field: BACKLOG_SORT, order: 'DESC' as const } }
        : sortParam === NO_SORT
          ? { sort: null }
          : {}),
    },
    {
      enabled: Boolean(service),
      refetchOnMount: true,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: 0,
    },
  );
  const sortByBacklog = data
    ? data.sort?.field === BACKLOG_SORT
    : sortParam === BACKLOG_SORT;
  const sortDescriptor: SortDescriptor | undefined = sortByBacklog
    ? { column: 'backlog', direction: 'descending' }
    : undefined;
  const error = servicesError ?? instancesError;
  const items = useMemo<VirtualObjectInstanceRow[]>(
    () =>
      (data?.rows ?? []).map((row) => ({
        ...row,
        id: JSON.stringify([row.key, row.scope]),
      })),
    [data?.rows],
  );
  const maxBacklog = useMemo(
    () => items.reduce((maximum, item) => Math.max(maximum, item.backlog), 0),
    [items],
  );
  const hasRecentItem = items.some(
    ({ key, scope }) =>
      recentVirtualObject?.service === service &&
      recentVirtualObject.key === key &&
      recentVirtualObject.scope === scope,
  );
  const visibleColumns = useMemo(
    () => [
      listsFromStats ? statsIdentityColumn : identityColumn,
      ...columns,
      lockAcquiredColumn,
    ],
    [listsFromStats],
  );
  const isLoading =
    isServicesPending || (Boolean(service) && isInstancesFetching);
  const toolbar = toolbarStyles({ isFetching: isInstancesFetching });
  return (
    <>
      <ContentPanelToolbar variant="search">
        <div className={toolbar.root()}>
          {!isRailVisible && (
            <RailNavPicker
              groups={serviceGroups}
              selectedId={service}
              aria-label="Virtual Object"
            />
          )}
          <PanelTableQuickOpenCaption
            placement="toolbar"
            className={toolbar.goTo()}
          >
            <VirtualObjectQuickOpen
              draft={openVirtualObjectDraft}
              disabled={!service}
              onChange={setOpenVirtualObjectDraft}
              onOpen={confirmOpenVirtualObject}
              service={service}
            />
          </PanelTableQuickOpenCaption>
          <Form
            ref={formRef}
            className={toolbar.form()}
            onSubmit={(event) => {
              event.preventDefault();
              const next = writeVirtualObjectFilters(
                searchParams,
                filterQuery.items,
              );
              setSearchParams(next, { preventScrollReset: true });
            }}
          >
            <FilterBuilder
              query={filterQuery}
              schema={VIRTUAL_OBJECT_FILTER_SCHEMA}
              multiple
            >
              <AddFilterTrigger
                variant="toolbar"
                placeholder="Filter Virtual Objects…"
                title="Virtual Object filters"
                disabled={!service}
                onInputSubmit={applyKeyFilter}
                onItemRemove={scheduleSubmit}
                renderOption={renderFilterOption}
              >
                {(props) => (
                  <FilterChip
                    {...props}
                    appearance="light"
                    showRemove
                    popoverPlacement="bottom"
                  />
                )}
              </AddFilterTrigger>
            </FilterBuilder>
          </Form>
          <div className={toolbar.actions()}>
            {hasFilters && (
              <ClearFiltersButton
                onClear={() =>
                  setSearchParams(writeVirtualObjectFilters(searchParams, []), {
                    preventScrollReset: true,
                  })
                }
              />
            )}
            <Tooltip>
              <TooltipTrigger>
                <Button
                  type="button"
                  variant="icon"
                  aria-label={
                    isInstancesFetching
                      ? 'Refreshing Virtual Objects'
                      : 'Refresh Virtual Objects'
                  }
                  size="sm"
                  onClick={() => void refetchInstances()}
                  disabled={!service || isInstancesFetching}
                >
                  <Icon
                    name={IconName.Retry}
                    className={toolbar.refreshIcon()}
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent size="sm">Refresh Virtual Objects</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </ContentPanelToolbar>
      <ContentPanelBody>
        <RailLayout>
          {(isServicesPending || hasServices) && (
            <Rail
              aria-label="Virtual Objects"
              resizeLabel="Resize Virtual Objects"
            >
              <RailNav
                groups={serviceGroups}
                selectedId={service}
                isLoading={isServicesPending}
                searchLabel="Find a Virtual Object"
                emptyLabel={(query) => <>No Virtual Object matches “{query}”</>}
              />
            </Rail>
          )}
          <RailMain bottomSpace>
            <ContentPanelSection flush>
              <SnapshotTimeProvider lastSnapshot={dataUpdatedAt}>
                <InvocationTableLookContext.Provider value="compact">
                  <InvocationTableLookContext.Provider value="compact">
                    <PanelTable
                      aria-label="Virtual Object instances"
                      columns={visibleColumns}
                      columnWidthsStorageKey="virtual-object-instances-user-col-widths-v2"
                      items={items}
                      isLoading={isLoading}
                      numOfRows={Math.max(items.length, 6)}
                      bodyDependencies={[
                        service,
                        searchString,
                        sortByBacklog,
                        maxBacklog,
                        isInstancesFetching,
                        error,
                      ]}
                      sortDescriptor={sortDescriptor}
                      onSortChange={handleBacklogSortChange}
                      onRowAction={(rowId) => {
                        const item = items.find(
                          ({ id }) => id === String(rowId),
                        );
                        if (item) {
                          navigate(
                            virtualObjectInstanceRouteHref(
                              baseUrl,
                              virtualObjectIdentity(service, item),
                              searchParams,
                            ),
                          );
                        }
                      }}
                      emptyPlaceholder={
                        error ? (
                          <EmptyState
                            icon={IconName.TriangleAlert}
                            intent="danger"
                            title="Couldn’t load Virtual Objects"
                          >
                            <ErrorBanner error={error} className="w-full" />
                          </EmptyState>
                        ) : !hasServices ? (
                          <EmptyState
                            icon={IconName.VirtualObject}
                            title="No Virtual Objects registered"
                            description="Registered Virtual Object services will appear here."
                          />
                        ) : (
                          <EmptyState
                            icon={
                              hasFilters
                                ? IconName.Search
                                : IconName.VirtualObject
                            }
                            title={
                              listsFromStats
                                ? hasFilters
                                  ? 'No Virtual Objects match this filter'
                                  : 'No Virtual Objects'
                                : hasFilters
                                  ? 'No Virtual Objects with in-flight invocations match this filter'
                                  : 'No Virtual Objects with in-flight invocations'
                            }
                            description={
                              hasFilters
                                ? 'Try adjusting the active filters.'
                                : listsFromStats
                                  ? 'Virtual Objects appear here once they have invocations. Use “Go to instance” to open one by key.'
                                  : 'Virtual Objects appear here while they have in-flight invocations. Use “Go to instance” to open one by key.'
                            }
                          />
                        )
                      }
                      renderCell={(item, column) => {
                        if (column.id === 'backlog') {
                          return (
                            <Cell>
                              <BacklogCell
                                backlog={item.backlog}
                                maxBacklog={maxBacklog}
                              />
                            </Cell>
                          );
                        }
                        if (column.id === 'lockHolder') {
                          return (
                            <Cell overflow="visible">
                              <LockHolderCell lockHolder={item.lockHolder} />
                            </Cell>
                          );
                        }
                        if (column.id === 'lockAcquired') {
                          return (
                            <Cell>
                              {item.lockHolder?.acquiredAt ? (
                                <InvocationTableDate
                                  value={item.lockHolder.acquiredAt}
                                  tooltipTitle="Lock acquired at"
                                />
                              ) : (
                                <span className="text-subtle">—</span>
                              )}
                            </Cell>
                          );
                        }
                        const identity = virtualObjectIdentity(service, item);
                        return (
                          <Cell overflow="visible">
                            <VirtualObjectInstanceTarget
                              identity={identity}
                              href={virtualObjectInstanceRouteHref(
                                baseUrl,
                                identity,
                                searchParams,
                              )}
                              showService={false}
                            />
                          </Cell>
                        );
                      }}
                    />
                  </InvocationTableLookContext.Provider>
                </InvocationTableLookContext.Provider>
              </SnapshotTimeProvider>
              {data && (
                <div className="flex justify-end px-4 pt-3 pb-2 text-xs text-subtle">
                  {data.truncated ? (
                    <span>
                      Showing the{' '}
                      <span className="font-medium text-tertiary">
                        {items.length}
                      </span>{' '}
                      {hasRecentItem
                        ? 'instances including the last visited; more exist.'
                        : sortByBacklog
                          ? 'highest-backlog instances; more exist.'
                          : 'instances; more exist.'}
                    </span>
                  ) : (
                    <span>
                      <span className="font-medium text-tertiary">
                        {items.length}
                      </span>{' '}
                      {items.length === 1 ? 'instance' : 'instances'}
                    </span>
                  )}
                </div>
              )}
            </ContentPanelSection>
          </RailMain>
        </RailLayout>
      </ContentPanelBody>
    </>
  );
}
