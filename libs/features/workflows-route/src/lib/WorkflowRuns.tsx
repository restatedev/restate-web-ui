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
  canExpandState,
  StateEntryRows,
  stateObjectId,
  StatePreviewContent,
  StateRowKey,
  useStatePreviews,
  withStateValueFilter,
} from '@restate/features-state-object-route';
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
  FilterBuilder,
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
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { PRESERVED_QUERY_PARAMS } from '@restate/util-panel';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { Key } from 'react-aria-components';
import { Form, useNavigate, useSearchParams } from 'react-router';
import {
  readWorkflowFilters,
  toWorkflowFilters,
  WORKFLOW_FILTER_SCHEMA,
  writeWorkflowFilters,
} from './workflows.filters';
import { workflowIdentityFromOpenDraft } from './workflows.open';

const toolbarStyles = tv({
  slots: {
    root: 'flex w-full min-w-0 flex-wrap items-start justify-end gap-2',
    form: 'min-w-0 flex-[1_1_10rem] max-sm:basis-32',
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
  | 'state'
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
    defaultWidth: 140,
    minWidth: 120,
  },
  {
    id: 'actions',
    name: 'Actions',
    width: 40,
    hideLabel: true,
  },
] satisfies PanelTableColumn<ColumnId>[];

const COLUMNS_WITHOUT_LIMIT_KEY = COLUMNS.filter(
  ({ id }) => id !== 'limit_key',
);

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
  const hasServiceNav =
    serviceGroups.length > 0 && (isServicesPending || hasServices);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { baseUrl } = useRestateContext();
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
  const { filters, stateFilters } = useMemo(
    () => toWorkflowFilters(committedFilters),
    [committedFilters],
  );
  const hasFilters = committedFilters.length > 0;
  const openScope = filters.find(
    ({ field, operation }) => field === 'scope' && operation === 'EQUALS',
  )?.value;
  const openRun = useCallback(
    (input: string) => {
      const identity = workflowIdentityFromOpenDraft(service, {
        id: input,
        scope: openScope ?? '',
      });
      if (!identity) return false;
      navigate(workflowRunRouteHref(baseUrl, identity, searchParams));
      return true;
    },
    [baseUrl, navigate, openScope, searchParams, service],
  );
  const {
    data,
    dataUpdatedAt,
    error: runsError,
    isFetching: isRunsFetching,
    refetch: refetchRuns,
  } = useListWorkflowRuns(
    service,
    {
      ...(filters.length > 0 ? { filters } : {}),
      ...(stateFilters.length > 0 ? { stateFilters } : {}),
    },
    {
      enabled: Boolean(service),
      refetchOnMount: true,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: 0,
    },
  );
  const items = useMemo<WorkflowRunRow[]>(
    () =>
      (data?.rows ?? []).map((row) => ({
        ...row,
        id: stateObjectId({ service, key: row.id, scope: row.scope }),
        workflowId: row.id,
      })),
    [data?.rows, service],
  );
  const { states, refetch: refetchStates } = useStatePreviews(
    useMemo(
      () => [
        items.map(({ workflowId, scope }) => ({
          service,
          key: workflowId,
          scope,
        })),
      ],
      [items, service],
    ),
  );
  const hasLimitKeys = items.some(({ runInvocation }) =>
    Boolean(runInvocation.limit_key),
  );
  const [expandedKeys, setExpandedKeys] = useState<Set<Key>>(() => new Set());
  const filterByValue = useCallback(
    (stateKey: string, value: string) =>
      setSearchParams(
        (current) =>
          writeWorkflowFilters(
            current,
            withStateValueFilter(committedFilters, stateKey, value),
          ),
        { preventScrollReset: true },
      ),
    [committedFilters, setSearchParams],
  );
  const isLoading = isServicesPending || (Boolean(service) && isRunsFetching);
  const error = servicesError ?? runsError;
  const toolbar = toolbarStyles({ isFetching: isRunsFetching });

  return (
    <>
      <ContentPanelToolbar variant="search">
        <div className={toolbar.root()}>
          {hasServiceNav && !isRailVisible && (
            <RailNavPicker
              groups={serviceGroups}
              selectedId={service}
              aria-label="Service"
            />
          )}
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
                align="start"
                placeholder="Filter, or open by workflow ID…"
                title="Workflow filters"
                disabled={!service}
                onInputSubmit={openRun}
                onItemRemove={scheduleSubmit}
                onClear={
                  hasFilters
                    ? () =>
                        setSearchParams(
                          writeWorkflowFilters(searchParams, []),
                          {
                            preventScrollReset: true,
                          },
                        )
                    : undefined
                }
              />
            </FilterBuilder>
          </Form>
          <Tooltip>
            <TooltipTrigger>
              <Button
                type="button"
                variant="icon"
                aria-label={
                  isRunsFetching ? 'Refreshing Workflows' : 'Refresh Workflows'
                }
                size="lg"
                onClick={() => {
                  void refetchRuns();
                  refetchStates();
                }}
                disabled={!service || isRunsFetching}
              >
                <Icon name={IconName.Retry} className={toolbar.refreshIcon()} />
              </Button>
            </TooltipTrigger>
            <TooltipContent size="sm">Refresh Workflows</TooltipContent>
          </Tooltip>
        </div>
      </ContentPanelToolbar>
      <ContentPanelBody>
        <RailLayout>
          {hasServiceNav && (
            <Rail aria-label="Services" resizeLabel="Resize services">
              <RailNav
                groups={serviceGroups}
                selectedId={service}
                isLoading={isServicesPending}
                searchLabel="Find a service"
                emptyLabel={(query) => <>No service matches “{query}”</>}
              />
            </Rail>
          )}
          <RailMain bottomSpace>
            <ContentPanelSection flush>
              <SnapshotTimeProvider lastSnapshot={dataUpdatedAt}>
                <InvocationTableLookContext.Provider value="compact">
                  <PanelTable
                    aria-label="Workflow runs"
                    key={hasLimitKeys ? 'limit-key' : 'default'}
                    columns={hasLimitKeys ? COLUMNS : COLUMNS_WITHOUT_LIMIT_KEY}
                    columnWidthsStorageKey={
                      hasLimitKeys
                        ? 'workflow-runs-limit-key-user-col-widths-v3'
                        : 'workflow-runs-user-col-widths-v3'
                    }
                    items={items}
                    treeColumn="identity"
                    expandedKeys={expandedKeys}
                    onExpandedChange={(keys) => setExpandedKeys(new Set(keys))}
                    renderChildRows={(item, tableColumns) => {
                      const state = states.get(item.id);
                      return canExpandState(state) ? (
                        <StateEntryRows
                          rowId={item.id}
                          service={service}
                          serviceKey={item.workflowId}
                          scope={item.scope}
                          state={state}
                          columns={tableColumns}
                          isExpanded={expandedKeys.has(item.id)}
                          onFilter={filterByValue}
                        />
                      ) : null;
                    }}
                    isLoading={isLoading}
                    numOfRows={Math.max(items.length, 6)}
                    bodyDependencies={[
                      service,
                      searchString,
                      isRunsFetching,
                      error,
                      expandedKeys,
                      states,
                    ]}
                    rowDependencies={[expandedKeys, states]}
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
                      if (column.id === 'state') {
                        return (
                          <Cell>
                            {!expandedKeys.has(item.id) && (
                              <StatePreviewContent
                                state={states.get(item.id)}
                              />
                            )}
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
                          <StateRowKey state={states.get(item.id)}>
                            <WorkflowRunTarget
                              identity={identity}
                              href={workflowRunRouteHref(
                                baseUrl,
                                identity,
                                searchParams,
                              )}
                              showService={false}
                              density="tight"
                              containerClassName="max-w-full min-w-0"
                            />
                          </StateRowKey>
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
                      {stateFilters.length > 0 ? 'matching' : 'most recent'}{' '}
                      runs; more exist.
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
