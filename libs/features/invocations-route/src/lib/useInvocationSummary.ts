import {
  getSkipInvocationActionRefreshMeta,
  useInboxInvocationsBreakdownV2,
  useProgressiveInvocationSummaryV2,
  useSummaryInvocationsV2,
} from '@restate/data-access-admin-api-hooks';
import {
  getInvocationStatusesForStage,
  INVOCATION_SUMMARY_STAGES,
  type components,
} from '@restate/data-access-admin-api-spec';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import {
  getInvocationSummaryFacets,
  summarizeIncludedServices,
} from './invocationSummaryFacets';
import { countMatchingGlobalStatuses } from './invocationSummaryMatchCount';
import {
  getFocusFromStatusFilter,
  getSelectedFocusFromStatusFilter,
} from './statusFilter';
import { useStatusBarProps } from './useStatusBarProps';

type InvocationFilter = components['schemas']['InvocationV2FilterItem'];
type InvocationStatus = components['schemas']['InvocationStatus'];

function getStatusFilter(filters: InvocationFilter[] | undefined) {
  const filter = filters?.find(({ field }) => field === 'status');
  return filter?.type === 'STRING_LIST' ? filter : undefined;
}

function getInboxBreakdownServiceNames(
  filters: InvocationFilter[] | undefined,
) {
  if (filters?.length !== 1) return undefined;
  const [filter] = filters;
  if (
    filter?.field !== 'target_service_name' ||
    filter.type !== 'STRING_LIST' ||
    filter.operation !== 'IN' ||
    filter.value.length === 0
  ) {
    return undefined;
  }
  return filter.value;
}

