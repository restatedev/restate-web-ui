import { useInvocationSearchParams } from './useInvocationSearchParams';
import { Button, SubmitButton } from '@restate/ui-button';
import { PanelTable, PanelTableColumn } from '@restate/ui-table';
import {
  DropdownItem,
  DropdownMenu,
  DropdownSection,
} from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import {
  COLUMN_QUERY_PREFIX,
  ColumnKey,
  isColumnValid,
  setColumns,
  setDefaultColumns,
  useColumns,
} from './columns';
import {
  getUserAddedCols,
  getUserLastSort,
  setUserLastSort,
} from './userPreferences';
import {
  getInvocationPreset,
  getInvocationPresetSearch,
  getDefaultInvocationView,
  getDefaultInvocationsPreset,
  getInvocationsLastQuery,
  getInvocationsTransitionSort,
  matchesAnyInvocationPreset,
  savedViewHref,
  useInvocationsLastQuery,
  useInvocationsRecent,
  type InvocationPreset,
} from '@restate/util-sidebar-nav';
import { InvocationCell, SubscriptionSourcesContext } from './cells';
import {
  SnapshotTimeProvider,
  useSnapshotTime,
} from '@restate/util-snapshot-time';
import {
  ReactNode,
  RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSubmitShortcut } from '@restate/ui-keyboard';
import { RelativeDate } from '@restate/ui-tooltip';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { ListPageHeader } from '@restate/ui-layout';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner } from '@restate/ui-error';
import {
  AddFilterTrigger,
  FilterBuilder,
  FilterChip,
  type FilterChipProps,
  FILTER_QUERY_PREFIX,
} from '@restate/ui-filter-builder';
import {
  ClientLoaderFunctionArgs,
  Form,
  redirect,
  ShouldRevalidateFunctionArgs,
  useHref,
  useNavigate,
  useNavigation,
} from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  useInvocationTransitionSort,
  useListDeployments,
  useListInvocationsV2,
} from '@restate/data-access-admin-api-hooks';
import { isFeatureEnabled } from '@restate/util-feature-flag';
import { useRestateContext } from '@restate/features-restate-context';
import {
  InvocationBatchActions,
  useInvocationSelection,
} from '@restate/features-batch-operations';
import {
  SERVICE_PLAYGROUND_QUERY_PARAM,
  HANDLER_QUERY_PARAM,
} from '@restate/features-service';
import {
  PANEL_QUERY_PARAM,
  PLAYGROUND_HANDLER_QUERY_PARAM,
  stripTransientQueryParams,
} from '@restate/util-panel';
import {
  deriveSortFromUrl,
  getDefaultSort,
  getFormUrlSignature,
  isNoSort,
  isSortValid,
  setDefaultSort,
  setSort,
  SORT_NONE,
  SORT_QUERY_PREFIX,
  supportsTransitionSort,
  type SortSelection,
  useInvocationsForm,
  useListInvocationsParameters,
} from './useInvocationsQueryFilters';
import { type SortDescriptor } from 'react-aria-components';
import { useServiceTabs, type ListServiceCounts } from './useServiceTabs';
import { useInvocationSummary } from './useInvocationSummary';
import {
  countListRowsByService,
  doInvocationCountsDisagree,
  getListRowCounts,
  isInvocationListSnapshotComplete,
  resolveInvocationPopulationCount,
} from './invocationSummaryMatchCount';
import { RefreshButton } from './RefreshButton';
import { NewInvocationsPill } from './NewInvocationsPill';
import { NO_NEW_INVOCATIONS } from './newInvocationCounts';
import { useNewInvocationsPoller } from './useNewInvocationsPoller';
import { ViewMenu } from './ViewMenu';
import {
  BatchBannerCell,
  type BatchBannerRow,
  isBatchBannerRow,
  LoadMoreButton,
  type LoadMoreState,
  withBatchBanners,
} from './BatchBanner';
import { CountsDisagreeEmptyState } from './resultsNotice';
import {
  INVOCATION_TABLE_COLUMN_CONFIG,
  InvocationTableLookContext,
  isVqueueEntry,
  VqueueEntryCell,
} from '@restate/features-invocation-ui';
import { hasStatusFilter, renameLegacyStatusFilterParam } from './statusFilter';
import { showInfoNotification } from '@restate/ui-notification';
import { groupFilterFields } from './rail/filterGroups';
import {
  parseServiceIds,
  parseStatuses,
  statusesInStages,
  withoutFiltersHref,
} from './rail/model';
import { RailInfoButton, useIsRailVisible } from '@restate/ui-rail';
import { Link } from '@restate/ui-link';
import { InvocationsPanel } from './rail/InvocationsPanel';
import { Sort } from './QueryButton';
import { InvocationsSavedViews } from './SavedViews';
import {
  SAVED_VIEW_QUERY_PARAM,
  SCAN_QUERY_PARAM,
  SHARED_VIEW_NAME_PARAM,
} from '@restate/util-sidebar-nav';

const COLUMN_WIDTH: Partial<Record<ColumnKey, number>> = {
  id: INVOCATION_TABLE_COLUMN_CONFIG.id.defaultWidth,
  vqueue_id: INVOCATION_TABLE_COLUMN_CONFIG.id.defaultWidth,
  limit_key: INVOCATION_TABLE_COLUMN_CONFIG.limit_key.defaultWidth,
  created_at: INVOCATION_TABLE_COLUMN_CONFIG.created_at.defaultWidth,
  modified_at: 200,
  transitioned_at: 112,
  duration: 110,
  scheduled_at: 110,
  scheduled_start_at: 110,
  running_at: 110,
  completed_at: 110,
  // journal_size: 180,
  pinned_service_protocol_version: 80,
  deployment_tag: 140,
};
const COMPACT_COLUMN_WIDTH: Partial<
  Record<ColumnKey, PanelTableColumn<ColumnKey>['defaultWidth']>
> = {
  id: 152,
  modified_at: 100,
  duration: 72,
  target: '3fr',
  status: '2fr',
};
const COMPACT_MIN_COLUMN_WIDTH: Partial<Record<ColumnKey, number>> = {
  duration: 56,
  target: 120,
  status: 205,
};
const SUMMARY_MAX_AGE_MS = 30_000;
const SUMMARY_STAGES = ['inbox', 'running', 'suspended', 'paused', 'finished'];
const MIN_COLUMN_WIDTH: Partial<Record<ColumnKey, number>> = {
  status: INVOCATION_TABLE_COLUMN_CONFIG.status.minWidth,
  target: INVOCATION_TABLE_COLUMN_CONFIG.target.minWidth,
  invoked_by: 100,
};

