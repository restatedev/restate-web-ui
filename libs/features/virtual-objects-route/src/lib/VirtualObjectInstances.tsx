import {
  useFindVirtualObjects,
  useServiceCatalog,
} from '@restate/data-access-admin-api-hooks';
import { InvocationTableLookContext } from '@restate/features-invocation-ui';
import {
  BatchBannerCell,
  type BatchBannerRow,
  isBatchBannerRow,
  LoadMoreButton,
  type LoadMoreState,
  RefreshButton,
  SortMenu,
  type SortMenuItem,
  withBatchBanners,
} from '@restate/features-invocations-route';
import { useRestateContext } from '@restate/features-restate-context';
import {
  canExpandState,
  expandedStateIds,
  StateEntryRows,
  StatePreviewContent,
  StateRowActions,
  StateRowKey,
  withStateValueFilter,
} from '@restate/features-state-object-route';
import {
  virtualObjectInstanceHref,
  type VirtualObjectInstanceIdentity,
  VirtualObjectInstanceTarget,
} from '@restate/features-virtual-object-instance';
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
  FilterBuilder,
  useFilterBuilder,
} from '@restate/ui-filter-builder';
import { IconName } from '@restate/ui-icons';
import { getHrefWithQueryParams, Link } from '@restate/ui-link';
import {
  Rail,
  RailLayout,
  RailMain,
  RailNav,
  RailNavPicker,
  useIsRailVisible,
} from '@restate/ui-rail';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import { formatNumber } from '@restate/util-intl';
import { PRESERVED_QUERY_PARAMS } from '@restate/util-panel';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Key, type SortDescriptor } from 'react-aria-components';
import { Form, useNavigate, useSearchParams } from 'react-router';
import {
  useTracksObjectStatus,
  useVirtualObjectList,
  type VirtualObjectRow,
} from './useVirtualObjectList';
import {
  ALL_SERVICES,
  ALL_STATUSES,
  formatAtLeast,
  useVirtualObjectServiceNav,
  useVirtualObjectStatusNav,
} from './useVirtualObjectNav';
import {
  LastActivityContent,
  VirtualObjectStatusContent,
} from './VirtualObjectCells';
import {
  createVirtualObjectKeyFilter,
  getFilteredObject,
  preferFilteredScope,
  readVirtualObjectFilters,
  toVirtualObjectFilters,
  VIRTUAL_OBJECT_FILTER_SCHEMA,
  writeVirtualObjectFilters,
} from './virtual-objects.filters';
import {
  readVirtualObjectSort,
  readVirtualObjectStatus,
  SERVICE_QUERY_PARAM,
  toVirtualObjectSort,
  VIRTUAL_OBJECT_SORT_FIELDS,
  type VirtualObjectSort,
  withVirtualObjectSort,
} from './virtual-objects.search';

type ColumnId =
  | 'key'
  | 'status'
  | VirtualObjectSort['field']
  | 'state'
  | 'actions';

const COLUMNS: PanelTableColumn<ColumnId>[] = [
  {
    id: 'key',
    name: 'Key',
    isRowHeader: true,
    defaultWidth: 196,
    minWidth: 150,
  },
  {
    id: 'status',
    name: 'Status',
    defaultWidth: 172,
    minWidth: 120,
  },
  {
    id: 'inbox',
    name: 'Inbox',
    defaultWidth: 68,
    minWidth: 64,
    allowsSorting: true,
    preferredSortDirection: 'descending',
  },
  {
    id: 'last_enqueued_at',
    name: 'Last activity',
    defaultWidth: 112,
    minWidth: 108,
    allowsSorting: true,
    preferredSortDirection: 'descending',
  },
  {
    id: 'state',
    name: 'State',
    defaultWidth: '1fr',
    minWidth: 112,
  },
  {
    id: 'actions',
    name: 'Actions',
    hideLabel: true,
    width: 40,
  },
];

const COLUMNS_WITHOUT_STATUS = new Set<ColumnId>(['key', 'state', 'actions']);