export function useInvocationSummary({
  filters,
  countMode,
  breakdownSampleSize,
  enabled = true,
  withServiceTabs = false,
  scope,
  fetchOnlyOnRefresh = false,
}: {
  filters: InvocationFilter[] | undefined;
  countMode: 'estimate' | 'exact';
  breakdownSampleSize: number;
  enabled?: boolean;
  withServiceTabs?: boolean;
  scope?: string;
  fetchOnlyOnRefresh?: boolean;
}) {
  const queryClient = useQueryClient();
  const statusFilter = getStatusFilter(filters);
  const appliedFilters = filters?.filter(({ field }) => field !== 'status');
  const hasServiceFilter = Boolean(
    appliedFilters?.some(({ field }) => field === 'target_service_name'),
  );
  const selectedStatuses = new Set(statusFilter?.value ?? []);
  const statusIsIncluded = (statuses: InvocationStatus[]) =>
    !statusFilter ||
    statuses.some((status) =>
      statusFilter.operation === 'IN'
        ? selectedStatuses.has(status)
        : !selectedStatuses.has(status),
    );
  const selectsPartOfAStage = INVOCATION_SUMMARY_STAGES.some((stage) => {
    const statuses = getInvocationStatusesForStage(stage);
    const included = statuses.filter((status) => statusIsIncluded([status]));
    return included.length > 0 && included.length < statuses.length;
  });
  const mode =
    countMode === 'estimate'
      ? ({ type: 'sampled', sampleSize: breakdownSampleSize } as const)
      : ({ type: 'exact' } as const);
  const cacheOptions = fetchOnlyOnRefresh
    ? {
        staleTime: Infinity,
        refetchOnReconnect: false,
        meta: getSkipInvocationActionRefreshMeta(),
      }
    : {};
  const summary = useProgressiveInvocationSummaryV2(
    {
      filters: appliedFilters,
      highlightFields: ['target_service_name'],
      mode,
    },
    { enabled, refetchOnWindowFocus: false, ...cacheOptions },
    {
      withBreakdowns:
        !hasServiceFilter || (withServiceTabs && selectsPartOfAStage),
      scope,
    },
  );
  const isFromStats = summary.isFromStats;
  const usesContextualRequest = hasServiceFilter && !isFromStats;
  const contextualBreakdown = useSummaryInvocationsV2(
    {
      filters: appliedFilters,
      mode,
      view: 'all',
    },
    {
      enabled: enabled && usesContextualRequest,
      refetchOnWindowFocus: false,
      ...cacheOptions,
    },
    { scope },
  );
  const inboxBreakdownServiceNames = isFromStats
    ? undefined
    : getInboxBreakdownServiceNames(appliedFilters);
  const contextualInboxBreakdown = useInboxInvocationsBreakdownV2(
    {
      groupBy: 'status',
      mode,
      serviceNames: inboxBreakdownServiceNames ?? [],
    },
    {
      enabled: enabled && inboxBreakdownServiceNames !== undefined,
      refetchOnWindowFocus: false,
      ...cacheOptions,
    },
    { scope },
  );
  const contextualInboxStatusBreakdown =
    contextualInboxBreakdown.data?.groupBy === 'status'
      ? contextualInboxBreakdown.data
      : undefined;
  const stageBuckets = summary.data?.stageBuckets ?? [];
  const statusBuckets = summary.data?.statusBuckets ?? [];
  const facets = getInvocationSummaryFacets(
    summary.data,
    filters,
    isFromStats
      ? summarizeIncludedServices(summary.data)
      : contextualBreakdown.data,
    contextualInboxStatusBreakdown,
  );
  const notCompletedStatuses = stageBuckets
    .filter(({ key }) => key !== 'finished')
    .flatMap(({ statuses }) => statuses);
  const filterBuckets = [
    ...statusBuckets.map((bucket) => ({
      ...bucket,
      isIncluded: statusIsIncluded(bucket.statuses),
    })),
    ...stageBuckets.map((bucket) => ({
      ...bucket,
      isIncluded: statusIsIncluded(bucket.statuses),
    })),
    {
      key: 'not-completed',
      label: 'All not completed',
      statuses: notCompletedStatuses,
      count: stageBuckets
        .filter(({ key }) => key !== 'finished')
        .reduce((count, bucket) => count + bucket.count, 0),
      isIncluded: statusIsIncluded(notCompletedStatuses),
    },
  ];
  const statusBarProps = useStatusBarProps(statusFilter, filterBuckets);
  const matchingCount = summary.data
    ? countMatchingGlobalStatuses(
        {
          ...summary.data,
          stageBuckets: facets.byStage,
          statusBuckets: facets.byStatus,
        },
        statusFilter,
      )
    : undefined;
  const queryKeys = usesContextualRequest
    ? [
        ...summary.queryKeys,
        contextualBreakdown.queryKey,
        ...(inboxBreakdownServiceNames
          ? [contextualInboxBreakdown.queryKey]
          : []),
      ]
    : summary.queryKeys;
  const refresh = useCallback(() => {
    // A matching summary request normally starts earlier in the same render as
    // the list request. Reuse it instead of cancelling and issuing a duplicate.
    void Promise.all(
      queryKeys.map((queryKey) =>
        queryClient.invalidateQueries(
          { queryKey, exact: true },
          { cancelRefetch: false },
        ),
      ),
    );
  }, [queryClient, queryKeys]);
  const contextualBreakdownLoading =
    usesContextualRequest &&
    contextualBreakdown.data === undefined &&
    !contextualBreakdown.isError;
  const contextualBreakdownError =
    usesContextualRequest && contextualBreakdown.isError;
  const contextualInboxBreakdownLoading =
    inboxBreakdownServiceNames !== undefined &&
    contextualInboxBreakdown.data === undefined &&
    !contextualInboxBreakdown.isError;
  const contextualInboxBreakdownError =
    inboxBreakdownServiceNames !== undefined &&
    contextualInboxBreakdown.isError;

  return {
    ...summary,
    queryKeys,
    isFetching:
      summary.isFetching ||
      contextualBreakdown.isFetching ||
      contextualInboxBreakdown.isFetching,
    isBreakdownLoading: (stageName: string) =>
      hasServiceFilter && stageBuckets.some(({ key }) => key === stageName)
        ? stageName === 'inbox' && inboxBreakdownServiceNames !== undefined
          ? contextualInboxBreakdownLoading
          : contextualBreakdownLoading
        : summary.isBreakdownLoading(stageName),
    isBreakdownError: (stageName: string) =>
      hasServiceFilter && stageBuckets.some(({ key }) => key === stageName)
        ? stageName === 'inbox' && inboxBreakdownServiceNames !== undefined
          ? contextualInboxBreakdownError
          : contextualBreakdownError
        : summary.isBreakdownError(stageName),
    refresh,
    matchingCount,
    focus: getFocusFromStatusFilter(statusFilter),
    selectedFocus: getSelectedFocusFromStatusFilter(statusFilter),
    statusFilter,
    hasServiceScope: facets.hasServiceFilter,
    queryDurationMs: Math.max(
      summary.data?.queryDurationMs ?? 0,
      usesContextualRequest
        ? (contextualBreakdown.data?.queryDurationMs ?? 0)
        : 0,
    ),
    breakdownIsSampled: !isFromStats && countMode === 'estimate',
    canSampleBreakdown: !isFromStats,
    fixedBreakdownMode: isFromStats
      ? summary.data?.mode === 'sampled'
        ? ('estimate' as const)
        : ('exact' as const)
      : undefined,
    byStage: facets.byStage.map((bucket) => ({
      name: bucket.key,
      label: bucket.label,
      count: bucket.count,
      statuses: bucket.statuses,
      breakdownIsPartial: bucket.breakdownIsPartial,
      breakdownCoverage: bucket.breakdownCoverage,
    })),
    byStatus: facets.byStatus.map((bucket) => ({
      name: bucket.key,
      label: bucket.label,
      count: bucket.count,
      statuses: bucket.statuses,
    })),
    isLoading: summary.isPending || summary.isPlaceholderData,
    ...statusBarProps,
  };
}
