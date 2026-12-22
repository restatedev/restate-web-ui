import { useCallback, useMemo, useRef, useState } from 'react';
import {
  getInvocationSummaryStageCount,
  getServiceInvocationStageBreakdownV2,
  getInvocationStatusBreakdownV2,
  getServiceInvocationStatusBreakdownV2,
  getServiceLiveStatusCountsFromSummaryV2,
  useLazyServiceInboxStatusBreakdownsV2,
  useListDrainedDeployments,
  useListDeployments,
  useListServices,
  useCanSummarizeInvocationsFromStats,
  useProgressiveInvocationSummaryV2,
  useServiceCatalog,
  useWaitingInvocationsV2,
  useAttentionInvocationsV2,
} from '@restate/data-access-admin-api-hooks';
import { getOverviewRefreshMeta } from '@restate/data-access-admin-api';
import {
  getServiceIssues,
  MIN_TRAFFIC_THRESHOLD,
  type ServiceIssue,
} from '@restate/features-system-health';
import { useRestateContext } from '@restate/features-restate-context';
import {
  getUserBreakdownCountMode,
  setUserBreakdownCountMode,
  type BreakdownCountMode,
} from '@restate/features-user-preference';
import {
  getMinOverviewRefetchInterval,
  getOverviewRefetchInterval,
  getProblemsRefetchInterval,
  SUMMARY_RENDER_OPTIONS,
} from './overviewPolling';
import type { OverviewService } from './sortServices';
import { getMetadataKeys } from './serviceGroups';
import { getProblemIssues, getProblems } from './problems';
import { useShowsNewOverview } from './useShowsNewOverview';