function getColumns(showsService: boolean, tracksStatus: boolean) {
  return COLUMNS.filter(
    ({ id }) => tracksStatus || COLUMNS_WITHOUT_STATUS.has(id),
  ).map((column) =>
    showsService && column.id === 'key'
      ? { ...column, defaultWidth: 244 }
      : column,
  );
}

const SORT_ITEMS: SortMenuItem<VirtualObjectSort['field']>[] = [
  ...VIRTUAL_OBJECT_SORT_FIELDS,
];

const toolbarStyles = tv({
  slots: {
    root: 'flex w-full min-w-0 flex-wrap items-start justify-end gap-2',
    form: 'min-w-0 flex-[1_1_10rem]',
    actions: 'flex shrink-0 items-center gap-2',
  },
});

const tableStyles = tv({
  slots: {
    row: 'bg-transparent [content-visibility:auto]',
    inbox: 'text-xs font-medium text-tertiary tabular-nums',
    none: 'text-subtle',
    error: 'w-full',
    openObject: 'max-w-full',
    openObjectLabel: 'block max-w-full truncate',
    footer:
      'flex items-center justify-end gap-3 px-4 pt-3 pb-2 text-xs text-subtle',
    loadError: 'flex items-center gap-2',
    footerCount: 'font-medium text-tertiary',
  },
  variants: {
    isBanner: { true: { row: 'cursor-default' } },
  },
});

export interface VirtualObjectInstancesProps {
  service?: string;
}

