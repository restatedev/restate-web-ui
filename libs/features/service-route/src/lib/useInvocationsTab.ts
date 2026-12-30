import {
  useHasInvocationEntryIndexes,
  useInvocationTransitionSort,
  useListInvocationsV2,
} from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import { transitionSortSupportsFilters } from '@restate/data-access-query';
import {
  deriveSortFromUrl,
  doInvocationCountsDisagree,
  formatServiceTabBadge,
  getListRowCounts,
  getResultsNoticeMessage,
  resolveInvocationPopulationCount,
  setSort,
  SORT_NONE,
  type ScanMode,
  type SortSelection,
  parseStatusFilter,
  useInvocationFilterSchema,
  useInvocationSummary,
} from '@restate/features-invocations-route';
import { useInvocationSelection } from '@restate/features-batch-operations';
import { useRestateContext } from '@restate/features-restate-context';
import { toFilterParams } from '@restate/util-invocation-links';
import { formatNumber } from '@restate/util-intl';
import { toScopeFilters } from '@restate/util-scope';
import { SCAN_QUERY_PARAM } from '@restate/util-sidebar-nav';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';

type FilterItem = components['schemas']['InvocationV2FilterItem'];

export const STATUS_FILTER_QUERY_PARAM = 'filter_status';
const BREAKDOWN_SAMPLE_SIZE = 1_000_000;
const CREATED_SORT = { field: 'created_at', order: 'DESC' } as const;

export function getInvocationsTabSort(
  params: URLSearchParams,
  canSortByTransition: boolean,
) {
  const { field, order } = deriveSortFromUrl(
    params,
    canSortByTransition,
    CREATED_SORT,
  );
  return field === SORT_NONE ? CREATED_SORT : { field, order };
}

export function writeInvocationsTabSort(
  params: URLSearchParams,
  { field, order }: SortSelection,
) {
  return setSort(
    new URLSearchParams(params),
    field === SORT_NONE ? CREATED_SORT : { field, order },
  );
}

export function getInvocationsTabScan(
  params: URLSearchParams,
  hasEntryIndexes: boolean | undefined,
): ScanMode | undefined {
  if (hasEntryIndexes !== false) return undefined;
  return params.get(SCAN_QUERY_PARAM) === 'complete' ? 'complete' : 'partial';
}

export function getInvocationsPageParams(
  filters: FilterItem[],
  sort: Parameters<typeof setSort>[1],
  scan?: ScanMode,
) {
  const params = setSort(toFilterParams(filters), sort);
  if (scan) params.set(SCAN_QUERY_PARAM, scan);
  return params;
}