export function useOverviewData({
  deploymentStatusEnabled,
}: {
  deploymentStatusEnabled: boolean;
}) {
  const [breakdownMode, setBreakdownModeState] = useState<BreakdownCountMode>(
    getUserBreakdownCountMode,
  );
  const setBreakdownMode = useCallback((mode: BreakdownCountMode) => {
    setUserBreakdownCountMode(mode);
    setBreakdownModeState(mode);
  }, []);
  const summaryBody = {
    mode:
      breakdownMode === 'estimate'
        ? ({ type: 'sampled', sampleSize: 1_000_000 } as const)
        : ({ type: 'exact' } as const),
  };
  const isSummaryFromStats = useCanSummarizeInvocationsFromStats({});
  const overviewRefetchIntervalRef = useRef<number>(undefined);
  const overviewRefetchInterval = useCallback(
    () =>
      overviewRefetchIntervalRef.current ??
      getMinOverviewRefetchInterval(isSummaryFromStats),
    [isSummaryFromStats],
  );
  const {
    data: { deployments: deploymentsMap } = {},
    isFetched,
    isFetching,
    isError,
    error,
  } = useListDeployments();
  const { data: serviceSummaries, isPending: isServicesPending } =
    useServiceCatalog();
  const {
    data: fullServices,
    isPending: isHandlersPending,
    isError: isHandlersError,
  } = useListServices();
  const servicesMap = useMemo(
    () =>
      new Map<string, OverviewService>(
        Array.from(serviceSummaries, ([name, service]) => [
          name,
          {
            ...service,
            handlers: isHandlersPending
              ? undefined
              : (fullServices.get(name)?.handlers ?? []),
            metadata: fullServices.get(name)?.metadata,
          },
        ]),
      ),
    [fullServices, isHandlersPending, serviceSummaries],
  );
  const metadataKeys = useMemo(
    () => getMetadataKeys(servicesMap.values()),
    [servicesMap],
  );
  const summary = useProgressiveInvocationSummaryV2(summaryBody, {
    refetchInterval: (query) => {
      const queryDurationMs = query.state.data?.queryDurationMs;
      if (queryDurationMs !== undefined) {
        overviewRefetchIntervalRef.current = getOverviewRefetchInterval(
          queryDurationMs,
          isSummaryFromStats,
        );
      }
      return overviewRefetchInterval();
    },
    refetchOnWindowFocus: false,
    ...SUMMARY_RENDER_OPTIONS,
    select: (data) =>
      data && {
        ...data,
        queryDurationMs: getOverviewRefetchInterval(
          data.queryDurationMs,
          isSummaryFromStats,
        ),
      },
    meta: getOverviewRefreshMeta(),
  });
  const inboxCount = getInvocationSummaryStageCount(summary.data, 'inbox');
  const showsNewOverview = useShowsNewOverview();

  const { baseUrl } = useRestateContext();
  const problemsQueryOptions = {
    enabled: showsNewOverview,
    refetchOnWindowFocus: false,
    retry: false,
    meta: getOverviewRefreshMeta(),
  };
  const attention = useAttentionInvocationsV2({
    ...problemsQueryOptions,
    refetchInterval: ({ state }) =>
      getProblemsRefetchInterval(
        state.data?.queryDurationMs,
        Boolean(state.error ?? state.data?.unavailable),
      ),
  });
  const waiting = useWaitingInvocationsV2({
    ...problemsQueryOptions,
    refetchInterval: ({ state }) =>
      getProblemsRefetchInterval(
        state.data?.queryDurationMs,
        Boolean(
          state.error ??
          state.data?.blockedIsUnavailable ??
          state.data?.holdersIsUnavailable,
        ),
      ),
  });
  const attentionUnavailable = [
    ...(attention.data?.unavailable ?? []),
    ...(waiting.data?.blockedIsUnavailable ? ['blocked'] : []),
    ...(waiting.data?.holdersIsUnavailable ? ['holders'] : []),
    ...(waiting.data?.blockedIsPartial ? ['partial'] : []),
    ...(waiting.isError ? ['waiting'] : []),
    ...(attention.isError ? ['attention'] : []),
  ];
  const refetchAttention = () => {
    void attention.refetch();
    void waiting.refetch();
  };
  const problems = useMemo(
    () =>
      getProblems({
        attention: attention.data,
        waiting: waiting.data,
        latestDeployments: new Map(
          Array.from(serviceSummaries, ([name, { deployment_id }]) => [
            name,
            deployment_id,
          ]),
        ),
      }),
    [attention.data, serviceSummaries, waiting.data],
  );
  const retainedCompletions = useMemo(
    () =>
      attention.data && !attention.data.unavailable?.includes('stats')
        ? attention.data.handlers.reduce(
            (total, { retainedCompleted }) => total + retainedCompleted,
            0,
          )
        : undefined,
    [attention.data],
  );
  const waitingByService = useMemo(
    () =>
      new Map(
        (waiting.data?.services ?? []).map((service) => [
          service.service,
          service,
        ]),
      ),
    [waiting.data?.services],
  );

  const byStatus = useMemo(
    () => getInvocationStatusBreakdownV2(summary.data),
    [summary.data],
  );
  const byStage = useMemo(
    () =>
      (summary.data?.stageBuckets ?? []).map((bucket) => ({
        name: bucket.key,
        label: bucket.label,
        count: bucket.count,
        statuses: bucket.statuses,
      })),
    [summary.data?.stageBuckets],
  );
  const invocationCounts = useMemo(
    () =>
      new Map(
        (summary.data?.serviceBuckets ?? []).map(({ service, count }) => [
          service,
          count,
        ]),
      ),
    [summary.data?.serviceBuckets],
  );
  const serviceStageCounts = useMemo(() => {
    const counts = new Map<string, { name: string; count: number }[]>();
    for (const { service } of summary.data?.serviceBuckets ?? []) {
      counts.set(
        service,
        getServiceInvocationStageBreakdownV2(summary.data, service),
      );
    }
    return counts;
  }, [summary.data]);
  const handlerStageCounts = useMemo(
    () =>
      new Map(
        (summary.data?.serviceBuckets ?? []).flatMap(
          ({ service, handlerBuckets = [] }) =>
            handlerBuckets.map(
              ({ handler, statusBuckets }) =>
                [
                  `${service}\x00${handler}`,
                  statusBuckets.map(({ key, count }) => ({ name: key, count })),
                ] as const,
            ),
        ),
      ),
    [summary.data],
  );
  const servicesWithHighInbox = useMemo(
    () =>
      new Set(
        [...serviceStageCounts]
          .filter(([service, stages]) => {
            const inbox = stages.find(({ name }) => name === 'inbox');
            return (
              (inbox?.count ?? 0) >= MIN_TRAFFIC_THRESHOLD &&
              servicesMap?.has(service)
            );
          })
          .map(([service]) => service),
      ),
    [serviceStageCounts, servicesMap],
  );
  const { breakdowns: serviceInboxBreakdowns, load: loadInboxBreakdown } =
    useLazyServiceInboxStatusBreakdownsV2();
  const loadServiceInboxBreakdown = useCallback(
    (service: string) => {
      if (!getServiceLiveStatusCountsFromSummaryV2(summary.data, service)) {
        loadInboxBreakdown(service);
      }
    },
    [loadInboxBreakdown, summary.data],
  );
  const { isNew } = useRestateContext();
  const serviceIssuesMap = useMemo(() => {
    const map = new Map<string, ServiceIssue[]>();
    const problemIssues = showsNewOverview
      ? getProblemIssues(problems, baseUrl)
      : undefined;
    for (const service of servicesMap?.values() ?? []) {
      const inboxBreakdown = serviceInboxBreakdowns.get(service.name);
      const stageCounts = new Map(
        (serviceStageCounts.get(service.name) ?? []).map(({ name, count }) => [
          name,
          count,
        ]),
      );
      const issues = getServiceIssues({
        deployment: deploymentsMap?.get(service.deployment_id),
        statusCounts: problemIssues
          ? new Map()
          : (getServiceLiveStatusCountsFromSummaryV2(
              summary.data,
              service.name,
            ) ??
            (inboxBreakdown
              ? getServiceInvocationStatusBreakdownV2(
                  summary.data,
                  service.name,
                  inboxBreakdown,
                )
              : stageCounts)),
      });
      issues.unshift(...(problemIssues?.get(service.name) ?? []));
      if (issues.length > 0) map.set(service.name, issues);
    }
    return map;
  }, [
    baseUrl,
    deploymentsMap,
    problems,
    serviceInboxBreakdowns,
    serviceStageCounts,
    summary.data,
    servicesMap,
    showsNewOverview,
  ]);

  const {
    data: drainedDeploymentIds = new Set(),
    isPending: isDeploymentStatusLoading,
  } = useListDrainedDeployments({ enabled: deploymentStatusEnabled });
  const isSummaryLoading = summary.isPending || summary.isPlaceholderData;
  const isInboxBreakdownLoading =
    inboxCount > 0 && summary.isBreakdownLoading('inbox');
  const completedBucket = summary.data?.stageBuckets.find(
    ({ key }) => key === 'finished',
  );
  const isCompletedBreakdownPartial = Boolean(
    completedBucket?.breakdownIsPartial,
  );
  const isSummaryError = summary.isError;
  const summaryError = summary.error;
  const hasData = isNew || deploymentsMap !== undefined;
  const isInitialLoading = !showsNewOverview && !isFetched && !isNew;
  const isBare = !showsNewOverview && !isInitialLoading && !hasData;
  const isEmpty =
    !isInitialLoading &&
    hasData &&
    (!deploymentsMap || deploymentsMap.size === 0) &&
    (!showsNewOverview ||
      (!isError &&
        !isSummaryError &&
        !isSummaryLoading &&
        summary.data?.total === 0 &&
        !summary.data.isPartial &&
        !summary.data.stageCountsArePartial &&
        !attention.isPending &&
        !attentionUnavailable.length &&
        !problems.length));
  return {
    servicesMap,
    deploymentsMap,
    byStage,
    byStatus,
    appliedFilters: summary.data?.appliedFilters ?? [],
    totalCount: summary.data?.total ?? 0,
    invocationCounts,
    serviceStageCounts,
    handlerStageCounts,
    servicesWithHighInbox,
    serviceIssuesMap,
    loadServiceInboxBreakdown,
    drainedDeploymentIds,
    isDeploymentStatusLoading,
    isSummaryLoading,
    breakdownMode,
    setBreakdownMode,
    isSummaryFromStats,
    isBreakdownSampled: !summary.isFromStats && breakdownMode === 'estimate',
    isInboxBreakdownLoading,
    isInboxBreakdownError: summary.isBreakdownError('inbox'),
    isCompletedBreakdownLoading: summary.isBreakdownLoading('finished'),
    isCompletedBreakdownError: summary.isBreakdownError('finished'),
    isCompletedBreakdownPartial,
    isSummaryError,
    summaryError,
    isServiceSummaryLoading: isSummaryLoading,
    isServiceSummaryError: isSummaryError,
    overviewRefetchInterval,
    isInitialLoading,
    isBare,
    isEmpty,
    isError,
    error,
    isDeploymentsFetching: isFetching,
    isServicesPending,
    isServiceDetailsPending: isHandlersPending,
    isServiceDetailsError: isHandlersError,
    metadataKeys,
    showsNewOverview,
    waitingByService,
    waitingAsOf: waiting.data?.asOf,
    isWaitingLoading: showsNewOverview && waiting.isPending,
    problems,
    problemsAsOf: attention.data?.asOf ?? waiting.data?.asOf,
    problemsUpdatedAt: Math.max(attention.dataUpdatedAt, waiting.dataUpdatedAt),
    completedSince: attention.data?.completedSince,
    retainedCompletions,
    hasCompletions:
      retainedCompletions !== 0 || Boolean(completedBucket?.count),
    attentionUnavailable,
    refetchAttention,
    isAttentionLoading:
      showsNewOverview && (attention.isPending || waiting.isPending),
    isAttentionFetching: attention.isFetching || waiting.isFetching,
  };
}
