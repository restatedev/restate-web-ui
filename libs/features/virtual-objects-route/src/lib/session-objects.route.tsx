import { useSessionObjectServices } from '@restate/data-access-admin-api-hooks';
import {
  InvocationStatusBadge,
  InvocationTableDate,
  NeutralStatusBadge,
} from '@restate/features-invocation-ui';
import { type InvocationStatus } from '@restate/data-access-admin-api-spec';
import {
  DEFAULT_STYLE,
  InvocationsBreakdownTooltipContent,
  StackedStatusBar,
  STATUS_STYLE,
  StatusBullet,
} from '@restate/features-status-chart';
import { useRestateContext } from '@restate/features-restate-context';
import {
  BatchBannerCell,
  type BatchBannerRow,
  isBatchBannerRow,
  LoadMoreButton,
  type LoadMoreState,
  SortMenu,
  type SortMenuItem,
  withBatchBanners,
} from '@restate/features-invocations-route';
import { VirtualObjectInstanceTarget } from '@restate/features-virtual-object-instance';
import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  ContentPanelToolbar,
} from '@restate/ui-content-panel';
import { EmptyState } from '@restate/ui-empty-state';
import {
  AddFilterTrigger,
  ClearFiltersButton,
  FilterBuilder,
  FilterChip,
  type QueryClause,
  type QueryClauseType,
  useFilterBuilder,
} from '@restate/ui-filter-builder';
import { ErrorBanner } from '@restate/ui-error';
import { Icon, IconName } from '@restate/ui-icons';
import { ListPageHeader } from '@restate/ui-layout';
import {
  Rail,
  RailLayout,
  RailMain,
  RailCount,
  type RailCountTone,
  RailNav,
  RailNavPicker,
  type RailNavGroup,
  useIsRailVisible,
} from '@restate/ui-rail';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { formatBytes, formatNumber } from '@restate/util-intl';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import { useCallback, useMemo, useRef } from 'react';
import { type SortDescriptor } from 'react-aria-components';
import { Form, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  ACTIVITY_ORDER,
  sessionObjectKeyHref,
  type SessionObjectActivity,
  type SessionObjectKeyRow,
  type SessionObjectSort,
  type SessionObjectSortColumn,
  useSessionObjectKeys,
} from './sessionObjects';
import {
  createVirtualObjectKeyFilter,
  readVirtualObjectFilters,
  SESSION_OBJECT_FILTER_SCHEMA,
  toVirtualObjectFilters,
  writeVirtualObjectFilters,
} from './virtual-objects.filters';

const SERVICE_QUERY_PARAM = 'service';
const STATUS_QUERY_PARAM = 'status';
const SORT_FIELD_QUERY_PARAM = 'sort_field';
const SORT_ORDER_QUERY_PARAM = 'sort_order';
const ALL = '';
const ANY_ACTIVITY = 'all';

type StatusFilter = SessionObjectActivity | typeof ANY_ACTIVITY;

function isActivity(value: string | null): value is SessionObjectActivity {
  return ACTIVITY_ORDER.some((activity) => activity === value);
}

type ColumnId = 'key' | 'status' | 'lastCall' | 'created' | 'size';

const columns: PanelTableColumn<ColumnId>[] = [
  {
    id: 'key',
    name: 'Key',
    isRowHeader: true,
    minWidth: 300,
  },
  {
    id: 'status',
    name: 'Status',
    defaultWidth: 170,
    minWidth: 120,
  },
  {
    id: 'lastCall',
    name: 'Last invoked',
    defaultWidth: 180,
    minWidth: 140,
    allowsSorting: true,
    preferredSortDirection: 'descending',
  },
  {
    id: 'created',
    name: 'Created',
    defaultWidth: 140,
    minWidth: 110,
    allowsSorting: true,
    preferredSortDirection: 'descending',
  },
  {
    id: 'size',
    name: 'Database',
    defaultWidth: 108,
    minWidth: 96,
  },
];

const SORT_ITEMS: SortMenuItem<SessionObjectSortColumn>[] = [
  { id: 'lastCall', label: 'Last invoked' },
  { id: 'created', label: 'Created' },
];

