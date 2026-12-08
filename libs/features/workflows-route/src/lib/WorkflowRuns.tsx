import { useListWorkflowRuns } from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import { Actions } from '@restate/features-invocation-route';
import {
  INVOCATION_TABLE_COLUMN_CONFIG,
  InvocationId,
  InvocationTableCell,
  InvocationTableDate,
  InvocationTableLookContext,
  Status,
} from '@restate/features-invocation-ui';
import { useRestateContext } from '@restate/features-restate-context';
import {
  workflowRunHref,
  WorkflowRunTarget,
  type WorkflowRunIdentity,
} from '@restate/features-workflow-run';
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { PRESERVED_QUERY_PARAMS } from '@restate/util-panel';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Form, useNavigate, useSearchParams } from 'react-router';
import {
  createWorkflowIdFilter,
  readWorkflowFilters,
  toWorkflowFilters,
  WORKFLOW_FILTER_SCHEMA,
  writeWorkflowFilters,
} from './workflows.filters';
import { WorkflowQuickOpen } from './WorkflowQuickOpen';
import {
  type WorkflowOpenDraft,
  workflowIdentityFromOpenDraft,
} from './workflows.open';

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

type WorkflowRunSummary = components['schemas']['WorkflowRunSummary'];
type ColumnId =
  | 'identity'
  | 'status'
  | 'createdAt'
  | 'limit_key'
  | 'invocation'
  | 'actions';

interface WorkflowRunRow extends Omit<WorkflowRunSummary, 'id'> {
  id: string;
  workflowId: string;
}

const COLUMNS = [
  {
    id: 'identity',
    name: 'Workflow run',
    isRowHeader: true,
    minWidth: 200,
  },
  { id: 'status', name: 'Status', defaultWidth: 205, minWidth: 180 },
  {
    id: 'createdAt',
    name: 'Created',
    defaultWidth: 96,
    minWidth: 80,
    maxWidth: 160,
  },
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.limit_key,
    id: 'limit_key' as const,
    defaultWidth: 140,
    minWidth: 100,
  },
  {
    id: 'invocation',
    name: 'Invocation',
    defaultWidth: 152,
    minWidth: 120,
  },
  {
    id: 'actions',
    name: 'Actions',
    width: 40,
    hideLabel: true,
  },
] satisfies PanelTableColumn<ColumnId>[];

function workflowIdentity(
  service: string,
  run: WorkflowRunRow,
): WorkflowRunIdentity {
  return {
    service,
    id: run.workflowId,
    ...(run.scope !== undefined ? { scope: run.scope } : {}),
  };
}

function workflowRunRouteHref(
  baseUrl: string,
  identity: WorkflowRunIdentity,
  searchParams: URLSearchParams,
) {
  return getHrefWithQueryParams({
    href: workflowRunHref(baseUrl, identity),
    preserveQueryParams: PRESERVED_QUERY_PARAMS,
    searchParams,
  });
}

