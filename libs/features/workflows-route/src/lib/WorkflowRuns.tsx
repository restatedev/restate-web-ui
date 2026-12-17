import {
  useFindWorkflowRuns,
  useServiceCatalog,
} from '@restate/data-access-admin-api-hooks';
import { Actions } from '@restate/features-invocation-route';
import {
  INVOCATION_TABLE_COLUMN_CONFIG,
  InvocationId,
  InvocationTableCell,
  InvocationTableDate,
  InvocationTableLookContext,
  Status,
} from '@restate/features-invocation-ui';
import {
  BatchBannerCell,
  type BatchBannerRow,
  isBatchBannerRow,
  LoadMoreButton,
  type LoadMoreState,
  RefreshButton,
  withBatchBanners,
} from '@restate/features-invocations-route';
import { useRestateContext } from '@restate/features-restate-context';
import {
  ALL_SERVICES,
  ALL_STATUSES,
  canExpandState,
  expandedStateIds,
  getFilteredObject,
  preferFilteredScope,
  SERVICE_QUERY_PARAM,
  StateEntryRows,
  StatePreviewContent,
  StateRowKey,
  useServiceNav,
  useStatusNav,
  withStateValueFilter,
  writeObjectFilters,
} from '@restate/features-state-object-route';
import {
  workflowRunHref,
  WorkflowRunTarget,
  type WorkflowRunIdentity,
} from '@restate/features-workflow-run';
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
import type { Key } from 'react-aria-components';
import { Form, useNavigate, useSearchParams } from 'react-router';
import { useWorkflowRunList, type WorkflowRunRow } from './useWorkflowRunList';
import {
  createWorkflowIdFilter,
  readWorkflowFilters,
  toWorkflowFilters,
  WORKFLOW_FILTER_SCHEMA,
} from './workflows.filters';
import { readWorkflowStatus, WORKFLOW_STATUSES } from './workflows.search';

const toolbarStyles = tv({
  slots: {
    root: 'flex w-full min-w-0 flex-wrap items-start justify-end gap-2',
    form: 'min-w-0 flex-[1_1_10rem]',
  },
});

const tableStyles = tv({
  slots: {
    row: 'bg-transparent [content-visibility:auto]',
    error: 'w-full',
    openRun: 'max-w-full',
    openRunLabel: 'block max-w-full truncate',
    footer:
      'flex items-center justify-end gap-3 px-4 pt-3 pb-2 text-xs text-subtle',
    footerCount: 'font-medium text-tertiary',
  },
  variants: {
    isBanner: { true: { row: 'cursor-default' } },
  },
});

type ColumnId =
  | 'identity'
  | 'status'
  | 'createdAt'
  | 'state'
  | 'limit_key'
  | 'invocation'
  | 'actions';

const COLUMNS = [
  {
    id: 'identity',
    name: 'Workflow run',
    isRowHeader: true,
    defaultWidth: 232,
    minWidth: 180,
  },
  { id: 'status', name: 'Status', defaultWidth: 236, minWidth: 180 },
  {
    id: 'createdAt',
    name: 'Created',
    defaultWidth: 88,
    minWidth: 80,
    maxWidth: 160,
  },
  { id: 'state', name: 'State', defaultWidth: '1fr', minWidth: 130 },
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.limit_key,
    id: 'limit_key' as const,
    defaultWidth: 140,
    minWidth: 100,
  },
  {
    id: 'invocation',
    name: 'Invocation',
    defaultWidth: 124,
    minWidth: 120,
  },
  {
    id: 'actions',
    name: 'Actions',
    width: 40,
    hideLabel: true,
  },
] satisfies PanelTableColumn<ColumnId>[];

function getColumns(showsService: boolean, hasLimitKeys: boolean) {
  return COLUMNS.filter(({ id }) => hasLimitKeys || id !== 'limit_key').map(
    (column): PanelTableColumn<ColumnId> =>
      showsService && column.id === 'identity'
        ? { ...column, defaultWidth: 284 }
        : column,
  );
}

