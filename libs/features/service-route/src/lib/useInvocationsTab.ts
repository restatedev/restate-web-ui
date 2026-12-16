import {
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
  type SortSelection,
  parseStatusFilter,
  useInvocationFilterSchema,
  useInvocationSummary,
} from '@restate/features-invocations-route';
import { useInvocationSelection } from '@restate/features-batch-operations';
import { useRestateContext } from '@restate/features-restate-context';
import { toFilterParams } from '@restate/util-invocation-links';
import { formatNumber } from '@restate/util-intl';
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

export function getInvocationsPageParams(
  filters: FilterItem[],
  sort: Parameters<typeof setSort>[1],
) {
  return setSort(toFilterParams(filters), sort);
}

export function useInvocationsTab(
  baseFilters: FilterItem[],
  { enabled, isActive }: { enabled: boolean; isActive: boolean },
) {
  const { baseUrl } = useRestateContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = parseStatusFilter(
    searchParams.get(STATUS_FILTER_QUERY_PARAM),
  );
  const filters: FilterItem[] = [
    ...baseFilters,
    ...(statusFilter ? [statusFilter as FilterItem] : []),
  ];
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
  const summary = useInvocationSummary({
    filters,
    countMode: 'estimate',
    breakdownSampleSize: BREAKDOWN_SAMPLE_SIZE,
    enabled,
  });
  const list = useListInvocationsV2(
    { filters, sort, mode: { type: 'exact' } },
    {
      enabled: enabled && isActive,
      refetchOnMount: true,
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
      staleTime: 0,
      onFetchStart: summary.refresh,
    },
  );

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
  const resultsNotice = getResultsNoticeMessage({
    countsDisagree,
    listIsSettled: !list.isFetching && !list.error,
    isPartial: Boolean(list.data?.isPartial),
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

  const invocationsPageHref = `${baseUrl}/invocations?${getInvocationsPageParams(filters, sort).toString()}`;

  return {
    list,
    isRefreshing: list.isFetching && !list.isFetchingNextPage,
    rowsSnapshot: Math.max(
      list.dataUpdatedAt,
      ...(list.pages ?? []).map((page) => page?.fetchedAt ?? 0),
    ),
    summary,
    statusFilter,
    sort,
    setSortParams,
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