export function WorkflowRuns({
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
  const [openWorkflowDraft, setOpenWorkflowDraft] = useState<WorkflowOpenDraft>(
    { id: '', scope: '' },
  );
  const searchString = searchParams.toString();
  const committedFilters = useMemo(
    () =>
      readWorkflowFilters(
        new URLSearchParams(searchString),
        WORKFLOW_FILTER_SCHEMA,
      ),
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
  const filters = useMemo(
    () => toWorkflowFilters(committedFilters),
    [committedFilters],
  );
  const hasFilters = filters.length > 0;
  const applyWorkflowIdFilter = useCallback(
    (input: string) => {
      const clause = createWorkflowIdFilter(input);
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
  const confirmOpenWorkflow = useCallback(() => {
    const identity = workflowIdentityFromOpenDraft(service, openWorkflowDraft);
    if (!identity) return;
    navigate(workflowRunRouteHref(baseUrl, identity, searchParams));
  }, [baseUrl, navigate, openWorkflowDraft, searchParams, service]);
  const {
    data,
    dataUpdatedAt,
    error: runsError,
    isFetching: isRunsFetching,
    refetch: refetchRuns,
  } = useListWorkflowRuns(service, filters.length > 0 ? { filters } : {}, {
    enabled: Boolean(service),
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: 0,
  });
  const items = useMemo<WorkflowRunRow[]>(
    () =>
      (data?.rows ?? []).map((row) => ({
        ...row,
        id: JSON.stringify([row.id, row.scope]),
        workflowId: row.id,
      })),
    [data?.rows],
  );
  const isLoading = isServicesPending || (Boolean(service) && isRunsFetching);
  const error = servicesError ?? runsError;
  const toolbar = toolbarStyles({ isFetching: isRunsFetching });

  return (
    <>
      <ContentPanelToolbar variant="search">
        <div className={toolbar.root()}>
          {!isRailVisible && (
            <RailNavPicker
              groups={serviceGroups}
              selectedId={service}
              aria-label="Workflow"
            />
          )}
          <PanelTableQuickOpenCaption
            placement="toolbar"
            className={toolbar.goTo()}
          >
            <WorkflowQuickOpen
              draft={openWorkflowDraft}
              disabled={!service}
              onChange={setOpenWorkflowDraft}
              onOpen={confirmOpenWorkflow}
              service={service}
            />
          </PanelTableQuickOpenCaption>
          <Form
            ref={formRef}
            className={toolbar.form()}
            onSubmit={(event) => {
              event.preventDefault();
              const next = writeWorkflowFilters(
                searchParams,
                filterQuery.items,
              );
              setSearchParams(next, { preventScrollReset: true });
            }}
          >
            <FilterBuilder
              query={filterQuery}
              schema={WORKFLOW_FILTER_SCHEMA}
              multiple
            >
              <AddFilterTrigger
                variant="toolbar"
                placeholder="Filter Workflow runs…"
                title="Workflow filters"
                disabled={!service}
                onInputSubmit={applyWorkflowIdFilter}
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
                  setSearchParams(writeWorkflowFilters(searchParams, []), {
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
                    isRunsFetching
                      ? 'Refreshing Workflows'
                      : 'Refresh Workflows'
                  }
                  size="sm"
                  onClick={() => void refetchRuns()}
                  disabled={!service || isRunsFetching}
                >
                  <Icon
                    name={IconName.Retry}
                    className={toolbar.refreshIcon()}
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent size="sm">Refresh Workflows</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </ContentPanelToolbar>
      <ContentPanelBody>
        <RailLayout>
          {(isServicesPending || hasServices) && (
            <Rail aria-label="Workflows" resizeLabel="Resize Workflows">
              <RailNav
                groups={serviceGroups}
                selectedId={service}
                isLoading={isServicesPending}
                searchLabel="Find a Workflow"
                emptyLabel={(query) => <>No Workflow matches “{query}”</>}
              />
            </Rail>
          )}
          <RailMain bottomSpace>
            <ContentPanelSection flush>
              <SnapshotTimeProvider lastSnapshot={dataUpdatedAt}>
                <InvocationTableLookContext.Provider value="compact">
                  <PanelTable
                    aria-label="Workflow runs"
                    columns={COLUMNS}
                    columnWidthsStorageKey="workflow-runs-user-col-widths-v2"
                    items={items}
                    isLoading={isLoading}
                    numOfRows={Math.max(items.length, 6)}
                    bodyDependencies={[
                      service,
                      searchString,
                      isRunsFetching,
                      error,
                    ]}
                    onRowAction={(rowId) => {
                      const item = items.find(({ id }) => id === String(rowId));
                      if (item) {
                        navigate(
                          workflowRunRouteHref(
                            baseUrl,
                            workflowIdentity(service, item),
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
                          title="Couldn’t load Workflows"
                        >
                          <ErrorBanner error={error} className="w-full" />
                        </EmptyState>
                      ) : !hasServices ? (
                        <EmptyState
                          icon={IconName.Workflow}
                          title="No Workflows registered"
                          description="Registered Workflow services will appear here."
                        />
                      ) : (
                        <EmptyState
                          icon={
                            hasFilters ? IconName.Search : IconName.Workflow
                          }
                          title={
                            hasFilters
                              ? 'No runs match this filter'
                              : 'No Workflow runs found'
                          }
                          description={
                            hasFilters
                              ? 'Try adjusting the active filters.'
                              : 'Runs appear after a Workflow has been invoked.'
                          }
                        />
                      )
                    }
                    renderCell={(item, column) => {
                      const invocation = item.runInvocation;
                      if (column.id === 'status') {
                        return (
                          <Cell>
                            <Status invocation={invocation} />
                          </Cell>
                        );
                      }
                      if (column.id === 'createdAt') {
                        return (
                          <Cell>
                            <InvocationTableDate
                              value={invocation.created_at}
                              tooltipTitle="Run created at"
                            />
                          </Cell>
                        );
                      }
                      if (column.id === 'invocation') {
                        return (
                          <Cell overflow="visible">
                            <InvocationId
                              id={invocation.id}
                              truncateInMiddle
                              popover={false}
                            />
                          </Cell>
                        );
                      }
                      if (column.id === 'limit_key') {
                        return (
                          <InvocationTableCell
                            column={column.id}
                            className="align-middle"
                            row={invocation}
                            invocation={invocation}
                          />
                        );
                      }
                      if (column.id === 'actions') {
                        return (
                          <Cell align="top" overflow="visible">
                            <Actions invocation={invocation} />
                          </Cell>
                        );
                      }
                      const identity = workflowIdentity(service, item);
                      return (
                        <Cell overflow="visible">
                          <WorkflowRunTarget
                            identity={identity}
                            href={workflowRunRouteHref(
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
              </SnapshotTimeProvider>
              {data && (
                <div className="flex justify-end px-4 pt-3 pb-2 text-xs text-subtle">
                  {data.truncated ? (
                    <span>
                      Showing the{' '}
                      <span className="font-medium text-tertiary">
                        {data.rows.length}
                      </span>{' '}
                      most recent runs; more exist.
                    </span>
                  ) : (
                    <span>
                      <span className="font-medium text-tertiary">
                        {data.rows.length}
                      </span>{' '}
                      {data.rows.length === 1 ? 'run' : 'runs'}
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
