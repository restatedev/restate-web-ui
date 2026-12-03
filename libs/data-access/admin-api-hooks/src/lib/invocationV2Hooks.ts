import type { components } from '@restate/data-access-admin-api-spec';
import {
  adminApi,
  useAdminBaseUrl,
  useAPIStatus,
  useIsMetaLoaded,
  useQueryHandlerFeatures,
  type HookQueryOptions,
} from '@restate/data-access-admin-api';
import {
  canSummarizeInvocationsFromStats,
  getInvocationTransitionSort,
  readsInvocationEntryIndexes,
  readsMostActiveTargets,
  type InvocationTransitionSort,
} from '@restate/data-access-query';
import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { alignInvocationSummaryBreakdowns } from './invocationSummaryBreakdowns';
import {
  mergeInvocationListPages,
  useFirstPageRefetch,
  type InvocationListCursor,
} from './invocationListPages';

type InboxBreakdownData =
  components['schemas']['InboxInvocationsBreakdownV2Response'];

type ListInvocationsV2Options = {
  enabled?: boolean;
  staleTime?: number;
  refetchInterval?: number | false;
  refetchOnMount?: boolean | 'always';
  refetchOnWindowFocus?: boolean | 'always';
  refetchOnReconnect?: boolean | 'always';
  retry?: boolean | number;
  pagesOnLeave?: (query: string) => number;
  onFetchStart?: (queryKey: readonly unknown[]) => void;
};

async function fetchInvocationListPage(
  baseUrl: string,
  body: components['schemas']['ListInvocationsV2RequestBody'],
  signal: AbortSignal,
) {
  const { queryFn, queryKey } = adminApi(
    'query',
    '/query/v2/invocations',
    'post',
    { baseUrl, body },
  );
  const data = await queryFn({
    signal,
    queryKey,
    meta: undefined,
  } as Parameters<typeof queryFn>[0]);
  return data && { ...data, fetchedAt: Date.now() };
}

export function useListInvocationsV2(
  body: components['schemas']['ListInvocationsV2RequestBody'],
  options?: ListInvocationsV2Options,
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const { onFetchStart, pagesOnLeave, ...useQueryOptions } = options ?? {};
  const { queryKey, meta, refetchOnMount } = adminApi(
    'query',
    '/query/v2/invocations',
    'post',
    { baseUrl, body },
  );
  const result = useInfiniteQuery({
    queryKey,
    meta,
    refetchOnMount,
    ...useQueryOptions,
    queryFn: ({ pageParam, signal }) => {
      if (!pageParam) onFetchStart?.(queryKey);
      return fetchInvocationListPage(
        baseUrl,
        pageParam ? { ...body, after: pageParam } : body,
        signal,
      );
    },
    initialPageParam: undefined as InvocationListCursor | undefined,
    getNextPageParam: (lastPage) => lastPage?.next,
    enabled: useQueryOptions.enabled !== false && enabled,
  });
  const pages = result.data;
  const data = useMemo(() => pages && mergeInvocationListPages(pages), [pages]);
  const firstPage = pages?.pages[0];
  const refetchFirstPage = useFirstPageRefetch(
    queryKey,
    result.refetch,
    pagesOnLeave,
    useQueryOptions.staleTime,
  );

  return {
    ...result,
    data,
    firstPage,
    pages: pages?.pages,
    dataUpdatedAt: firstPage?.fetchedAt ?? result.dataUpdatedAt,
    refetch: refetchFirstPage,
    queryKey,
  };
}

export type QueryKeyScope = { scope?: string };

function scopedQueryKey<Key extends readonly unknown[]>(
  queryKey: Key,
  scope: string | undefined,
) {
  return scope ? ([...queryKey, { scope }] as unknown as Key) : queryKey;
}