function toIdentity({
  service,
  key,
  scope,
}: {
  service: string;
  key: string;
  scope?: string;
}): WorkflowRunIdentity {
  return { service, id: key, ...(scope !== undefined ? { scope } : {}) };
}

export interface WorkflowRunsProps {
  service?: string;
}

export function WorkflowRuns({ service: fixedService }: WorkflowRunsProps) {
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
            .filter(({ ty }) => ty === 'Workflow')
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
    () => readWorkflowFilters(new URLSearchParams(searchString)),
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
      setSearchParams((current) => writeObjectFilters(current, clauses), {
        preventScrollReset: true,
      }),
    [setSearchParams],
  );
  const { filters, stateFilters } = useMemo(
    () => toWorkflowFilters(committedFilters),
    [committedFilters],
  );
  const hasFilters = committedFilters.length > 0;
  const status = readWorkflowStatus(searchParams);
  const isFiltered = hasFilters || status !== undefined;

  const list = useWorkflowRunList({
    services: shownServices,
    filters,
    stateFilters,
    statuses: status?.statuses,
  });
  const { rows, states, loadMore, refetch } = list;
  const error = servicesError ?? list.error;

  const statusGroups = useStatusNav(WORKFLOW_STATUSES);
  const serviceGroups = useServiceNav(services);
  const hasServiceNav =
    !fixedService && (isServicesPending || services.length > 1);

  const rowHref = useCallback(
    (run: Parameters<typeof toIdentity>[0]) =>
      getHrefWithQueryParams({
        href: workflowRunHref(baseUrl, toIdentity(run)),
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
  const findRuns = useFindWorkflowRuns();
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
      const clause = createWorkflowIdFilter(input);
      if (!clause) return false;
      openRequestRef.current += 1;
      const request = openRequestRef.current;
      setIsOpening(true);
      void findRuns(shownServices, input.trim())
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
      findRuns,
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
            isPaused: list.isLastPageShort,
            error: list.loadMoreError,
          }
        : undefined,
    [
      list.hasNextPage,
      list.isFetching,
      list.isLastPageShort,
      list.isLoadingMore,
      list.loadMoreError,
    ],
  );
  const tableItems = useMemo<(WorkflowRunRow | BatchBannerRow)[]>(
    () => withBatchBanners(list.pages, loadMoreState),
    [list.pages, loadMoreState],
  );
  const bannerIds = useMemo(
    () => tableItems.filter(isBatchBannerRow).map(({ id }) => id),
    [tableItems],
  );
  const filteredRun = getFilteredObject(shownServices, filters, 'id');

  const hasLimitKeys = rows.some(({ invocation }) =>
    Boolean(invocation.limit_key),
  );
  const columns = useMemo(
    () => getColumns(showsService, hasLimitKeys),
    [hasLimitKeys, showsService],
  );
  const columnSet = `workflow-runs${showsService ? '-all' : ''}${hasLimitKeys ? '-limit-key' : ''}`;

  const toolbar = toolbarStyles();
  const s = tableStyles();

  return (
    <>
      <ContentPanelToolbar variant="search">
        <div className={toolbar.root()}>
          {!isRailVisible && (
            <>
              <RailNavPicker
                groups={statusGroups}
                selectedId={status?.id ?? ALL_STATUSES}
                aria-label="Status"
              />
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
              schema={WORKFLOW_FILTER_SCHEMA}
              multiple
            >
              <AddFilterTrigger
                variant="toolbar"
                align="start"
                placeholder="Filter, or open by workflow ID…"
                title="Workflow filters"
                onInputSubmit={openOrFilter}
                onItemRemove={scheduleSubmit}
                onClear={hasFilters ? () => applyFilters([]) : undefined}
              />
            </FilterBuilder>
          </Form>
          <RefreshButton
            isFetching={list.isFetching || isOpening}
            label="Refresh Workflows"
            onClick={() => void refetch()}
          />
        </div>
      </ContentPanelToolbar>
      <ContentPanelBody>
        <RailLayout>
          <Rail aria-label="Filters" resizeLabel="Resize filters">
            <RailNav
              variant="filter"
              groups={statusGroups}
              selectedId={status?.id ?? ALL_STATUSES}
            />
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
          <RailMain bottomSpace>
            <ContentPanelSection flush>
              <SnapshotTimeProvider lastSnapshot={list.dataUpdatedAt}>
                <InvocationTableLookContext.Provider value="compact">
                  <PanelTable
                    key={columnSet}
                    aria-label="Workflow runs"
                    columns={columns}
                    columnWidthsStorageKey={`${columnSet}-user-col-widths-v3`}
                    items={tableItems}
                    disabledKeys={bannerIds}
                    treeColumn="identity"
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
                          title="Couldn’t load Workflows"
                        >
                          <ErrorBanner error={error} className={s.error()} />
                        </EmptyState>
                      ) : isUnknownService ? (
                        <EmptyState
                          icon={IconName.Workflow}
                          title={`No Workflow service named “${requestedService}”`}
                          description="It may have been renamed, or its deployment was removed."
                        />
                      ) : isFiltered ? (
                        <EmptyState
                          icon={IconName.Search}
                          title="No runs match this filter"
                          description="Try adjusting the active filters."
                        >
                          {filteredRun && (
                            <Link
                              variant="secondary-button"
                              href={rowHref(filteredRun)}
                              className={s.openRun()}
                            >
                              <span className={s.openRunLabel()}>
                                Open “{filteredRun.key}”
                              </span>
                            </Link>
                          )}
                        </EmptyState>
                      ) : services.length > 0 ? (
                        <EmptyState
                          icon={IconName.Workflow}
                          title="No Workflow runs found"
                          description="Runs appear after a Workflow has been invoked."
                        />
                      ) : (
                        <EmptyState
                          icon={IconName.Workflow}
                          title="No Workflows registered"
                          description="Registered Workflow services will appear here."
                        />
                      )
                    }
                    renderCell={(row, column) => {
                      if (isBatchBannerRow(row)) {
                        return (
                          <BatchBannerCell
                            key={column.id}
                            banner={row.batchBanner}
                            hasContent={column.id === 'identity'}
                            onLoadMore={loadMore}
                          />
                        );
                      }
                      const { invocation } = row;
                      const state = states.get(row.id);
                      switch (column.id) {
                        case 'status':
                          return (
                            <Cell>
                              <Status invocation={invocation} />
                            </Cell>
                          );
                        case 'createdAt':
                          return (
                            <Cell>
                              <InvocationTableDate
                                value={invocation.created_at}
                                tooltipTitle="Run created at"
                              />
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
                        case 'invocation':
                          return (
                            <Cell overflow="visible">
                              <InvocationId
                                id={invocation.id}
                                truncateInMiddle
                                popover={false}
                              />
                            </Cell>
                          );
                        case 'limit_key':
                          return (
                            <InvocationTableCell
                              column={column.id}
                              className="align-middle"
                              row={invocation}
                              invocation={invocation}
                            />
                          );
                        case 'actions':
                          return (
                            <Cell align="top" overflow="visible">
                              <Actions invocation={invocation} />
                            </Cell>
                          );
                        default:
                          return (
                            <Cell overflow="visible">
                              <StateRowKey state={state}>
                                <WorkflowRunTarget
                                  identity={toIdentity(row)}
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
              {tableItems.length > 0 && (
                <div className={s.footer()}>
                  {loadMoreState && (
                    <LoadMoreButton
                      state={loadMoreState}
                      onLoadMore={loadMore}
                    />
                  )}
                  <span>
                    <span className={s.footerCount()}>
                      {formatNumber(rows.length)}
                    </span>{' '}
                    {rows.length === 1 ? 'run' : 'runs'}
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
