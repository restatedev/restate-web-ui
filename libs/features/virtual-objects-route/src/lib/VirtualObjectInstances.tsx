import {
  useFindVirtualObjects,
  useServiceCatalog,
} from '@restate/data-access-admin-api-hooks';
import { InvocationTableLookContext } from '@restate/features-invocation-ui';
import {
  SortMenu,
  type SortMenuItem,
} from '@restate/features-invocations-route';
import { useRestateContext } from '@restate/features-restate-context';
import { omitScopeField, toScopeFilters } from '@restate/util-scope';
import {
  ALL_SERVICES,
  ALL_STATUSES,
  expandedRowIds,
  getFilteredObject,
  getScopeFilters,
  readStatus,
  SERVICE_QUERY_PARAM,
  StateEntryRows,
  StateRowActions,
  StateRowKey,
  useServiceNav,
  useStatusNav,
  writeObjectFilters,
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
  RefreshButton,
} from '@restate/ui-content-panel';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner, QueryErrorNotice } from '@restate/ui-error';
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
import {
  BatchBannerCell,
  Cell,
  isBatchBannerRow,
  LoadMoreButton,
  PanelTable,
  type PanelTableColumn,
} from '@restate/ui-table';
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
} from './useVirtualObjectList';
import {
  LastActivityContent,
  VirtualObjectStatusContent,
} from './VirtualObjectCells';
import {
  createVirtualObjectKeyFilter,
  readVirtualObjectFilters,
  toVirtualObjectFilters,
  VIRTUAL_OBJECT_FILTER_SCHEMA,
} from './virtual-objects.filters';
import {
  readVirtualObjectSort,
  toVirtualObjectSort,
  VIRTUAL_OBJECT_SORT_FIELDS,
  VIRTUAL_OBJECT_STATUSES,
  type VirtualObjectSort,
  withVirtualObjectSort,
} from './virtual-objects.search';

type ColumnId = 'key' | 'status' | VirtualObjectSort['field'] | 'actions';

const COLUMNS: PanelTableColumn<ColumnId>[] = [
  {
    id: 'key',
    name: 'Key',
    isRowHeader: true,
    defaultWidth: '2fr',
    minWidth: 150,
  },
  {
    id: 'status',
    name: 'Status',
    defaultWidth: '1fr',
    minWidth: 120,
  },
  {
    id: 'inbox',
    name: 'Inbox',
    numeric: true,
    defaultWidth: 68,
    minWidth: 64,
    allowsSorting: true,
    preferredSortDirection: 'descending',
    sortDirections: ['descending'],
  },
  {
    id: 'last_enqueued_at',
    name: 'Last activity',
    defaultWidth: 128,
    minWidth: 120,
    allowsSorting: true,
    preferredSortDirection: 'descending',
  },
  {
    id: 'actions',
    name: 'Actions',
    hideLabel: true,
    width: 40,
  },
];

const COLUMNS_WITHOUT_STATUS = new Set<ColumnId>(['key', 'actions']);

function getColumns(showsService: boolean, tracksStatus: boolean) {
  return COLUMNS.filter(
    ({ id }) => tracksStatus || COLUMNS_WITHOUT_STATUS.has(id),
  ).map((column): PanelTableColumn<ColumnId> => {
    if (column.id === 'key') {
      return {
        ...column,
        ...(showsService && { minWidth: 220 }),
        ...(!tracksStatus && { defaultWidth: 320 }),
      };
    }
    if (column.id === 'actions' && !tracksStatus) {
      return { ...column, width: undefined, defaultWidth: '1fr', minWidth: 40 };
    }
    return column;
  });
}

const SORT_ITEMS: SortMenuItem<VirtualObjectSort['field']>[] = [
  ...VIRTUAL_OBJECT_SORT_FIELDS,
];

const toolbarStyles = tv({
  slots: {
    form: 'min-w-0 flex-[1_1_10rem] max-sm:basis-32',
    actions: 'flex shrink-0 items-center gap-2',
  },
});