export function VirtualObjectInstances({
  service: fixedService,
}: VirtualObjectInstancesProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { baseUrl } = useRestateContext();
  const isRailVisible = useIsRailVisible();
  const {
    data: serviceData,
    isPending: isCatalogPending,
    error: catalogError,
  } = useServiceCatalog();
  const isServicesPending = !fixedService && isCatalogPending;
  const servicesError = fixedService ? null : catalogError;
  const services = useMemo(
    () =>
      fixedService
        ? [fixedService]
        : Array.from(serviceData.values())
            .filter(({ ty }) => ty === 'VirtualObject')
            .map(({ name }) => name)
            .sort((a, b) => a.localeCompare(b)),
    [fixedService, serviceData],
  );
  const requestedService =
    fixedService ?? searchParams.get(SERVICE_QUERY_PARAM) ?? ALL_SERVICES;
  const showsService =
    !fixedService && (!requestedService || services.length <= 1);
  const isUnknownService =
    Boolean(requestedService) &&
    !services.includes(requestedService) &&
    !isServicesPending &&
    !servicesError;
  const shownServices = useMemo(
    () =>
      requestedService
        ? services.filter((name) => name === requestedService)
        : services,
    [requestedService, services],
  );

  const searchString = searchParams.toString();
  const committedFilters = useMemo(
    () => readVirtualObjectFilters(new URLSearchParams(searchString)),
    [searchString],
  );
  const filterQuery = useFilterBuilder(committedFilters);
  const formRef = useRef<HTMLFormElement | null>(null);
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
  const applyFilters = useCallback(
    (clauses: typeof committedFilters) =>
      setSearchParams(
        (current) => writeVirtualObjectFilters(current, clauses),
        { preventScrollReset: true },
      ),
    [setSearchParams],
  );
  const { filters, stateFilters } = useMemo(
    () => toVirtualObjectFilters(committedFilters),
    [committedFilters],
  );
  const hasFilters = committedFilters.length > 0;
  const tracksStatus = useTracksObjectStatus();
  const status = tracksStatus
    ? readVirtualObjectStatus(searchParams)
    : undefined;
  const isFiltered = hasFilters || status !== undefined;
  const sort = readVirtualObjectSort(searchParams);
  const sortDescriptor: SortDescriptor = {
    column: sort.field,
    direction: sort.order === 'ASC' ? 'ascending' : 'descending',
  };
  const changeSort = (next: VirtualObjectSort) =>
    setSearchParams((current) => withVirtualObjectSort(current, next), {
      preventScrollReset: true,
    });

  const areServicesUnknown =
    services.length === 0 && (isServicesPending || servicesError !== null);
  const list = useVirtualObjectList({
    services: areServicesUnknown ? undefined : shownServices,
    filters,
    stateFilters,
    status,
    sort,
    tracksStatus,
  });
  const { rows, states, counts, loadMore, refetch } = list;
  const error = servicesError ?? list.error ?? list.pastRetentionError;
  const loadError = error
    ? 'Couldn’t load all instances'
    : list.countsError
      ? 'Couldn’t load all counts'
      : undefined;

  const statusGroups = useVirtualObjectStatusNav({
    counts: list.counts,
    isCountsPending: isServicesPending || list.isCountsPending,
    isPartial: list.isPartial,
  });
  const serviceGroups = useVirtualObjectServiceNav(services);
  const hasServiceNav =
    !fixedService && (isServicesPending || services.length > 1);

  const rowHref = useCallback(
    (row: VirtualObjectInstanceIdentity) =>
      getHrefWithQueryParams({
        href: virtualObjectInstanceHref(baseUrl, row),
        preserveQueryParams: PRESERVED_QUERY_PARAMS,
        searchParams: new URLSearchParams(searchString),
      }),
    [baseUrl, searchString],
  );
  const filterByValue = useCallback(
    (stateKey: string, value: string) =>
      applyFilters(withStateValueFilter(committedFilters, stateKey, value)),
    [applyFilters, committedFilters],
  );
  const findObjects = useFindVirtualObjects();
  const [isOpening, setIsOpening] = useState(false);
  const openRequestRef = useRef(0);
  useEffect(
    () => () => {
      openRequestRef.current += 1;
      setIsOpening(false);
    },
    [fixedService, searchString],
  );
  const openOrFilter = useCallback(
    (input: string) => {
      const clause = createVirtualObjectKeyFilter(input);
      if (!clause) return false;
      openRequestRef.current += 1;
      const request = openRequestRef.current;
      setIsOpening(true);
      void findObjects(shownServices, input.trim())
        .catch(() => [])
        .then((matches) => {
          if (request !== openRequestRef.current) return;
          setIsOpening(false);
          const [match, ...others] = preferFilteredScope(matches, filters);
          if (match && others.length === 0) {
            navigate(rowHref(match));
          } else {
            applyFilters([
              ...committedFilters.filter(({ id }) => id !== clause.id),
              clause,
            ]);
          }
        });
      return true;
    },
    [
      applyFilters,
      committedFilters,
      filters,
      findObjects,
      navigate,
      rowHref,
      shownServices,
    ],
  );

  const [openKeys, setOpenKeys] = useState<Set<Key>>(() => new Set());
  const expandedKeys = useMemo(
    () => expandedStateIds(openKeys, states),
    [openKeys, states],
  );

  const loadMoreState = useMemo<LoadMoreState | undefined>(
    () =>
      list.hasNextPage
        ? {
            isAvailable: true,
            isLoading: list.isLoadingMore,
            isBusy: list.isFetching && !list.isLoadingMore,
            isPaused: false,
            error: list.loadMoreError,
          }
        : undefined,
    [list.hasNextPage, list.isFetching, list.isLoadingMore, list.loadMoreError],
  );
  const tableItems = useMemo<(VirtualObjectRow | BatchBannerRow)[]>(
    () => withBatchBanners(list.pages, loadMoreState),
    [list.pages, loadMoreState],
  );
  const bannerIds = useMemo(
    () => tableItems.filter(isBatchBannerRow).map(({ id }) => id),
    [tableItems],
  );
  const filteredObject = getFilteredObject(shownServices, filters);
  const shownTotal = status ? counts?.byStatus[status] : counts?.total;

  const columns = useMemo(
    () => getColumns(showsService, tracksStatus),
    [showsService, tracksStatus],
  );
  const columnSet = `virtual-objects${showsService ? '-all' : ''}${tracksStatus ? '' : '-without-status'}`;

  const toolbar = toolbarStyles();
  const s = tableStyles();

  return (
    <>
      <ContentPanelToolbar variant="search">
        <div className={toolbar.root()}>
          {!isRailVisible && (
            <>
              {tracksStatus && (
                <RailNavPicker
                  groups={statusGroups}
                  selectedId={status ?? ALL_STATUSES}
                  aria-label="Status"
                />
              )}
              {hasServiceNav && (
                <RailNavPicker
                  groups={serviceGroups}
                  selectedId={requestedService}
                  aria-label="Service"
                />
              )}
            </>
          )}
          <Form
            ref={formRef}
            className={toolbar.form()}
            onSubmit={(event) => {
              event.preventDefault();
              applyFilters(filterQuery.items);
            }}
          >
            <FilterBuilder
              query={filterQuery}
              schema={VIRTUAL_OBJECT_FILTER_SCHEMA}
              multiple
            >
              <AddFilterTrigger
                variant="toolbar"
                align="start"
                placeholder="Filter, or open by key…"
                title="Virtual Object filters"
                onInputSubmit={openOrFilter}
                onItemRemove={scheduleSubmit}
                onClear={hasFilters ? () => applyFilters([]) : undefined}
              />
            </FilterBuilder>
          </Form>
          <div className={toolbar.actions()}>
            {tracksStatus && (
              <SortMenu
                variant="toolbar"
                field={sort.field}
                order={sort.order}
                items={SORT_ITEMS}
                onFieldChange={(field) => changeSort({ ...sort, field })}
                onOrderChange={(order) => changeSort({ ...sort, order })}
              />
            )}
            <RefreshButton
              isFetching={list.isFetching || isOpening}
              label="Refresh Virtual Objects"
              onClick={() => void refetch()}
            />
          </div>
        </div>
      </ContentPanelToolbar>
      <ContentPanelBody>
        <RailLayout>
          {(tracksStatus || hasServiceNav) && (
            <Rail aria-label="Filters" resizeLabel="Resize filters">
              {tracksStatus && (
                <RailNav
                  variant="filter"
                  groups={statusGroups}
                  selectedId={status ?? ALL_STATUSES}
                />
              )}
              {hasServiceNav && (
                <RailNav
                  variant="filter"
                  groups={serviceGroups}
                  selectedId={requestedService}
                  isLoading={isServicesPending}
                  searchLabel="Find a service"
                  emptyLabel={(query) => <>No service matches “{query}”</>}
                />
              )}
            </Rail>
          )}
          <RailMain bottomSpace>
            <ContentPanelSection flush>
              <SnapshotTimeProvider lastSnapshot={list.dataUpdatedAt}>
                <InvocationTableLookContext.Provider value="compact">
                  <PanelTable
                    key={columnSet}
                    aria-label="Virtual Objects"
                    columns={columns}
                    columnWidthsStorageKey={`${columnSet}-user-col-widths-v3`}
                    sortDescriptor={sortDescriptor}
                    onSortChange={(descriptor) =>
                      changeSort(toVirtualObjectSort(descriptor))
                    }
                    items={tableItems}
                    disabledKeys={bannerIds}
                    treeColumn="key"
                    expandedKeys={expandedKeys}
                    onExpandedChange={(keys) => setOpenKeys(new Set(keys))}
                    renderChildRows={(row, tableColumns) => {
                      if (isBatchBannerRow(row)) return null;
                      const state = states.get(row.id);
                      if (!canExpandState(state)) return null;
                      return (
                        <StateEntryRows
                          rowId={row.id}
                          service={row.service}
                          serviceKey={row.key}
                          scope={row.scope}
                          state={state}
                          columns={tableColumns}
                          isExpanded={expandedKeys.has(row.id)}
                          onFilter={filterByValue}
                        />
                      );
                    }}
                    rowClassName={(row) =>
                      s.row({ isBanner: isBatchBannerRow(row) })
                    }
                    isLoading={isServicesPending || list.isPending}
                    numOfRows={Math.max(rows.length, 6)}
                    bodyDependencies={[
                      searchString,
                      error,
                      isUnknownService,
                      expandedKeys,
                      states,
                    ]}
                    rowDependencies={[expandedKeys, states]}
                    onRowAction={(rowId) => {
                      const row = rows.find(({ id }) => id === rowId);
                      if (row) navigate(rowHref(row));
                    }}
                    emptyPlaceholder={
                      error ? (
                        <EmptyState
                          icon={IconName.TriangleAlert}
                          intent="danger"
                          title="Couldn’t load Virtual Objects"
                        >
                          <ErrorBanner error={error} className={s.error()} />
                        </EmptyState>
                      ) : isUnknownService ? (
                        <EmptyState
                          icon={IconName.VirtualObject}
                          title={`No Virtual Object service named “${requestedService}”`}
                          description="It may have been renamed, or its deployment was removed."
                        />
                      ) : isFiltered ? (
                        <EmptyState
                          icon={IconName.Search}
                          title="No Virtual Objects match this filter"
                          description="Try adjusting the active filters."
                        >
                          {filteredObject && (
                            <Link
                              variant="secondary-button"
                              href={rowHref(filteredObject)}
                              className={s.openObject()}
                            >
                              <span className={s.openObjectLabel()}>
                                Open “{filteredObject.key}”
                              </span>
                            </Link>
                          )}
                        </EmptyState>
                      ) : services.length > 0 ? (
                        <EmptyState
                          icon={IconName.VirtualObject}
                          title="No Virtual Objects yet"
                          description="A Virtual Object appears here after its first invocation."
                        />
                      ) : (
                        <EmptyState
                          icon={IconName.VirtualObject}
                          title="No Virtual Objects registered"
                          description="Registered Virtual Object services will appear here."
                        />
                      )
                    }
                    renderCell={(row, column) => {
                      if (isBatchBannerRow(row)) {
                        return (
                          <BatchBannerCell
                            key={column.id}
                            banner={row.batchBanner}
                            hasContent={column.id === 'key'}
                            onLoadMore={loadMore}
                          />
                        );
                      }
                      const state = states.get(row.id);
                      switch (column.id) {
                        case 'status':
                          return (
                            <Cell>
                              <VirtualObjectStatusContent row={row} />
                            </Cell>
                          );
                        case 'inbox':
                          return (
                            <Cell>
                              {row.inbox > 0 ? (
                                <span className={s.inbox()}>
                                  {formatNumber(row.inbox)}
                                </span>
                              ) : (
                                <span className={s.none()}>—</span>
                              )}
                            </Cell>
                          );
                        case 'last_enqueued_at':
                          return (
                            <Cell>
                              <LastActivityContent row={row} />
                            </Cell>
                          );
                        case 'state':
                          return (
                            <Cell>
                              {!expandedKeys.has(row.id) && (
                                <StatePreviewContent state={state} />
                              )}
                            </Cell>
                          );
                        case 'actions':
                          return (
                            <Cell overflow="visible">
                              <StateRowActions
                                service={row.service}
                                serviceKey={row.key}
                                scope={row.scope}
                                hasState={state?.status !== 'empty'}
                              />
                            </Cell>
                          );
                        default:
                          return (
                            <Cell overflow="visible">
                              <StateRowKey state={state}>
                                <VirtualObjectInstanceTarget
                                  identity={row}
                                  href={rowHref(row)}
                                  showService={showsService}
                                  density="tight"
                                  containerClassName="max-w-full min-w-0"
                                />
                              </StateRowKey>
                            </Cell>
                          );
                      }
                    }}
                  />
                </InvocationTableLookContext.Provider>
              </SnapshotTimeProvider>
              {rows.length > 0 && (
                <div className={s.footer()}>
                  {loadMoreState && (
                    <LoadMoreButton
                      state={loadMoreState}
                      onLoadMore={loadMore}
                    />
                  )}
                  {loadError && (
                    <span className={s.loadError()}>
                      {loadError}
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => void refetch()}
                      >
                        Retry
                      </Button>
                    </span>
                  )}
                  <span>
                    <span className={s.footerCount()}>
                      {formatNumber(rows.length)}
                    </span>{' '}
                    {shownTotal !== undefined && (
                      <>
                        of{' '}
                        <span className={s.footerCount()}>
                          {formatAtLeast(shownTotal, list.isPartial(status))}
                        </span>{' '}
                      </>
                    )}
                    {(shownTotal ?? rows.length) === 1
                      ? 'instance'
                      : 'instances'}
                  </span>
                </div>
              )}
            </ContentPanelSection>
          </RailMain>
        </RailLayout>
      </ContentPanelBody>
    </>
  );
}