function sortFromParams(searchParams: URLSearchParams): SessionObjectSort {
  const field = searchParams.get(SORT_FIELD_QUERY_PARAM);
  return {
    column: SORT_ITEMS.find((item) => item.id === field)?.id ?? 'lastCall',
    direction:
      searchParams.get(SORT_ORDER_QUERY_PARAM) === 'ASC'
        ? 'ascending'
        : 'descending',
  };
}

function withSort(searchParams: URLSearchParams, sort: SessionObjectSort) {
  const next = new URLSearchParams(searchParams);
  next.set(SORT_FIELD_QUERY_PARAM, sort.column);
  next.set(
    SORT_ORDER_QUERY_PARAM,
    sort.direction === 'ascending' ? 'ASC' : 'DESC',
  );
  return next;
}

const ACTIVITY_LABELS: Record<SessionObjectActivity, string> = {
  running: 'Running',
  'backing-off': 'Backing off',
  paused: 'Paused',
  suspended: 'Suspended',
  queued: 'Queued',
  idle: 'Idle',
};

const toolbarStyles = tv({
  slots: {
    root: 'flex w-full min-w-0 flex-wrap items-end justify-end gap-2',
    form: 'min-w-0 flex-[1_1_16rem]',
    actions: 'flex shrink-0 items-end gap-2',
    refreshIcon: 'h-3.5 w-3.5',
  },
  variants: {
    isFetching: { true: { refreshIcon: 'animate-spin' } },
  },
});

const ACTIVITY_COUNT_TONES: Partial<
  Record<SessionObjectActivity, RailCountTone>
> = {
  'backing-off': 'warning',
  paused: 'warning',
};

const ACTIVITY_STYLES: Record<SessionObjectActivity, string> = {
  running: 'running',
  'backing-off': 'backing-off',
  paused: 'paused',
  suspended: 'suspended',
  queued: 'inbox',
  idle: 'idle',
};

function countTone(
  activity: SessionObjectActivity,
  value: number,
): RailCountTone {
  if (!value) {
    return 'empty';
  }
  return ACTIVITY_COUNT_TONES[activity] ?? 'neutral';
}

export function SessionObjectStatus({
  status,
  handler,
}: {
  status?: InvocationStatus;
  handler?: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {status ? (
        <InvocationStatusBadge status={status} density="fit" />
      ) : (
        <NeutralStatusBadge density="fit">Idle</NeutralStatusBadge>
      )}
      {handler && (
        <span className="truncate font-mono text-xs text-muted">
          {handler}()
        </span>
      )}
    </span>
  );
}

function SessionObjectsHeader() {
  return (
    <ListPageHeader icon={IconName.TableProperties} title="Session Objects">
      Each key of a Session Object keeps its own SQLite database. An invocation
      runs in attempts: every attempt starts the handler from its first line and
      picks up from what the database already holds.
    </ListPageHeader>
  );
}

function listHref(
  pathname: string,
  searchParams: URLSearchParams,
  service: string,
  now: StatusFilter,
) {
  const params = new URLSearchParams(searchParams);
  params.delete(SERVICE_QUERY_PARAM);
  params.delete(STATUS_QUERY_PARAM);
  if (service) {
    params.set(SERVICE_QUERY_PARAM, service);
  }
  if (now !== ANY_ACTIVITY) {
    params.set(STATUS_QUERY_PARAM, now);
  }
  const search = params.toString();
  return search ? `${pathname}?${search}` : pathname;
}