function invocationRouteLocation(
  baseUrl: string,
  invocationId: string,
  searchParams: URLSearchParams,
) {
  const preservedParams = new URLSearchParams();
  const paramsToPreserve = [
    SERVICE_PLAYGROUND_QUERY_PARAM,
    PLAYGROUND_HANDLER_QUERY_PARAM,
    HANDLER_QUERY_PARAM,
    PANEL_QUERY_PARAM,
  ];
  paramsToPreserve.forEach((param) => {
    searchParams.getAll(param).forEach((value) => {
      preservedParams.append(param, value);
    });
  });
  return {
    pathname: `${baseUrl}/invocations/${invocationId}`,
    search: preservedParams.toString(),
  };
}
const MAX_COLUMN_WIDTH: Partial<Record<ColumnKey, number>> = {
  invoked_by: 180,
};

const HERO_BREAKDOWN_SAMPLE_SIZE = 1_000_000;

const queryLoadingOverlayStyles = tv({
  slots: {
    overlay: 'pointer-events-none absolute inset-0 z-20 overflow-hidden',
    details:
      'pointer-events-auto absolute top-32 left-1/2 z-10 flex w-[min(32rem,calc(100%-2rem))] -translate-x-1/2 flex-col items-center gap-2 text-center duration-500 animate-in fade-in slide-in-from-bottom-1 motion-reduce:animate-none',
    title:
      'flex items-center justify-center gap-2 text-sm font-semibold text-primary',
    scanner: 'relative h-5 w-8 shrink-0',
    scannerMemory:
      'absolute top-1 right-0 flex h-3 w-4 flex-col justify-between',
    scannerMemoryLine: 'h-0.5 w-full rounded-full bg-accent-emphasis',
    scannerLens:
      'absolute top-0.5 left-0 h-4 w-4 animate-memoryScan text-accent drop-shadow-[0_1px_1px_--theme(--box-shadow-color-default/10%)] motion-reduce:animate-none',
    veil: 'pointer-events-none absolute -inset-x-20 -inset-y-8 -z-10 bg-[radial-gradient(ellipse_at_center,--theme(--background-color-subtle/98%)_0%,--theme(--background-color-subtle/88%)_45%,--theme(--background-color-subtle/45%)_65%,transparent_78%)]',
  },
});