export function useSummaryInvocationsV2(
  body: components['schemas']['SummaryInvocationsV2RequestBody'],
  options?: HookQueryOptions<'/query/v2/invocations/summary', 'post'>,
  { scope }: QueryKeyScope = {},
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const apiOptions = adminApi(
    'query',
    '/query/v2/invocations/summary',
    'post',
    { baseUrl, body },
  );
  const queryOptions = {
    ...apiOptions,
    queryKey: scopedQueryKey(apiOptions.queryKey, scope),
  };
  const result = useQuery({
    ...queryOptions,
    ...options,
    meta: { ...queryOptions.meta, ...options?.meta },
    enabled: options?.enabled !== false && enabled,
  });

  return {
    ...result,
    queryKey: queryOptions.queryKey,
  };
}

type InvocationSummaryData =
  components['schemas']['SummaryInvocationsV2Response'];

export function mergeInvocationSummaryBreakdowns(
  stages: InvocationSummaryData | undefined,
  breakdowns: InvocationSummaryData | undefined,
) {
  if (!stages || !breakdowns) return stages;

  const stageKeys = new Set(stages.stageBuckets.map((stage) => stage.key));
  const supplementalStages = breakdowns.stageBuckets.filter(
    (stage) => !stageKeys.has(stage.key),
  );
  const refinableStages = [
    ...stages.stageBuckets.filter((stage) => stage.breakdownCanRefine),
    ...supplementalStages,
  ];
  const missingStageKeys = new Set<string>(
    supplementalStages.map((stage) => stage.key),
  );
  const refinableStatuses = new Set(
    refinableStages.flatMap((stage) => stage.statuses),
  );
  const breakdownStages = new Map(
    breakdowns.stageBuckets.map((stage) => [stage.key, stage]),
  );
  const refinedStatusBuckets = breakdowns.statusBuckets.filter((bucket) =>
    bucket.statuses.some((status) => refinableStatuses.has(status)),
  );
  const stageBuckets = [
    ...stages.stageBuckets.map((stage) => {
      if (!stage.breakdownCanRefine) return stage;
      const breakdown = breakdownStages.get(stage.key);
      return breakdown
        ? {
            ...stage,
            breakdownIsPartial: breakdown.breakdownIsPartial,
            breakdownCoverage: breakdown.breakdownCoverage,
            breakdownCanRefine: false,
          }
        : stage;
    }),
    ...supplementalStages,
  ];
  const serviceBuckets = new Map(
    stages.serviceBuckets.map((bucket) => [bucket.service, bucket]),
  );
  for (const breakdownService of breakdowns.serviceBuckets) {
    const stageService = serviceBuckets.get(breakdownService.service);
    const statusBuckets = [...(stageService?.statusBuckets ?? [])];
    const statusBucketIndexes = new Map(
      statusBuckets.map((bucket, index) => [bucket.key, index]),
    );
    for (const bucket of breakdownService.statusBuckets) {
      if (!missingStageKeys.has(bucket.key)) continue;
      const index = statusBucketIndexes.get(bucket.key);
      if (index === undefined) {
        statusBucketIndexes.set(bucket.key, statusBuckets.length);
        statusBuckets.push(bucket);
      } else {
        statusBuckets[index] = bucket;
      }
    }
    serviceBuckets.set(breakdownService.service, {
      ...breakdownService,
      ...stageService,
      count: statusBuckets.reduce((total, bucket) => total + bucket.count, 0),
      statusBuckets,
    });
  }

  return {
    ...stages,
    queryDurationMs: Math.max(
      stages.queryDurationMs,
      breakdowns.queryDurationMs,
    ),
    isPartial: stages.isPartial || breakdowns.isPartial,
    stageCountsArePartial:
      stages.stageCountsArePartial ||
      supplementalStages.some((stage) => stage.breakdownIsPartial),
    total: stageBuckets.reduce((total, stage) => total + stage.count, 0),
    ...alignInvocationSummaryBreakdowns(stageBuckets, [
      ...stages.statusBuckets.filter(
        (bucket) =>
          !bucket.statuses.some((status) => refinableStatuses.has(status)),
      ),
      ...refinedStatusBuckets,
    ]),
    serviceBuckets: [...serviceBuckets.values()].sort((left, right) =>
      right.count !== left.count
        ? right.count - left.count
        : left.service.localeCompare(right.service),
    ),
  };
}