function Component() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { baseUrl } = useRestateContext();
  const isRailVisible = useIsRailVisible();
  const {
    services,
    isPending: isServicesPending,
    error: servicesError,
  } = useSessionObjectServices();
  const requested = searchParams.get(SERVICE_QUERY_PARAM) ?? ALL;
  const selected = services.some((service) => service.name === requested)
    ? requested
    : ALL;
  const shownServices = useMemo(
    () =>
      selected
        ? services.filter((service) => service.name === selected)
        : services,
    [selected, services],
  );
  const searchString = searchParams.toString();
  const committedFilters = useMemo(
    () =>
      readVirtualObjectFilters(
        new URLSearchParams(searchString),
        SESSION_OBJECT_FILTER_SCHEMA,
      ),
    [searchString],
  );
  const filterQuery = useFilterBuilder(committedFilters);
  const keyFilters = useMemo(
    () =>
      toVirtualObjectFilters(committedFilters).flatMap(
        ({ operation, value }) =>
          (operation === 'EQUALS' || operation === 'CONTAINS') &&
          typeof value === 'string'
            ? [{ operation, value }]
            : [],
      ),
    [committedFilters],
  );
  const hasFilters = keyFilters.length > 0;
  const formRef = useRef<HTMLFormElement | null>(null);
  const submitTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scheduleSubmit = useCallback(() => {
    clearTimeout(submitTimerRef.current);
    submitTimerRef.current = setTimeout(
      () => formRef.current?.requestSubmit(),
      0,
    );
  }, []);
  const applyKeyFilter = useCallback(
    (input: string) => {
      const clause = createVirtualObjectKeyFilter(input);
      if (!clause) return false;
      setSearchParams(
        (previous) =>
          writeVirtualObjectFilters(previous, [...committedFilters, clause]),
        { preventScrollReset: true },
      );
      return true;
    },
    [committedFilters, setSearchParams],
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
  const requestedNow = searchParams.get(STATUS_QUERY_PARAM);
  const now: StatusFilter = isActivity(requestedNow)
    ? requestedNow
    : ANY_ACTIVITY;
  const sort = useMemo(() => sortFromParams(searchParams), [searchParams]);
  const sortDescriptor = useMemo<SortDescriptor>(
    () => ({ column: sort.column, direction: sort.direction }),
    [sort],
  );
  const changeSort = (next: SessionObjectSort) =>
    setSearchParams((previous) => withSort(previous, next), {
      preventScrollReset: true,
    });
  const keys = useSessionObjectKeys({
    services: shownServices,
    keyFilters,
    now: now === ANY_ACTIVITY ? undefined : now,
    sort,
  });
  const rows = keys.rows;
  const total = keys.counts?.total ?? 0;
  const loadMoreState = useMemo<LoadMoreState | undefined>(
    () =>
      keys.hasMore
        ? {
            isAvailable: true,
            isLoading: keys.isLoadingMore,
            isBusy: keys.isFetchingPage,
            isPaused: false,
            error: keys.loadMoreError,
          }
        : undefined,
    [keys.hasMore, keys.isFetchingPage, keys.isLoadingMore, keys.loadMoreError],
  );
  const tableItems = useMemo<(SessionObjectKeyRow | BatchBannerRow)[]>(
    () => withBatchBanners(keys.pages, loadMoreState),
    [keys.pages, loadMoreState],
  );
  const bannerIds = useMemo(
    () => tableItems.filter(isBatchBannerRow).map(({ id }) => id),
    [tableItems],
  );
  const { loadMore } = keys;
  const loadNextPage = useCallback(() => loadMore(), [loadMore]);
  const nowItems = useMemo<RailNavGroup['items']>(
    () => [
      {
        id: ANY_ACTIVITY,
        label: 'All statuses',
        href: listHref(pathname, searchParams, selected, ANY_ACTIVITY),
        count: (
          <RailCount
            value={formatNumber(total)}
            tone="neutral"
            isLoading={keys.isCountsPending}
          />
        ),
      },
      ...ACTIVITY_ORDER.map((activity) => {
        const value = keys.counts?.byActivity[activity] ?? 0;
        return {
          id: activity,
          label: ACTIVITY_LABELS[activity],
          href: listHref(pathname, searchParams, selected, activity),
          leading: (
            <StatusBullet
              name={ACTIVITY_STYLES[activity]}
              isEmpty={!keys.isCountsPending && value === 0}
            />
          ),
          count: (
            <RailCount
              value={formatNumber(value)}
              tone={countTone(activity, value)}
              isLoading={keys.isCountsPending}
            />
          ),
        };
      }),
    ],
    [
      keys.counts,
      keys.isCountsPending,
      pathname,
      searchParams,
      selected,
      total,
    ],
  );
  const nowGroups = useMemo<RailNavGroup[]>(() => {
    const entries = ACTIVITY_ORDER.filter(
      (activity) => (keys.counts?.byActivity[activity] ?? 0) > 0,
    ).map((activity) => ({
      name: activity,
      label: ACTIVITY_LABELS[activity],
      count: keys.counts?.byActivity[activity] ?? 0,
      ...(STATUS_STYLE[ACTIVITY_STYLES[activity]] ?? DEFAULT_STYLE),
    }));
    return [
      {
        id: 'status',
        title: 'Status',
        items: nowItems,
        summary: (
          <StackedStatusBar
            total={total}
            statuses={entries}
            isLoading={keys.isCountsPending}
            ariaLabel="Keys by status"
            className="min-w-0 flex-1"
            tooltipContent={
              <InvocationsBreakdownTooltipContent
                title="Status"
                total={total}
                statuses={entries}
                noun={{ one: 'key', other: 'keys' }}
                getStatusLink={(name) =>
                  isActivity(name)
                    ? listHref(pathname, searchParams, selected, name)
                    : undefined
                }
              />
            }
          />
        ),
      },
    ];
  }, [
    keys.counts,
    keys.isCountsPending,
    nowItems,
    pathname,
    searchParams,
    selected,
    total,
  ]);
  const groups = useMemo<RailNavGroup[]>(
    () => [
      {
        id: 'services',
        title: 'Session Objects',
        items: [
          {
            id: ALL,
            label: 'All keys',
            href: listHref(pathname, searchParams, ALL, now),
          },
          ...services.map((service) => ({
            id: service.name,
            label: service.name,
            href: listHref(pathname, searchParams, service.name, now),
          })),
        ],
      },
    ],
    [now, pathname, searchParams, services],
  );
  const error = servicesError ?? keys.error;
  const toolbar = toolbarStyles({ isFetching: keys.isFetching });

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <SessionObjectsHeader />
      <ContentPanel>
        <ContentPanelToolbar variant="search">
          <div className={toolbar.root()}>
            {!isRailVisible && (
              <>
                <RailNavPicker
                  groups={nowGroups}
                  selectedId={now}
                  aria-label="Status"
                />
                <RailNavPicker
                  groups={groups}
                  selectedId={selected}
                  aria-label="Session Object"
                />
              </>
            )}
            <Form
              ref={formRef}
              className={toolbar.form()}
              onSubmit={(event) => {
                event.preventDefault();
                setSearchParams(
                  writeVirtualObjectFilters(searchParams, filterQuery.items),
                  { preventScrollReset: true },
                );
              }}
            >
              <FilterBuilder
                query={filterQuery}
                schema={SESSION_OBJECT_FILTER_SCHEMA}
                multiple
              >
                <AddFilterTrigger
                  variant="toolbar"
                  placeholder="Filter keys, or paste part of one…"
                  title="Key filters"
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
                    setSearchParams(
                      writeVirtualObjectFilters(searchParams, []),
                      {
                        preventScrollReset: true,
                      },
                    )
                  }
                />
              )}
              <SortMenu
                variant="toolbar"
                field={sort.column}
                order={sort.direction === 'ascending' ? 'ASC' : 'DESC'}
                items={SORT_ITEMS}
                onFieldChange={(column) => changeSort({ ...sort, column })}
                onOrderChange={(order) =>
                  changeSort({
                    ...sort,
                    direction: order === 'ASC' ? 'ascending' : 'descending',
                  })
                }
              />
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    type="button"
                    variant="icon"
                    size="sm"
                    aria-label="Refresh Session Objects"
                    onClick={() => void keys.refetch()}
                    disabled={keys.isFetching}
                  >
                    <Icon
                      name={IconName.Retry}
                      className={toolbar.refreshIcon()}
                    />
                  </Button>
                </TooltipTrigger>
                <TooltipContent size="sm">
                  Refresh Session Objects
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        </ContentPanelToolbar>
        <ContentPanelBody>
          <RailLayout>
            <Rail
              aria-label="Session Objects"
              resizeLabel="Resize Session Objects"
            >
              <RailNav groups={nowGroups} selectedId={now} />
              <RailNav
                groups={groups}
                selectedId={selected}
                isLoading={isServicesPending}
                searchLabel="Find a Session Object"
                emptyLabel={(query) => <>No Session Object matches “{query}”</>}
              />
            </Rail>
            <RailMain bottomSpace>
              <ContentPanelSection flush>
                <SnapshotTimeProvider lastSnapshot={keys.dataUpdatedAt}>
                  <PanelTable
                    aria-label="Session Object keys"
                    columns={columns}
                    columnWidthsStorageKey="session-object-keys-col-widths-v4"
                    sortDescriptor={sortDescriptor}
                    onSortChange={(descriptor) => {
                      const column = SORT_ITEMS.find(
                        (item) => item.id === descriptor?.column,
                      )?.id;
                      if (column && descriptor) {
                        changeSort({ column, direction: descriptor.direction });
                      }
                    }}
                    items={tableItems}
                    disabledKeys={bannerIds}
                    rowClassName={(row) =>
                      isBatchBannerRow(row)
                        ? 'cursor-default bg-transparent [content-visibility:auto]'
                        : 'bg-transparent [content-visibility:auto]'
                    }
                    isLoading={isServicesPending || keys.isPending}
                    numOfRows={Math.max(rows.length, 6)}
                    bodyDependencies={[
                      selected,
                      keys.isFetching,
                      error,
                      keyFilters,
                      now,
                      sortDescriptor,
                    ]}
                    onRowAction={(rowId) => {
                      const row = rows.find(({ id }) => id === rowId);
                      if (row) {
                        navigate(
                          sessionObjectKeyHref(baseUrl, row.service, row.key),
                        );
                      }
                    }}
                    emptyPlaceholder={
                      error ? (
                        <EmptyState
                          icon={IconName.TriangleAlert}
                          intent="danger"
                          title="Couldn’t load Session Objects"
                        >
                          <ErrorBanner error={error} className="w-full" />
                        </EmptyState>
                      ) : (
                        <EmptyState
                          icon={IconName.TableProperties}
                          title={
                            services.length
                              ? 'No keys yet'
                              : 'No Session Objects registered'
                          }
                          description={
                            services.length
                              ? 'A key appears here after its first invocation.'
                              : 'Register a deployment whose objects use @restatedev/sessions.'
                          }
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
                            onLoadMore={loadNextPage}
                          />
                        );
                      }
                      if (column.id === 'status') {
                        return (
                          <Cell>
                            <SessionObjectStatus
                              status={row.callStatus}
                              handler={row.activeHandler}
                            />
                          </Cell>
                        );
                      }
                      if (column.id === 'lastCall') {
                        return (
                          <Cell>
                            <span className="flex min-w-0 items-center gap-1.5">
                              {row.lastAt ? (
                                <InvocationTableDate
                                  value={row.lastAt}
                                  tooltipTitle="Last invocation created at"
                                />
                              ) : (
                                <span className="text-subtle">—</span>
                              )}
                              {row.lastCallFailed && (
                                <Badge size="xs" variant="danger">
                                  Failed
                                </Badge>
                              )}
                            </span>
                          </Cell>
                        );
                      }
                      if (column.id === 'created') {
                        return (
                          <Cell>
                            {row.createdAt ? (
                              <InvocationTableDate
                                value={row.createdAt}
                                tooltipTitle="First invocation created at"
                              />
                            ) : (
                              <span className="text-subtle">—</span>
                            )}
                          </Cell>
                        );
                      }
                      if (column.id === 'size') {
                        return (
                          <Cell>
                            <span className="text-xs text-tertiary tabular-nums">
                              {row.size !== undefined
                                ? formatBytes(row.size, 'B', {
                                    isRounded: true,
                                  })
                                : '—'}
                            </span>
                          </Cell>
                        );
                      }
                      return (
                        <Cell overflow="visible">
                          <VirtualObjectInstanceTarget
                            identity={{ service: row.service, key: row.key }}
                            href={sessionObjectKeyHref(
                              baseUrl,
                              row.service,
                              row.key,
                            )}
                            showService={!selected}
                            entityLabel="Session Object"
                          />
                        </Cell>
                      );
                    }}
                  />
                </SnapshotTimeProvider>
                {keys.counts && (
                  <div className="flex items-center justify-end gap-3 px-4 pt-3 pb-2 text-xs text-subtle">
                    {loadMoreState && (
                      <LoadMoreButton
                        state={loadMoreState}
                        onLoadMore={loadNextPage}
                      />
                    )}
                    <span>
                      <span className="font-medium text-tertiary">
                        {formatNumber(rows.length)}
                      </span>{' '}
                      of{' '}
                      <span className="font-medium text-tertiary">
                        {formatNumber(
                          now === ANY_ACTIVITY
                            ? total
                            : (keys.counts.byActivity[now] ?? 0),
                        )}
                      </span>{' '}
                      {total === 1 ? 'key' : 'keys'}
                    </span>
                  </div>
                )}
              </ContentPanelSection>
            </RailMain>
          </RailLayout>
        </ContentPanelBody>
      </ContentPanel>
    </div>
  );
}

export const sessionObjects = { Component };