export function useInvocationsTab(
  baseFilters: FilterItem[],
  { enabled, isActive }: { enabled: boolean; isActive: boolean },
) {
  const { baseUrl, scope, invocationsListOptions } = useRestateContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = parseStatusFilter(
    searchParams.get(STATUS_FILTER_QUERY_PARAM),
  );
  const clearFilters = statusFilter
    ? () =>
        setSearchParams(
          (prev) => {
            const params = new URLSearchParams(prev);
            params.delete(STATUS_FILTER_QUERY_PARAM);
            return params;
          },
          { preventScrollReset: true },
        )
    : undefined;
  const pageFilters: FilterItem[] = [
    ...baseFilters,
    ...(statusFilter ? [statusFilter as FilterItem] : []),
  ];
  const filters: FilterItem[] = [...pageFilters, ...toScopeFilters(scope)];
  const transitionSort = useInvocationTransitionSort();
  const filterFields = filters.map(({ field }) => field);
  const canSortByTransition = transitionSortSupportsFilters(
    transitionSort,
    filterFields,
  );
  const sort = getInvocationsTabSort(searchParams, canSortByTransition);
  const setSortParams = (selection: SortSelection) => {
    setSearchParams((prev) => writeInvocationsTabSort(prev, selection), {
      preventScrollReset: true,
    });
  };
  const hasEntryIndexes = useHasInvocationEntryIndexes();
  const scan = getInvocationsTabScan(searchParams, hasEntryIndexes);
  const isSampled = scan === 'partial';
  const summary = useInvocationSummary({
    filters,
    countMode: 'estimate',
    breakdownSampleSize: BREAKDOWN_SAMPLE_SIZE,
    enabled,
  });
  const list = useListInvocationsV2(
    {
      filters,
      sort,
      mode: isSampled
        ? { type: 'sampled', sampleSize: invocationsListOptions.sampleSize }
        : { type: 'exact' },
    },
    {
      enabled: enabled && isActive && hasEntryIndexes !== undefined,
      refetchOnReconnect: false,
      onFetchStart: summary.refresh,
    },
  );

  const setScan = (next: ScanMode) => {
    if (next === scan) {
      void list.refetch();
      return;
    }
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set(SCAN_QUERY_PARAM, next);
        return params;
      },
      { preventScrollReset: true },
    );
  };

  const { schema } = useInvocationFilterSchema();
  const rows = list.data?.rows;
  const { selectedIds: selectedInvocationIds, setSelectedIds } =
    useInvocationSelection(rows, JSON.stringify(list.queryKey));
  const { statusChangedCount, matchingRowCount } = useMemo(
    () => getListRowCounts(list.data),
    [list.data],
  );
  const listSnapshot = {
    listIsAvailable: list.data != null,
    listRowCount: matchingRowCount,
    listLimit: list.data?.limit ?? 0,
    listIsPartial: Boolean(list.data?.isPartial || list.hasNextPage),
  };
  const total = resolveInvocationPopulationCount({
    summaryMatchCount: summary.matchingCount,
    ...listSnapshot,
  });
  const countsDisagree = doInvocationCountsDisagree({
    isSettled:
      !list.isFetching &&
      !summary.isFetching &&
      !list.error &&
      !summary.isError,
    statusChangedCount,
    summaryMatchCount: summary.matchingCount,
    ...listSnapshot,
  });
  const showsEveryMatch =
    summary.matchingCount !== undefined &&
    !summary.matchingCount.isPartial &&
    matchingRowCount >= summary.matchingCount.count;
  const isMissingMatches = Boolean(list.data?.isPartial) && !showsEveryMatch;
  const resultsNotice = getResultsNoticeMessage({
    countsDisagree,
    listIsSettled: !list.isFetching && !list.error,
    isPartial: isMissingMatches && !(isSampled && !rows?.length),
    isSampled,
    statusChangedCount,
  });
  const totalLabel = `${total.accuracy === 'estimate' ? '~' : ''}${formatNumber(total.count, true)}${total.accuracy === 'lower-bound' ? '+' : ''}`;

  const hasCompletedStage = summary.byStage.some(
    ({ name }) => name === 'finished',
  );
  const populationCount = hasCompletedStage
    ? summary.byStage.reduce((sum, { count }) => sum + count, 0)
    : undefined;
  const populationIsEstimate = Boolean(summary.data?.stageCountsArePartial);
  const isStatusFiltered = Boolean(statusFilter);
  const matchingCount = summary.matchingCount?.count;
  const matchingIsEstimate = Boolean(summary.matchingCount?.isPartial);
  const tabBadge = useMemo(
    () =>
      formatServiceTabBadge(
        {
          count: populationCount,
          accuracy: populationIsEstimate ? 'estimate' : 'exact',
        },
        isStatusFiltered
          ? {
              count: matchingCount,
              accuracy: matchingIsEstimate ? 'estimate' : 'exact',
            }
          : undefined,
      ),
    [
      populationCount,
      populationIsEstimate,
      isStatusFiltered,
      matchingCount,
      matchingIsEstimate,
    ],
  );
  const isTabBadgeLoading =
    summary.isLoading ||
    (!hasCompletedStage && summary.isBreakdownLoading('finished'));

  const invocationsPageHref = `${baseUrl}/invocations?${getInvocationsPageParams(pageFilters, sort, scan).toString()}`;

  return {
    list,
    isRefreshing: list.isFetching && !list.isFetchingNextPage,
    rowsSnapshot: Math.max(
      list.dataUpdatedAt,
      ...(list.pages ?? []).map((page) => page?.fetchedAt ?? 0),
    ),
    summary,
    clearFilters,
    sort,
    setSortParams,
    scan,
    setScan,
    isMissingMatches,
    invocationsPageHref,
    filters,
    schema,
    selectedInvocationIds,
    setSelectedIds,
    total: total.count,
    countsDisagree,
    resultsNotice,
    totalLabel,
    tabBadge,
    isTabBadgeLoading,
  };
}