export function useCanSummarizeInvocationsFromStats({
  filters = [],
  highlightFields = [],
}: Pick<
  components['schemas']['SummaryInvocationsV2RequestBody'],
  'filters' | 'highlightFields'
>) {
  const features = useQueryHandlerFeatures();
  const highlighted = new Set<string>(highlightFields);
  return canSummarizeInvocationsFromStats(
    { features },
    filters.filter(({ field }) => !highlighted.has(field)),
  );
}

export function useInvocationTransitionSort(): InvocationTransitionSort {
  return getInvocationTransitionSort({ features: useQueryHandlerFeatures() });
}

export function useHasInvocationEntryIndexes(): boolean | undefined {
  const features = useQueryHandlerFeatures();
  return useIsMetaLoaded()
    ? readsInvocationEntryIndexes({ features })
    : undefined;
}

export function useProgressiveInvocationSummaryV2(
  body: Omit<components['schemas']['SummaryInvocationsV2RequestBody'], 'view'>,
  options?: HookQueryOptions<'/query/v2/invocations/summary', 'post'>,
  {
    withBreakdowns = true,
    scope,
  }: { withBreakdowns?: boolean } & QueryKeyScope = {},
) {
  const isFromStats = useCanSummarizeInvocationsFromStats(body);
  const requestsBreakdowns = withBreakdowns && !isFromStats;
  const stages = useSummaryInvocationsV2(
    isFromStats
      ? { ...body, mode: { type: 'exact' }, view: 'all' }
      : { ...body, view: 'stages' },
    options,
    { scope },
  );
  const refinableStageNames = useMemo(
    () =>
      requestsBreakdowns
        ? (stages.data?.stageBuckets
            .filter((stage) => stage.breakdownCanRefine)
            .map((stage) => stage.key) ?? [])
        : [],
    [requestsBreakdowns, stages.data?.stageBuckets],
  );
  const breakdowns = useSummaryInvocationsV2(
    { ...body, view: 'breakdowns' },
    {
      ...options,
      enabled: options?.enabled !== false && requestsBreakdowns,
    },
    { scope },
  );
  const data = useMemo(
    () =>
      requestsBreakdowns
        ? mergeInvocationSummaryBreakdowns(stages.data, breakdowns.data)
        : stages.data,
    [breakdowns.data, requestsBreakdowns, stages.data],
  );
  const isBreakdownLoading = useCallback(
    (stage: string) =>
      refinableStageNames.includes(
        stage as components['schemas']['InvocationSummaryStageV2'],
      ) &&
      breakdowns.data === undefined &&
      !breakdowns.isError,
    [breakdowns.data, breakdowns.isError, refinableStageNames],
  );
  const isBreakdownError = useCallback(
    (stage: string) =>
      refinableStageNames.includes(
        stage as components['schemas']['InvocationSummaryStageV2'],
      ) && breakdowns.isError,
    [breakdowns.isError, refinableStageNames],
  );

  return {
    ...stages,
    data,
    isFromStats,
    isFetching: stages.isFetching || breakdowns.isFetching,
    isStageFetching: stages.isFetching,
    isBreakdownLoading,
    isBreakdownError,
    queryKeys: requestsBreakdowns
      ? [stages.queryKey, breakdowns.queryKey]
      : [stages.queryKey],
  };
}

export function useInboxInvocationsBreakdownV2(
  body: components['schemas']['InboxInvocationsBreakdownV2RequestBody'],
  options?: HookQueryOptions<'/query/v2/invocations/inbox', 'post'>,
  { scope }: QueryKeyScope = {},
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const apiOptions = adminApi('query', '/query/v2/invocations/inbox', 'post', {
    baseUrl,
    body,
  });
  const queryOptions = {
    ...apiOptions,
    queryKey: scopedQueryKey(apiOptions.queryKey, scope),
  };
  const result = useQuery({
    ...queryOptions,
    ...options,
    meta: { ...queryOptions.meta, ...options?.meta },
    enabled: options?.enabled !== false && enabled,
  });

  return { ...result, queryKey: queryOptions.queryKey };
}

