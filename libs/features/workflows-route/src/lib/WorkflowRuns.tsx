import { useListWorkflowRuns } from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import { Actions } from '@restate/features-invocation-route';
import {
  INVOCATION_TABLE_COLUMN_CONFIG,
  InvocationTableCell,
  InvocationTableLookContext,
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
import {
  BatchBannerCell,
  Cell,
  isBatchBannerRow,
  LoadMoreButton,
  PanelTable,
  type PanelTableColumn,
  useBatchTable,
} from '@restate/ui-table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { PRESERVED_QUERY_PARAMS } from '@restate/util-panel';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import { useCallback, useMemo, useRef } from 'react';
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
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.status,
    id: 'status',
    defaultWidth: 205,
    minWidth: 180,
  },
  {
    ...INVOCATION_TABLE_COLUMN_CONFIG.created_at,
    id: 'createdAt',
    allowsSorting: true,
    preferredSortDirection: 'descending',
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
    name: INVOCATION_TABLE_COLUMN_CONFIG.id.name,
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
  const hasServiceNav =
    serviceGroups.length > 0 && (isServicesPending || hasServices);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { baseUrl } = useRestateContext();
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
  const clearFilters = hasFilters
    ? () =>
        setSearchParams(writeWorkflowFilters(searchParams, []), {
          preventScrollReset: true,
        })
    : undefined;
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
  const order = searchParams.get('sort_order') === 'ASC' ? 'ASC' : 'DESC';
  const runs = useListWorkflowRuns(service, {
    ...(hasFilters && { filters }),
    order,
  });
  const {
    data,
    dataUpdatedAt,
    isFetching: isRunsFetching,
    refetch: refetchRuns,
  } = runs;
  const pages = useMemo(
    () =>
      data?.pages.map(
        (page) =>
          page && {
            ...page,
            rows: page.rows.map((row): WorkflowRunRow => ({
              ...row,
              id: JSON.stringify([row.id, row.scope]),
              workflowId: row.id,
            })),
          },
      ),
    [data?.pages],
  );
  const {
    tableItems: items,
    rowDataAttributes,
    loadMoreState,
    loadNextPage,
  } = useBatchTable({
    ...runs,
    pages,
    isPending: isServicesPending || runs.isPending,
    error: servicesError ?? runs.error,
    keepsRowsOnRefresh: true,
  });
  const disabledKeys = useMemo(
    () => items.filter(isBatchBannerRow).map(({ id }) => id),
    [items],
  );
  const shown = items.length - disabledKeys.length;
  const isLoading =
    isServicesPending || (Boolean(service) && isRunsFetching && !data);
  const error =
    servicesError ?? (runs.isFetchNextPageError ? null : runs.error);
  const toolbar = toolbarStyles({ isFetching: isRunsFetching });

  return (
    <>
      <ContentPanelToolbar variant="search" wrap>
        {hasServiceNav && !isRailVisible && (
          <RailNavPicker
            groups={serviceGroups}
            selectedId={service}
            aria-label="Workflow"
          />
        )}
        <Form
          ref={formRef}
          className={toolbar.form()}
          onSubmit={(event) => {
            event.preventDefault();
            const next = writeWorkflowFilters(searchParams, filterQuery.items);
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
              inputSubmitLabel={() => 'Open run'}
              onItemRemove={scheduleSubmit}
              onClear={clearFilters}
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
              onClick={() => void refetchRuns()}
              disabled={!service || isRunsFetching}
            >
              <Icon name={IconName.Retry} className={toolbar.refreshIcon()} />
            </Button>
          </TooltipTrigger>
          <TooltipContent size="sm">Refresh Workflows</TooltipContent>
        </Tooltip>
      </ContentPanelToolbar>
      <ContentPanelBody>
        <RailLayout>
          {hasServiceNav && (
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
                    allowColumnSelection
                    columnWidthsStorageKey="workflow-runs-user-col-widths-v2"
                    items={items}
                    listKey={JSON.stringify(runs.queryKey)}
                    disabledKeys={disabledKeys}
                    rowClassName={(row) =>
                      isBatchBannerRow(row) ? 'cursor-default' : ''
                    }
                    sortDescriptor={{
                      column: 'createdAt',
                      direction: order === 'ASC' ? 'ascending' : 'descending',
                    }}
                    onSortChange={(descriptor) => {
                      const next = new URLSearchParams(searchParams);
                      if (descriptor?.direction === 'ascending')
                        next.set('sort_order', 'ASC');
                      else next.delete('sort_order');
                      setSearchParams(next, { preventScrollReset: true });
                    }}
                    isLoading={isLoading}
                    numOfRows={Math.max(items.length, 6)}
                    bodyDependencies={[
                      service,
                      searchString,
                      isRunsFetching,
                      error,
                    ]}
                    rowDataAttributes={rowDataAttributes}
                    getRowHref={(rowId) => {
                      const item = items.find(({ id }) => id === String(rowId));
                      if (item && !isBatchBannerRow(item)) {
                        return workflowRunRouteHref(
                          baseUrl,
                          workflowIdentity(service, item),
                          searchParams,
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
                          onClearFilters={clearFilters}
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
                      if (isBatchBannerRow(item)) {
                        return (
                          <BatchBannerCell
                            banner={item.batchBanner}
                            hasContent={!!column.isRowHeader}
                            onLoadMore={loadNextPage}
                          />
                        );
                      }
                      const invocation = item.runInvocation;
                      if (column.id !== 'identity' && column.id !== 'actions') {
                        const field =
                          column.id === 'invocation'
                            ? 'id'
                            : column.id === 'createdAt'
                              ? 'created_at'
                              : column.id;
                        return (
                          <InvocationTableCell
                            column={field}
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
                            density="tight"
                          />
                        </Cell>
                      );
                    }}
                    footer={
                      data && (
                        <div
                          role="status"
                          className="flex items-center justify-end gap-3 px-4 pt-3 pb-2 text-xs text-subtle"
                        >
                          <span>
                            <span className="font-medium text-tertiary">
                              {shown}
                            </span>{' '}
                            {shown === 1 ? 'run' : 'runs'}
                            {runs.hasNextPage && ' loaded'}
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
                  />
                </InvocationTableLookContext.Provider>
              </SnapshotTimeProvider>
            </ContentPanelSection>
          </RailMain>
        </RailLayout>
      </ContentPanelBody>
    </>
  );
}