const tableStyles = tv({
  slots: {
    row: 'bg-transparent [content-visibility:auto]',
    inbox: 'text-xs font-medium tabular-nums',
    error: 'w-full',
    refreshError: 'mx-4 mt-[calc(1.25rem+var(--cp-toolbar-tuck,0px))]',
    openObject: 'max-w-full',
    openObjectLabel: 'block max-w-full truncate',
    footer:
      'flex items-center justify-end gap-3 px-4 pt-3 pb-2 text-xs text-subtle',
    loadError: 'flex items-center gap-2',
    footerCount: 'font-medium text-tertiary',
  },
  variants: {
    isBanner: { true: { row: 'cursor-default' } },
    isEmpty: {
      true: { inbox: 'text-faint' },
      false: { inbox: 'text-tertiary' },
    },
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
  const { baseUrl, scope } = useRestateContext();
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
    () =>
      omitScopeField(
        readVirtualObjectFilters(new URLSearchParams(searchString)),
        scope,
      ),
    [searchString, scope],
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
      setSearchParams((current) => writeObjectFilters(current, clauses), {
        preventScrollReset: true,
      }),
    [setSearchParams],
  );
  const { filters, stateFilters } = useMemo(() => {
    const { filters, stateFilters } = toVirtualObjectFilters(committedFilters);
    return { filters: [...filters, ...toScopeFilters(scope)], stateFilters };
  }, [committedFilters, scope]);
  const hasFilters = committedFilters.length > 0;
  const tracksStatus = useTracksObjectStatus();
  const status = tracksStatus
    ? readStatus(searchParams, VIRTUAL_OBJECT_STATUSES)
    : undefined;
  const clearFilters = hasFilters ? () => applyFilters([]) : undefined;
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

  const list = useVirtualObjectList({
    services: shownServices,
    filters,
    stateFilters,
    status: status?.id,
    sort,
    tracksStatus,
  });
  const { rows, tableItems, loadMoreState, loadNextPage, refetch } = list;
  const error = servicesError ?? list.error;

  const statusGroups = useStatusNav(VIRTUAL_OBJECT_STATUSES);
  const serviceGroups = useServiceNav(services);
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
      void findObjects(shownServices, input.trim(), getScopeFilters(filters))
        .catch(() => [])
        .then((matches) => {
          if (request !== openRequestRef.current) return;
          setIsOpening(false);
          const [match, ...others] = matches;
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
    () => expandedRowIds(openKeys, rows),
    [openKeys, rows],
  );

  const filteredObject = getFilteredObject(shownServices, filters);

  const columns = useMemo(
    () => getColumns(showsService, tracksStatus),
    [showsService, tracksStatus],
  );
  const columnSet = `virtual-objects${showsService ? '-all' : ''}${tracksStatus ? '' : '-without-status'}`;

  const toolbar = toolbarStyles();
  const s = tableStyles();
  const rail = (tracksStatus || hasServiceNav) && (
    <Rail
      side={fixedService ? 'right' : 'left'}
      aria-label="Filters"
      resizeLabel="Resize filters"
    >
      {tracksStatus && (
        <RailNav
          variant="filter"
          groups={statusGroups}
          selectedId={status?.id ?? ALL_STATUSES}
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
  );

  return (
    <>
      <ContentPanelToolbar variant="search" wrap>
        {!isRailVisible && (
          <>
            {tracksStatus && (
              <RailNavPicker
                groups={statusGroups}
                selectedId={status?.id ?? ALL_STATUSES}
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
            schema={omitScopeField(VIRTUAL_OBJECT_FILTER_SCHEMA, scope)}
            multiple
          >
            <AddFilterTrigger
              variant="toolbar"
              align="start"
              placeholder="Filter, or open by key…"
              title="Virtual Object filters"
              onInputSubmit={openOrFilter}
              inputSubmitLabel={() => 'Open or filter'}
              onItemRemove={scheduleSubmit}
              onClear={clearFilters}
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
      </ContentPanelToolbar>
      <ContentPanelBody>
        <RailLayout>
          {!fixedService && rail}
          <RailMain bottomSpace>
            <ContentPanelSection flush>
              <QueryErrorNotice
                label="Virtual Objects"
                query={list.refresh}
                className={s.refreshError()}
              />
              <SnapshotTimeProvider lastSnapshot={list.dataUpdatedAt}>
                <InvocationTableLookContext.Provider value="compact">
                  <PanelTable
                    aria-label="Virtual Objects"
                    columns={columns}
                    columnWidthsStorageKey={`${columnSet}-user-col-widths-v3`}
                    sortDescriptor={sortDescriptor}
                    onSortChange={(descriptor) =>
                      changeSort(toVirtualObjectSort(descriptor))
                    }
                    items={tableItems}
                    listKey={JSON.stringify(list.queryKey)}
                    disabledKeys={list.bannerIds}
                    rowDataAttributes={list.rowDataAttributes}
                    allowColumnSelection
                    treeColumn="key"
                    expandedKeys={expandedKeys}
                    onExpandedChange={(keys) => setOpenKeys(new Set(keys))}
                    canExpandRow={(row) => !isBatchBannerRow(row)}
                    renderChildRows={(row, tableColumns) => {
                      if (isBatchBannerRow(row)) return null;
                      return (
                        <StateEntryRows
                          rowId={row.id}
                          service={row.service}
                          serviceKey={row.key}
                          scope={row.scope}
                          columns={tableColumns}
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
                    ]}
                    rowDependencies={[expandedKeys]}
                    getRowHref={(rowId) => {
                      const row = rows.find(({ id }) => id === rowId);
                      return row && rowHref(row);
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
                      ) : status && !hasFilters ? (
                        <EmptyState
                          icon={IconName.VirtualObject}
                          title={`No Virtual Objects with status “${status.label}”`}
                          description="Pick another status to see other Virtual Objects."
                        />
                      ) : isFiltered ? (
                        <EmptyState
                          icon={IconName.Search}
                          title="No Virtual Objects match this filter"
                          description="Try adjusting the active filters."
                          onClearFilters={clearFilters}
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
                          title={
                            scope
                              ? 'No Virtual Objects in this scope'
                              : 'No Virtual Objects yet'
                          }
                          description="A Virtual Object appears here after its first exclusive invocation."
                        />
                      ) : (
                        <EmptyState
                          icon={IconName.VirtualObject}
                          title="No Virtual Objects registered"
                          description="Registered Virtual Object services will appear here."
                        />
                      )
                    }
                    footer={
                      rows.length > 0 && (
                        <div role="status" className={s.footer()}>
                          {(error || list.isIncomplete) && (
                            <span className={s.loadError()}>
                              Couldn’t load all Virtual Objects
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
                            {rows.length === 1
                              ? 'Virtual Object'
                              : 'Virtual Objects'}
                            {loadMoreState && ' loaded'}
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
                    renderCell={(row, column) => {
                      if (isBatchBannerRow(row)) {
                        return (
                          <BatchBannerCell
                            key={column.id}
                            banner={row.batchBanner}
                            hasContent={column.id === 'key'}
                            onLoadMore={loadNextPage}
                          />
                        );
                      }
                      switch (column.id) {
                        case 'status':
                          return (
                            <Cell>
                              <VirtualObjectStatusContent row={row} />
                            </Cell>
                          );
                        case 'inbox':
                          return (
                            <Cell numeric>
                              <span
                                className={s.inbox({
                                  isEmpty: row.inbox === 0,
                                })}
                              >
                                {formatNumber(row.inbox)}
                              </span>
                            </Cell>
                          );
                        case 'last_enqueued_at':
                          return (
                            <Cell>
                              <LastActivityContent row={row} />
                            </Cell>
                          );
                        case 'actions':
                          return (
                            <Cell overflow="visible">
                              <StateRowActions
                                service={row.service}
                                serviceKey={row.key}
                                scope={row.scope}
                              />
                            </Cell>
                          );
                        default:
                          return (
                            <Cell overflow="visible">
                              <StateRowKey>
                                <VirtualObjectInstanceTarget
                                  identity={row}
                                  href={rowHref(row)}
                                  showScope={row.scope !== scope}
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
            </ContentPanelSection>
          </RailMain>
          {fixedService && rail}
        </RailLayout>
      </ContentPanelBody>
    </>
  );
}