export function useLazyServiceInboxStatusBreakdownsV2() {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const [serviceNames, setServiceNames] = useState<string[]>([]);
  const queries = useQueries({
    queries: serviceNames.map((serviceName) => ({
      ...adminApi('query', '/query/v2/invocations/inbox', 'post', {
        baseUrl,
        body: { groupBy: 'status' as const, serviceNames: [serviceName] },
      }),
      enabled,
      staleTime: Infinity,
    })),
  });
  const breakdowns = useMemo(
    () =>
      new Map(
        serviceNames.flatMap((serviceName, index) => {
          const data = queries[index]?.data as InboxBreakdownData | undefined;
          return data ? [[serviceName, data] as const] : [];
        }),
      ),
    [queries, serviceNames],
  );

  const load = useCallback(
    (serviceName: string) => {
      if (!enabled) return;
      setServiceNames((current) =>
        current.includes(serviceName) ? current : [...current, serviceName],
      );
    },
    [enabled],
  );

  return { breakdowns, load };
}

export function useReadsInvocationEntryIndexes() {
  return readsInvocationEntryIndexes({ features: useQueryHandlerFeatures() });
}

export function useReadsBusiestKeys() {
  return readsMostActiveTargets({ features: useQueryHandlerFeatures() });
}

export function useBusiestKeysV2(
  options?: HookQueryOptions<'/query/v2/invocations/busiest-keys', 'post'>,
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const queryOptions = adminApi(
    'query',
    '/query/v2/invocations/busiest-keys',
    'post',
    { baseUrl, body: {} },
  );
  const result = useQuery({
    ...queryOptions,
    ...options,
    meta: { ...queryOptions.meta, ...options?.meta },
    enabled: options?.enabled !== false && enabled,
  });

  return { ...result, queryKey: queryOptions.queryKey };
}

export function useCompletedInvocationsTimelineV2(
  body: components['schemas']['CompletedInvocationsTimelineV2RequestBody'],
  options?: HookQueryOptions<
    '/query/v2/invocations/completed-timeline',
    'post'
  >,
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const queryOptions = adminApi(
    'query',
    '/query/v2/invocations/completed-timeline',
    'post',
    { baseUrl, body },
  );
  const result = useQuery({
    ...queryOptions,
    ...options,
    meta: { ...queryOptions.meta, ...options?.meta },
    enabled: options?.enabled !== false && enabled,
  });

  return { ...result, queryKey: queryOptions.queryKey };
}

export function useWaitingInvocationsV2(
  options?: HookQueryOptions<'/query/v2/invocations/waiting', 'post'>,
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const queryOptions = adminApi(
    'query',
    '/query/v2/invocations/waiting',
    'post',
    { baseUrl, body: {} },
  );
  const result = useQuery({
    ...queryOptions,
    ...options,
    meta: { ...queryOptions.meta, ...options?.meta },
    enabled: options?.enabled !== false && enabled,
  });

  return { ...result, queryKey: queryOptions.queryKey };
}

export function useAttentionInvocationsV2(
  options?: HookQueryOptions<'/query/v2/invocations/attention', 'post'>,
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const queryOptions = adminApi(
    'query',
    '/query/v2/invocations/attention',
    'post',
    { baseUrl, body: {} },
  );
  const result = useQuery({
    ...queryOptions,
    ...options,
    meta: { ...queryOptions.meta, ...options?.meta },
    enabled: options?.enabled !== false && enabled,
  });

  return { ...result, queryKey: queryOptions.queryKey };
}

export function useFinishedInvocationsBreakdownV2(
  body: components['schemas']['FinishedInvocationsBreakdownV2RequestBody'],
  options?: HookQueryOptions<
    '/query/v2/invocations/finished-breakdown',
    'post'
  >,
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const queryOptions = adminApi(
    'query',
    '/query/v2/invocations/finished-breakdown',
    'post',
    { baseUrl, body },
  );
  const result = useQuery({
    ...queryOptions,
    ...options,
    meta: { ...queryOptions.meta, ...options?.meta },
    enabled: options?.enabled !== false && enabled,
  });

  return { ...result, queryKey: queryOptions.queryKey };
}