function SlowQueryOverlay({
  isComplete,
  dashboardUrl,
  onSwitchToPartial,
}: {
  isComplete: boolean;
  dashboardUrl?: string;
  onSwitchToPartial: () => void;
}) {
  const {
    overlay,
    details,
    title,
    scanner,
    scannerMemory,
    scannerMemoryLine,
    scannerLens,
    veil,
  } = queryLoadingOverlayStyles();

  return (
    <div className={overlay()}>
      <div className={details()} aria-live="polite">
        <div aria-hidden className={veil()} />
        <div className={title()}>
          <span aria-hidden className={scanner()}>
            <span className={scannerMemory()}>
              <span className={scannerMemoryLine()} />
              <span className={scannerMemoryLine()} />
              <span className={scannerMemoryLine()} />
            </span>
            <Icon name={IconName.ScanSearch} className={scannerLens()} />
          </span>
          <span>Hang tight — this is taking a moment</span>
        </div>
        <p className="max-w-sm text-xs text-muted">
          {isComplete
            ? 'A complete scan reads every invocation, which can take a while on large datasets. You can switch to a faster partial view, or keep waiting for exact results.'
            : 'Larger datasets can take a little longer to load — thanks for your patience.'}
        </p>
        {(isComplete || dashboardUrl) && (
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            {isComplete && (
              <Button variant="primary" onClick={onSwitchToPartial} size="xs">
                Show a faster partial view
              </Button>
            )}
            {dashboardUrl && (
              <a
                href={dashboardUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-default bg-surface px-3 py-1 text-xs font-medium text-secondary shadow-xs hover:bg-subtle"
              >
                Open the dashboard
                <Icon
                  name={IconName.ExternalLink}
                  size="xs"
                  className="opacity-70"
                />
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function isInvocationRow(row: object) {
  return !isBatchBannerRow(row) && !isVqueueEntry(row);
}

function getInvocationHeaderText(row: { id: string }) {
  return isInvocationRow(row) ? row.id : '';
}

const reusableColumns = new Set([
  'id',
  'target',
  'created_at',
  'duration',
  'status',
  'actions',
]);

function Component() {
  const [searchParams, setSearchParams] = useInvocationSearchParams();
  const isRailVisible = useIsRailVisible();
  const navigation = useNavigation();
  const isQueryNavigationPending =
    navigation.state !== 'idle' &&
    navigation.location?.pathname.endsWith('/invocations');
  const {
    OnboardingGuide,
    baseUrl,
    observabilityDashboardUrl,
    invocationsListOptions,
    healthError,
  } = useRestateContext();
  const { sampleSize, slowQueryMs, listSampledDefault } =
    invocationsListOptions;
  const queryClient = useQueryClient();
  const { saveLastQuery } = useInvocationsLastQuery();
  const { setRecent } = useInvocationsRecent();
  const {
    selectedColumns,
    setSelectedColumns,
    sortedColumnsList,
    availableColumnNames,
  } = useColumns();
  const submitRef = useSubmitShortcut();
  const refocusFilterRef = useRef(false);
  const { schema, subscriptions, isLoading, listInvocationsParameters } =
    useListInvocationsParameters();
  const subscriptionSources = useMemo(
    () => new Map(subscriptions?.map(({ id, source }) => [id, source])),
    [subscriptions],
  );
  const transitionSort = useInvocationTransitionSort();

  const breakdownSampleSize = HERO_BREAKDOWN_SAMPLE_SIZE;

  // The table's sampling is its own knob. Until the user picks a mode it
  // follows the per-preset default (invocationsListOptions from the Restate
  // context); once they toggle it, that explicit choice sticks for the rest of
  // the session across every query/preset. Session-scoped: a fresh visit to
  // /invocations starts back on the per-preset default.
  const searchString = searchParams.toString();
  const listPreset = useMemo<InvocationPreset>(
    () => getInvocationPreset(new URLSearchParams(searchString)),
    [searchString],
  );
  const [listSampledOverride, setListSampledOverride] = useState<
    boolean | null
  >(null);
  const urlScan = searchParams.get(SCAN_QUERY_PARAM);
  const listSampled =
    (urlScan === 'partial' ? true : urlScan === 'complete' ? false : null) ??
    listSampledOverride ??
    invocationsListOptions.listSampledDefaultByPreset[listPreset] ??
    listSampledDefault;

  const {
    data: summaryData,
    byStage,
    byStatus,
    statusFilter,
    isLoading: isStageSummaryQueryLoading,
    isFetching: isSummaryFetching,
    isError: isSummaryQueryError,
    refresh: refreshSummary,
    matchingCount: summaryMatchingCount,
    dataUpdatedAt: summaryUpdatedAt,
    isBreakdownLoading,
    isBreakdownError,
    queryDurationMs: summaryQueryDurationMs,
  } = useInvocationSummary({
    filters: listInvocationsParameters.filters,
    countMode: 'estimate',
    breakdownSampleSize,
    enabled: !isLoading,
  });
  const lastListFetchKey = useRef<string | undefined>(undefined);
  const [listFetchStartedAt, setListFetchStartedAt] = useState(0);
  const [listRefreshCount, setListRefreshCount] = useState(0);
  const hasSummaryError =
    isSummaryQueryError || SUMMARY_STAGES.some(isBreakdownError);
  const refreshSummaryOnRefetch = useCallback(
    (queryKey: readonly unknown[]) => {
      const key = JSON.stringify(queryKey);
      const startedAt = Date.now();
      const isRefetch = lastListFetchKey.current === key;
      const isSummaryStale =
        hasSummaryError ||
        (summaryUpdatedAt > 0 &&
          startedAt - summaryUpdatedAt > SUMMARY_MAX_AGE_MS);
      if (isRefetch || isSummaryStale) refreshSummary();
      if (isRefetch) setListRefreshCount((count) => count + 1);
      lastListFetchKey.current = key;
      setListFetchStartedAt(startedAt);
    },
    [hasSummaryError, refreshSummary, summaryUpdatedAt],
  );
  const pendingStatuses = statusesInStages(
    SUMMARY_STAGES.filter(isBreakdownLoading),
  );
  const unavailableStatuses = statusesInStages(
    isSummaryQueryError && !summaryData
      ? SUMMARY_STAGES
      : SUMMARY_STAGES.filter(isBreakdownError),
  );
  const isStageSummaryLoading =
    (isLoading || isStageSummaryQueryLoading) && !healthError;
  const isSummaryError = isSummaryQueryError || Boolean(healthError);
  const { data: deploymentsData } = useListDeployments();
  const hasActiveFilters = Array.from(searchParams.keys()).some((key) =>
    key.startsWith(FILTER_QUERY_PREFIX),
  );
  const {
    dataUpdatedAt,
    errorUpdatedAt,
    error,
    data,
    firstPage,
    pages,
    isFetching: isFetchingAnyPage,
    isFetchingNextPage,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
    queryKey,
    refetch,
  } = useListInvocationsV2(
    {
      ...listInvocationsParameters,
      mode: listSampled ? { type: 'sampled', sampleSize } : { type: 'exact' },
    },
    {
      refetchOnReconnect: false,
      staleTime: 0,
      refetchOnWindowFocus: false,
      onFetchStart: refreshSummaryOnRefetch,
      enabled: !isLoading,
    },
  );
  const isFetching = isFetchingAnyPage && !isFetchingNextPage;
  const pageError = isFetchNextPageError ? null : error;
  const listError = pageError ?? healthError;
  const [listResets, setListResets] = useState(0);
  const loadedPageCount = pages?.length ?? 0;
  const refreshList = useCallback(() => {
    if (loadedPageCount > 1) setListResets((count) => count + 1);
    return refetch();
  }, [loadedPageCount, refetch]);
  const showNewInvocations = useCallback(() => {
    setListResets((count) => count + 1);
    return refetch();
  }, [refetch]);
  const changeListMode = useCallback(
    (sampled: boolean) => {
      if (sampled === listSampled) {
        void refreshList();
      } else if (urlScan) {
        setSearchParams((prev) => {
          prev.set(SCAN_QUERY_PARAM, sampled ? 'partial' : 'complete');
          return prev;
        });
      } else {
        setListSampledOverride(sampled);
      }
    },
    [listSampled, refreshList, urlScan, setSearchParams],
  );

  const dataUpdate = pageError ? errorUpdatedAt : dataUpdatedAt;
  const rowsSnapshot = Math.max(
    dataUpdate,
    ...(pages ?? []).map((page) => page?.fetchedAt ?? 0),
  );
  const listSort = listInvocationsParameters.sort;
  const isTransitionSortError =
    listSort?.field === 'transitioned_at' &&
    pageError instanceof Error &&
    pageError.message.includes('transitioned_at');
  const sortByCreatedAt = () =>
    setSearchParams(
      setSort(new URLSearchParams(searchParams), {
        field: 'created_at',
        order: listSort?.order ?? 'DESC',
      }),
      { preventScrollReset: true },
    );

  // Once the loading skeleton has been up past slowQueryMs, surface a calm
  // reassurance banner. Reset (and restart the clock) whenever a fresh query
  // starts — a new filter/sort or sampling change gets its own grace period.
  const [isSlowQuery, setIsSlowQuery] = useState(false);
  useEffect(() => {
    setIsSlowQuery(false);
    if (!isFetching) {
      return;
    }
    const timer = setTimeout(() => setIsSlowQuery(true), slowQueryMs);
    return () => clearTimeout(timer);
  }, [isFetching, searchString, listSampled, slowQueryMs]);

  const summaryIsSettled =
    summaryData !== undefined &&
    !isSummaryFetching &&
    !hasSummaryError &&
    !SUMMARY_STAGES.some(isBreakdownLoading);
  const newInvocations = useNewInvocationsPoller({
    filters: listInvocationsParameters.filters,
    breakdownSampleSize,
    shown: summaryIsSettled
      ? {
          updatedAt: summaryUpdatedAt,
          matchingCount: summaryMatchingCount,
          byStage,
          byStatus,
          stageCountsArePartial: Boolean(summaryData.stageCountsArePartial),
        }
      : undefined,
    shownQueryDurationMs: summaryQueryDurationMs,
    shownIsRefreshing: isSummaryFetching,
    shownFailed: hasSummaryError,
    rowsFetchStartedAt: listFetchStartedAt,
    rowsUpdatedAt: dataUpdate,
    resetKey: listSampled ? 'partial' : 'complete',
    enabled: !isLoading && data != null && !listError && !healthError,
    slowQueryMs,
  });

  const { statusChangedCount, matchingRowCount: listRowCount } = useMemo(
    () => getListRowCounts(data),
    [data],
  );
  const listLimit = data?.limit ?? 0;
  const { count: effectiveTotal, accuracy: totalAccuracy } =
    resolveInvocationPopulationCount({
      summaryMatchCount: summaryMatchingCount,
      listIsAvailable: data != null,
      listRowCount,
      listLimit,
      listIsPartial: Boolean(data?.isPartial),
    });
  const actionsTotalDisplay = `${totalAccuracy === 'estimate' ? '~' : ''}${formatNumber(effectiveTotal, true)}${totalAccuracy === 'lower-bound' ? '+' : ''}`;
  const offerCompleteScan =
    listSampled && (Boolean(data?.isPartial) || effectiveTotal > 0);
  const displayedStageCountsArePartial = Boolean(
    summaryData?.stageCountsArePartial,
  );
  const countsDisagree = doInvocationCountsDisagree({
    isSettled:
      !isFetching &&
      !isSummaryFetching &&
      !listError &&
      !isSummaryError &&
      summaryUpdatedAt >= listFetchStartedAt,
    statusChangedCount,
    summaryMatchCount: summaryMatchingCount,
    listIsAvailable: data != null,
    listRowCount,
    listLimit,
    listIsPartial: Boolean(data?.isPartial),
  });
  const listSnapshotIsComplete = isInvocationListSnapshotComplete({
    summaryMatchCount: summaryMatchingCount,
    listIsAvailable: data != null,
    listRowCount,
    listLimit,
    listIsPartial: Boolean(data?.isPartial),
  });
  const listFilters = listInvocationsParameters.filters;
  const serviceFilter = listFilters?.find(
    ({ field }) => field === 'target_service_name',
  );
  const selectedServiceIds =
    serviceFilter?.type === 'STRING_LIST' && serviceFilter.operation === 'IN'
      ? serviceFilter.value
      : undefined;
  const otherFiltersKey = JSON.stringify([
    listFilters?.filter(({ field }) => field !== 'target_service_name') ?? [],
    listRefreshCount,
  ]);
  const [allServiceCounts, setAllServiceCounts] = useState<{
    key: string;
    list: typeof data;
    byService: Map<string, number>;
    takenAt: number;
  }>();
  if (
    listSnapshotIsComplete &&
    !serviceFilter &&
    data &&
    (allServiceCounts?.key !== otherFiltersKey ||
      allServiceCounts.list !== data)
  ) {
    setAllServiceCounts({
      key: otherFiltersKey,
      list: data,
      byService: countListRowsByService(data),
      takenAt: dataUpdatedAt,
    });
  }
  const listServiceCounts = useMemo<ListServiceCounts | undefined>(() => {
    const current = listSnapshotIsComplete
      ? countListRowsByService(data)
      : undefined;
    if (!serviceFilter) return current && { byService: current };
    if (!selectedServiceIds) return undefined;
    const selected = new Set(selectedServiceIds);
    const cached =
      allServiceCounts?.key === otherFiltersKey &&
      listFetchStartedAt - allServiceCounts.takenAt <= SUMMARY_MAX_AGE_MS
        ? allServiceCounts.byService
        : undefined;
    if (!cached) {
      return (
        current && { byService: current, covers: (id) => selected.has(id) }
      );
    }
    const byService = new Map(cached);
    for (const id of selected) byService.set(id, current?.get(id) ?? 0);
    return {
      byService,
      covers: (id) => current !== undefined || !selected.has(id),
    };
  }, [
    listSnapshotIsComplete,
    data,
    serviceFilter,
    selectedServiceIds,
    allServiceCounts,
    otherFiltersKey,
    listFetchStartedAt,
  ]);
  const isFilteredListLoading =
    hasStatusFilter(statusFilter) && isFetching && data == null;
  const serviceTabs = useServiceTabs(
    summaryData,
    deploymentsData,
    statusFilter,
    isStageSummaryLoading || isFilteredListLoading,
    listServiceCounts,
  );

  const canSortByLastTransition = supportsTransitionSort(
    searchParams,
    transitionSort,
  );
  const listSortSelection = deriveSortFromUrl(
    searchParams,
    canSortByLastTransition,
    getDefaultSort(transitionSort),
  );
  const headerSortDescriptor: SortDescriptor | undefined =
    listSortSelection.field === SORT_NONE
      ? undefined
      : {
          column: listSortSelection.field,
          direction:
            listSortSelection.order === 'ASC' ? 'ascending' : 'descending',
        };
  const changeSort = (sort: SortSelection) => {
    const next = new URLSearchParams(searchParams);
    if (sort.field === SORT_NONE) {
      next.set(SORT_QUERY_PREFIX + 'field', SORT_NONE);
      next.delete(SORT_QUERY_PREFIX + 'order');
    } else {
      const selection = { field: sort.field, order: sort.order };
      setSort(next, selection);
      setUserLastSort(selection);
    }
    setSearchParams(next, { preventScrollReset: true });
  };
  const changeHeaderSort = (descriptor: SortDescriptor | undefined) =>
    changeSort(
      descriptor
        ? {
            field:
              descriptor.column === 'transitioned_at'
                ? 'transitioned_at'
                : 'created_at',
            order: descriptor.direction === 'ascending' ? 'ASC' : 'DESC',
          }
        : { field: SORT_NONE, order: 'DESC' },
    );
  const {
    selectedIds: selectedInvocationIds,
    setSelectedIds: setSelectedInvocationIds,
  } = useInvocationSelection(data?.rows, JSON.stringify(queryKey));

  const listRows = data?.rows;
  const hash = useMemo(
    () => 'hash' + (firstPage?.rows ?? []).map(({ id }) => id).join(''),
    [firstPage],
  );
  const hasListSort = Boolean(listSort);
  const lastPage = pages?.at(-1);
  const isLastBatchShort =
    lastPage !== undefined && lastPage.rows.length < lastPage.limit;
  const loadMoreState = useMemo<LoadMoreState | undefined>(
    () =>
      hasNextPage
        ? {
            isAvailable: true,
            isLoading: isFetchingNextPage,
            isBusy: isFetchingAnyPage,
            isPaused: isLastBatchShort,
            error: isFetchNextPageError ? error : null,
          }
        : !data || data.rows.length < data.limit
          ? undefined
          : !hasListSort
            ? { isAvailable: false, reason: 'Sort the list to load more' }
            : listSampled
              ? {
                  isAvailable: false,
                  reason: 'Run a complete scan to load more',
                }
              : undefined,
    [
      hasNextPage,
      isFetchingNextPage,
      isFetchingAnyPage,
      isLastBatchShort,
      isFetchNextPageError,
      error,
      data,
      hasListSort,
      listSampled,
    ],
  );
  const tableItems = useMemo<
    (NonNullable<typeof listRows>[number] | BatchBannerRow)[]
  >(() => withBatchBanners(pages, loadMoreState), [pages, loadMoreState]);
  const entryRowIds = useMemo(
    () =>
      tableItems
        .filter((row) => isBatchBannerRow(row) || isVqueueEntry(row))
        .map(({ id }) => id),
    [tableItems],
  );
  const firstInvocation = listRows?.find((row) => !isVqueueEntry(row));
  const firstColumnId = sortedColumnsList[0]?.id;
  const loadNextPage = useCallback(() => {
    void fetchNextPage({ cancelRefetch: false });
  }, [fetchNextPage]);

  const panelColumns = useMemo<PanelTableColumn<ColumnKey>[]>(
    () =>
      sortedColumnsList.map((col) =>
        col.id === 'actions'
          ? {
              id: 'actions' as ColumnKey,
              name: 'Actions',
              width: 40,
              hideLabel: true,
            }
          : {
              id: col.id,
              name: col.name,
              isRowHeader: col.isRowHeader,
              defaultWidth:
                COMPACT_COLUMN_WIDTH[col.id] ?? COLUMN_WIDTH[col.id],
              minWidth:
                COMPACT_MIN_COLUMN_WIDTH[col.id] ??
                MIN_COLUMN_WIDTH[col.id] ??
                80,
              maxWidth: MAX_COLUMN_WIDTH[col.id],
              ...((col.id === 'created_at' ||
                (col.id === 'transitioned_at' && canSortByLastTransition)) && {
                allowsSorting: true,
                preferredSortDirection: 'descending' as const,
              }),
            },
      ),
    [sortedColumnsList, canSortByLastTransition],
  );

  const navigate = useNavigate();
  const basePath = useHref('/');
  const isModifierPressed = useRef(false);

  useEffect(() => {
    const isMac = navigator.platform.toUpperCase().includes('MAC');
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isMac ? e.metaKey : e.ctrlKey) {
        isModifierPressed.current = true;
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (isMac ? !e.metaKey : !e.ctrlKey) {
        isModifierPressed.current = false;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  useEffect(() => {
    const restorableSearchParams = stripTransientQueryParams(searchParams);
    saveLastQuery(restorableSearchParams);
    if (!matchesAnyInvocationPreset(restorableSearchParams)) {
      const recent = new URLSearchParams(restorableSearchParams);
      recent.delete(SAVED_VIEW_QUERY_PARAM);
      recent.delete(SHARED_VIEW_NAME_PARAM);
      setRecent({ type: 'custom', value: recent.toString() });
    }
  }, [searchParams, saveLastQuery, setRecent]);

  const tableCaption =
    isFetching && isSlowQuery ? (
      <SlowQueryOverlay
        isComplete={!listSampled}
        dashboardUrl={observabilityDashboardUrl}
        onSwitchToPartial={() => {
          queryClient.cancelQueries({ queryKey });
          changeListMode(true);
        }}
      />
    ) : undefined;
  const columnsSection = (
    <DropdownSection title="Columns">
      <DropdownMenu
        multiple
        selectable
        selectedItems={selectedColumns}
        onSelect={setSelectedColumns}
      >
        {Object.entries(availableColumnNames)
          .filter(([key]) => key !== 'actions')
          .map(([key, name]) => (
            <DropdownItem key={key} value={key}>
              {name}
            </DropdownItem>
          ))}
      </DropdownMenu>
    </DropdownSection>
  );
  const toolbarControls = (
    <>
      <Sort
        variant="toolbar"
        sortParams={listSortSelection}
        setSortParams={(update) =>
          changeSort(
            typeof update === 'function' ? update(listSortSelection) : update,
          )
        }
        filterFields={(listInvocationsParameters.filters ?? []).map(
          ({ field }) => field,
        )}
      />
      <ViewMenu
        scan={listSampled ? 'partial' : 'complete'}
        onScanChange={(scan) => changeListMode(scan === 'partial')}
      >
        {columnsSection}
      </ViewMenu>
      {/* Share the batch menu with tenant view while preserving the main list's counts and filter schema. */}
      <InvocationBatchActions
        invocationIds={Array.from(selectedInvocationIds)}
        filters={listInvocationsParameters.filters ?? []}
        schema={schema}
        totalCount={effectiveTotal}
        totalCountLabel={actionsTotalDisplay}
      />
      <RefreshButton
        isFetching={isFetching || isSummaryFetching}
        label="Refresh invocations"
        onClick={() => void refreshList()}
      />
    </>
  );
  const tableElement = (
    <InvocationTableLookContext.Provider value="compact">
      <SnapshotTimeProvider lastSnapshot={rowsSnapshot}>
        <PanelTable
          aria-label="Invocations"
          bodyHeadingHeight={36}
          caption={tableCaption}
          columns={panelColumns}
          sortDescriptor={headerSortDescriptor}
          onSortChange={changeHeaderSort}
          columnWidthsStorageKey="invocations-user-col-widths"
          items={tableItems}
          selectionMode="multiple"
          selectedKeys={selectedInvocationIds}
          disabledKeys={entryRowIds}
          onSelectionChange={(keys) =>
            setSelectedInvocationIds(keys as Set<string>)
          }
          onRowAction={(key) => {
            const { pathname, search } = invocationRouteLocation(
              baseUrl,
              String(key),
              searchParams,
            );
            if (isModifierPressed.current) {
              const fullPath = `${basePath}${pathname}`.replace('//', '/');
              window.open(`${fullPath}${search ? `?${search}` : ''}`, '_blank');
            } else {
              navigate({ pathname, search });
            }
          }}
          bodyKey={hash}
          bodyDependencies={[selectedColumns, listError]}
          isLoading={
            isFetching || isQueryNavigationPending || (isLoading && !listError)
          }
          numOfRows={8}
          emptyPlaceholder={
            isTransitionSortError ? (
              <EmptyState
                icon={IconName.ChevronsUpDown}
                title="Can’t sort by Last status change with these filters"
                description="Some filters, such as handler or idempotency key, can only be sorted by creation time."
              >
                <Button variant="secondary" onClick={sortByCreatedAt} size="xs">
                  Sort by Created at
                </Button>
              </EmptyState>
            ) : listError ? (
              <EmptyState
                icon={IconName.TriangleAlert}
                intent="danger"
                title="Couldn’t load invocations"
              >
                <ErrorBanner error={listError} className="w-full" />
              </EmptyState>
            ) : countsDisagree ? (
              <CountsDisagreeEmptyState />
            ) : offerCompleteScan ? (
              <EmptyState
                icon={IconName.ScanSearch}
                title="No matches in this partial scan"
                description="Some invocations match, but this partial scan didn’t surface them. Run a complete scan to search every invocation."
              >
                <Button
                  variant="primary"
                  onClick={() => changeListMode(false)}
                  size="xs"
                >
                  Run a complete scan
                </Button>
              </EmptyState>
            ) : (
              <EmptyState
                icon={IconName.Invocation}
                title="No invocations found"
                description={
                  hasActiveFilters ? (
                    <>
                      No invocations match the current filters. Try adjusting
                      them or{' '}
                      <Link
                        href={withoutFiltersHref(baseUrl, searchParams)}
                        variant="secondary"
                      >
                        clear all filters
                      </Link>
                      .
                    </>
                  ) : (
                    'Invocations will appear here as your services handle requests.'
                  )
                }
              />
            )
          }
          canRecycleRow={isInvocationRow}
          getRowHeaderText={
            firstColumnId === 'id' ? getInvocationHeaderText : undefined
          }
          rowClassName={(row) =>
            isInvocationRow(row)
              ? 'bg-transparent [content-visibility:auto]'
              : 'cursor-default bg-transparent [content-visibility:auto]'
          }
          renderCell={(row, { id }) =>
            isBatchBannerRow(row) ? (
              <BatchBannerCell
                key={id}
                banner={row.batchBanner}
                hasContent={id === firstColumnId}
                onLoadMore={loadNextPage}
              />
            ) : isVqueueEntry(row) ? (
              <VqueueEntryCell key={id} entry={row} column={id} />
            ) : (
              <InvocationCell
                key={reusableColumns.has(id) ? id : row.id}
                column={id}
                invocation={row}
                isVisible
              />
            )
          }
        />
      </SnapshotTimeProvider>
      <Footnote
        data={data}
        totalCount={effectiveTotal}
        totalAccuracy={totalAccuracy}
        hasActiveFilters={hasActiveFilters}
        statusChangedCount={statusChangedCount}
        key={dataUpdate}
      >
        {loadMoreState && (
          <LoadMoreButton state={loadMoreState} onLoadMore={loadNextPage} />
        )}
      </Footnote>
      <NewInvocationsPill
        counts={isFetching ? NO_NEW_INVOCATIONS : newInvocations}
        onClick={() => void showNewInvocations()}
      />
    </InvocationTableLookContext.Provider>
  );
  const onboardingElement = (
    <>
      {OnboardingGuide && (
        <div className="ml-10">
          <OnboardingGuide
            stage="view-invocations"
            service={
              firstInvocation && !isVqueueEntry(firstInvocation)
                ? firstInvocation.target_service_name
                : undefined
            }
          />
        </div>
      )}
    </>
  );
  const formProps = {
    schema,
    isLoading,
    selectedColumns,
    isFetching,
    submitRef,
    onRefresh: refreshList,
    refocusFilterRef,
  };
  const formKey = `${getFormUrlSignature(searchParams)}|${transitionSort}`;

  return (
    <SnapshotTimeProvider lastSnapshot={dataUpdate}>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ListPageHeader icon={IconName.Invocation} title="Invocations">
          Invocations are requests to execute handlers. Follow their lifecycle,
          inspect their journals, and intervene when execution needs attention.
        </ListPageHeader>
        <InvocationsPanel
          leading={
            <InvocationsSavedViews
              searchParams={searchParams}
              baseUrl={baseUrl}
              scan={listSampled ? 'partial' : 'complete'}
            />
          }
          filterBar={
            <InvocationsForm
              key={formKey}
              {...formProps}
              railFilters={isRailVisible ? RAIL_FILTERS : NO_RAIL_FILTERS}
            />
          }
          toolbarControls={toolbarControls}
          table={
            <SubscriptionSourcesContext.Provider value={subscriptionSources}>
              {tableElement}
            </SubscriptionSourcesContext.Provider>
          }
          onboarding={onboardingElement}
          services={serviceTabs}
          byStage={byStage}
          byStatus={byStatus}
          pendingStatuses={pendingStatuses}
          unavailableStatuses={unavailableStatuses}
          countsError={
            isSummaryQueryError ? (summaryData ? 'refresh' : 'load') : undefined
          }
          isSummaryLoading={isStageSummaryLoading}
          isSummaryFetching={isSummaryFetching || isQueryNavigationPending}
          countsArePartial={displayedStageCountsArePartial}
          searchParams={searchParams}
          listResets={listResets}
          baseUrl={baseUrl}
        />
      </div>
    </SnapshotTimeProvider>
  );
}

interface InvocationsFormProps {
  schema: ReturnType<typeof useListInvocationsParameters>['schema'];
  isLoading: boolean;
  selectedColumns: ReturnType<typeof useColumns>['selectedColumns'];
  isFetching: boolean;
  submitRef: RefObject<HTMLButtonElement | null>;
  onRefresh: () => Promise<unknown>;
  refocusFilterRef: RefObject<boolean>;
  railFilters: string[];
}

const RAIL_FILTERS = ['status', 'target_service_name'];
const FILTER_INPUT = 'input[role=combobox]';
const NO_RAIL_FILTERS: string[] = [];

const INVOCATION_ID_PATTERN = /^inv_[0-9a-zA-Z]+$/;

const RAIL_FILTER_VALUES: Record<
  string,
  (value: string | null) => Set<string> | undefined
> = {
  status: parseStatuses,
  target_service_name: parseServiceIds,
};

function filtersShownInRail(
  searchParams: URLSearchParams,
  railFilters: string[],
) {
  return new Set(
    railFilters.filter((id) =>
      Boolean(
        RAIL_FILTER_VALUES[id]?.(
          searchParams.get(`${FILTER_QUERY_PREFIX}${id}`),
        )?.size,
      ),
    ),
  );
}

const chipValueStyles = tv({
  slots: {
    root: 'flex min-w-0 items-center gap-1',
    first: 'max-w-36 min-w-0 truncate',
    more: 'shrink-0 rounded bg-subtle px-1 font-medium text-muted tabular-nums',
  },
});

const URL_PREFIX = /^https?:\/\//;

function readableLabel(label: string) {
  return label.replace(URL_PREFIX, '').replace(/\/$/, '');
}

function chipValueLabels(item: FilterChipProps['item']) {
  const value = item.value.value;
  if (Array.isArray(value)) {
    return value.map(
      (entry) =>
        item.options?.find((option) => option.value === entry)?.label ??
        String(entry),
    );
  }
  return item.valueLabel ? [item.valueLabel] : [];
}

function chipValue(item: FilterChipProps['item']): ReactNode {
  const labels = chipValueLabels(item);
  const [first] = labels;
  const isAny =
    item.type === 'STRING_LIST' &&
    (!item.value.operation || item.value.operation === 'IN') &&
    item.isAllSelected;
  if (first === undefined || isAny) {
    return undefined;
  }
  const s = chipValueStyles();
  if (labels.length === 1) {
    return URL_PREFIX.test(first) ? (
      <span className={s.first()}>{readableLabel(first)}</span>
    ) : undefined;
  }
  return (
    <span className={s.root()}>
      <span className={s.first()}>{readableLabel(first)}</span>
      <span className={s.more()}>+{labels.length - 1}</span>
    </span>
  );
}

function InlineFilterChip(
  props: Pick<FilterChipProps, 'item' | 'onRemove' | 'onUpdate' | 'formRef'>,
) {
  const value = chipValue(props.item);
  return (
    <FilterChip
      {...props}
      appearance="segments"
      renderValue={value ? () => value : undefined}
      valueClassName={value ? 'font-medium text-primary' : undefined}
      showRemove
      popoverPlacement="bottom"
      operationPicker="tabs"
    />
  );
}

const inlineFilterStyles = tv({
  slots: {
    form: 'relative flex min-w-0 flex-auto items-center',
    tagGroup: '',
    input: 'max-w-none min-w-24 flex-[1_1_24ch]',
  },
  variants: {
    hasChips: {
      true: {},
      false: { form: 'max-w-2xl', tagGroup: 'hidden!' },
    },
  },
});

function InlineFilterInput({
  hasChips,
  isItemHidden,
  onItemRemove,
  onInvocationId,
}: {
  hasChips: boolean;
  isItemHidden: (key: string | number) => boolean;
  onItemRemove: () => void;
  onInvocationId: (id: string) => void;
}) {
  const s = inlineFilterStyles({ hasChips });
  return (
    <AddFilterTrigger
      variant="toolbar"
      placeholder="Filter, or paste an invocation ID…"
      title="Filters"
      className="min-w-0 justify-start"
      inputClassName={s.input()}
      tagGroupClassName={s.tagGroup()}
      onItemRemove={onItemRemove}
      isItemHidden={isItemHidden}
      onInputSubmit={(value) => {
        const id = value.trim();
        if (!INVOCATION_ID_PATTERN.test(id)) return false;
        onInvocationId(id);
        return true;
      }}
    >
      {(props) => <InlineFilterChip {...props} />}
    </AddFilterTrigger>
  );
}

function InvocationsForm({
  schema,
  isLoading,
  selectedColumns,
  isFetching,
  submitRef,
  onRefresh,
  refocusFilterRef,
  railFilters,
}: InvocationsFormProps) {
  const navigate = useNavigate();
  const { baseUrl } = useRestateContext();
  const [searchParams] = useInvocationSearchParams();
  const { query, commitQuery } = useInvocationsForm({
    schema,
    isLoading,
    selectedColumns,
    leadingFilters: RAIL_FILTERS,
  });
  const menuSchema = useMemo(() => groupFilterFields(schema), [schema]);
  const hiddenFilters = useMemo(
    () => filtersShownInRail(searchParams, railFilters),
    [searchParams, railFilters],
  );
  const isItemHidden = useCallback(
    (key: string | number) => hiddenFilters.has(String(key)),
    [hiddenFilters],
  );
  const hasChips = query.items.some((item) => !hiddenFilters.has(item.id));
  const formRef = useRef<HTMLFormElement>(null);
  const submitTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const submitSoon = useCallback(() => {
    refocusFilterRef.current =
      document.activeElement?.matches(`${FILTER_INPUT}, :focus-visible`) ??
      false;
    clearTimeout(submitTimer.current);
    submitTimer.current = setTimeout(() => formRef.current?.requestSubmit());
  }, [refocusFilterRef]);
  useEffect(() => {
    if (!refocusFilterRef.current) return;
    refocusFilterRef.current = false;
    formRef.current?.querySelector<HTMLInputElement>(FILTER_INPUT)?.focus();
  }, [refocusFilterRef]);

  return (
    <Form
      ref={formRef}
      action="/query/v2/invocations"
      method="POST"
      className={inlineFilterStyles({ hasChips }).form()}
      onSubmit={async (event) => {
        event.preventDefault();
        const isExplicitSubmit = Boolean(
          (event.nativeEvent as SubmitEvent).submitter,
        );
        const changed = commitQuery();
        if (!changed) refocusFilterRef.current = false;
        if (changed || !isExplicitSubmit) {
          return;
        }
        await onRefresh();
      }}
    >
      <FilterBuilder
        query={query}
        schema={menuSchema}
        multiple
        canRemoveItem={(key) => !isItemHidden(key)}
      >
        <InlineFilterInput
          hasChips={hasChips}
          isItemHidden={isItemHidden}
          onItemRemove={submitSoon}
          onInvocationId={(id) =>
            navigate(invocationRouteLocation(baseUrl, id, searchParams))
          }
        />
      </FilterBuilder>
      <SubmitButton ref={submitRef} isPending={isFetching} className="sr-only">
        Query
      </SubmitButton>
    </Form>
  );
}

function Footnote({
  data,
  totalCount,
  totalAccuracy,
  hasActiveFilters,
  statusChangedCount,
  children,
}: {
  data?: ReturnType<typeof useListInvocationsV2>['data'];
  totalCount: number;
  totalAccuracy: 'exact' | 'estimate' | 'lower-bound';
  hasActiveFilters: boolean;
  statusChangedCount: number;
  children?: ReactNode;
}) {
  const lastSnapshot = useSnapshotTime();
  const visibleCount = data?.rows?.length ?? 0;
  const isTruncated = visibleCount > 0 && visibleCount < totalCount;
  const partialScanHint = data?.isPartial
    ? data.mode === 'sampled'
      ? 'Switch to Complete in View to see every matching invocation'
      : 'Some matching invocations may be missing'
    : undefined;

  return (
    <div className="flex w-full flex-row-reverse flex-wrap items-center gap-2 pt-3 pr-4 pb-2 pl-2 text-center text-xs text-subtle">
      {data && (
        <div className="ml-auto">
          {statusChangedCount > 0 ? (
            <>
              <span className="font-medium text-muted">
                {totalAccuracy === 'estimate' && '~'}
                {formatNumber(totalCount, true)}
                {totalAccuracy === 'lower-bound' && '+'}
              </span>{' '}
              currently matching ·{' '}
              <span className="font-medium text-muted">
                {formatNumber(statusChangedCount)}
              </span>{' '}
              changed status
            </>
          ) : visibleCount === 0 && totalCount === 0 ? (
            'No invocations found'
          ) : totalAccuracy === 'lower-bound' ? (
            <>
              <span className="font-medium text-muted">
                {formatNumber(visibleCount)}+
              </span>{' '}
              {hasActiveFilters && 'matching '}
              {formatPlurals(visibleCount, {
                one: 'invocation',
                other: 'invocations',
              })}
            </>
          ) : (
            <>
              {(isTruncated || totalAccuracy === 'estimate') && (
                <>
                  <span className="font-medium text-muted">
                    {formatNumber(visibleCount)}
                  </span>
                  {' shown of '}
                </>
              )}
              <span className="font-medium text-muted">
                {totalAccuracy === 'estimate' && '~'}
                {formatNumber(totalCount, true)}
              </span>{' '}
              {hasActiveFilters && 'matching '}
              {formatPlurals(totalCount, {
                one: 'invocation',
                other: 'invocations',
              })}
            </>
          )}{' '}
          as of{' '}
          <span className="font-medium">
            <RelativeDate
              date={new Date(lastSnapshot).toISOString()}
              title="Loaded at"
              live
            />
          </span>
          {partialScanHint && (
            <>
              {' · '}
              <span className="-my-1 inline-flex items-center gap-0.5">
                <span className="font-medium text-muted">Partial scan</span>
                <RailInfoButton
                  info={partialScanHint}
                  label="About the partial scan"
                />
              </span>
            </>
          )}
        </div>
      )}
      {data && children}
    </div>
  );
}

export const clientLoader = ({ request }: ClientLoaderFunctionArgs) => {
  const url = new URL(request.url);
  // `request.url` includes the router basename (e.g. web-ui's `/ui`), which
  // the RestateContext `baseUrl` that the page scopes its saved query by does
  // not. Strip the basename (Vite's per-app `BASE_URL`) so the loader reads
  // the same scope bucket the page wrote to.
  const basename = (
    import.meta as ImportMeta & { env: { BASE_URL: string } }
  ).env.BASE_URL.replace(/\/+$/, '');
  const path = url.pathname.startsWith(basename)
    ? url.pathname.slice(basename.length)
    : url.pathname;
  const scope = path.replace(/\/invocations$/, '');
  const knownTransitionSort = getInvocationsTransitionSort(scope);
  const transitionSort = knownTransitionSort
    ? knownTransitionSort.transitionSort
    : isFeatureEnabled('FEATURE_INDEXES_V1')
      ? 'entry-tables'
      : undefined;
  let params = new URLSearchParams(url.searchParams);
  const originalParams = new URLSearchParams(url.searchParams);
  originalParams.sort();
  const originalSearch = originalParams.toString();
  // remove: why removing here
  for (const field of [
    'scheduled_at',
    'scheduled_start_at',
    'restarted_from',
    'first_runnable_at',
  ]) {
    params.delete(`${FILTER_QUERY_PREFIX}${field}`);
  }
  params.sort();

  // Fresh, query-less entry to /invocations (typed URL / app landing): apply the
  // configured default preset. The Invocations nav link and the "All" sub-item
  // both carry params, so only a truly empty URL reaches here — this avoids
  // trapping a user who explicitly cleared their filters back to the All view.
  if (originalSearch === '') {
    const defaultView = getDefaultInvocationView(scope);
    if (defaultView) {
      return redirect(savedViewHref('', defaultView));
    }
    const preset = getDefaultInvocationsPreset();
    if (preset && preset !== 'all') {
      const presetSearch = getInvocationPresetSearch(preset, transitionSort);
      if (presetSearch) {
        return redirect(`?${presetSearch}`);
      }
    }
  }

  // Explicit opt-in to last-filter restoration. The "Back to invocations"
  // link on the detail page navigates here with ?restore=1; no other entry
  // path triggers it. Default navigation (sidebar All, fresh URL, shortcuts)
  // shows the unfiltered view. The flag is consumed and stripped, then we
  // fall through to the redirect at the bottom so the user lands on a clean
  // URL with the restored filter_*/sort_*/column keys.
  if (params.get('restore') === '1') {
    params.delete('restore');
    const lastQuery = getInvocationsLastQuery(scope);
    if (lastQuery) {
      Array.from(lastQuery.keys()).forEach((k) => {
        // Only restore keys the caller hasn't already set — explicit
        // filter_*/sort_*/column on the URL always wins over the saved
        // state. Restoring sort_* (incl. the `sort_field=none` no-sort
        // marker) keeps a chosen No sorting from picking up the default
        // sort on back-navigation; restoring column keeps
        // preset-specific columns (idempotency_key, scheduled_start_at, …).
        // The `column` key repeats per value, but the guard makes the first
        // occurrence append all of them and the rest no-op.
        if (!params.has(k)) {
          lastQuery.getAll(k).forEach((v) => params.append(k, v));
        }
      });
    }
  }

  const statusFilterKey = `${FILTER_QUERY_PREFIX}status`;
  const renamedStatusFilter = renameLegacyStatusFilterParam(
    params.get(statusFilterKey),
  );
  if (renamedStatusFilter) {
    params.set(statusFilterKey, renamedStatusFilter);
    showInfoNotification('Pending is now called New');
  }

  const canSortByTransition = knownTransitionSort
    ? supportsTransitionSort(params, transitionSort)
    : true;
  if (!isSortValid(params, canSortByTransition) && !isNoSort(params)) {
    const userSort = getUserLastSort(canSortByTransition);
    if (userSort) {
      params = setSort(params, {
        field: userSort.field,
        order: userSort.order,
      });
    } else {
      params = setDefaultSort(params, transitionSort);
    }
  }

  if (!isColumnValid(params)) {
    params = setDefaultColumns(params);
  }
  const userCols = params.has(SAVED_VIEW_QUERY_PARAM) ? [] : getUserAddedCols();
  if (userCols.length > 0) {
    const currentCols = params.getAll(COLUMN_QUERY_PREFIX) as ColumnKey[];
    const merged = [...currentCols];
    userCols.forEach((c) => {
      if (!merged.includes(c)) merged.push(c);
    });
    if (merged.length !== currentCols.length) {
      params = setColumns(params, merged);
    }
  }

  params.sort();
  if (params.toString() === originalSearch) {
    return null;
  }
  return redirect(`?${params.toString()}`);
};

export function shouldRevalidate(arg: ShouldRevalidateFunctionArgs) {
  if (!arg.nextUrl.pathname.endsWith('/invocations')) {
    return false;
  }
  return arg.defaultShouldRevalidate;
}

export const invocations = { Component, clientLoader, shouldRevalidate };
