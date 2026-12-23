import {
  getOverviewRefreshMeta,
  type HookQueryOptions,
} from '@restate/data-access-admin-api';

const MIN_OVERVIEW_REFETCH_INTERVAL = 10_000;
const MIN_STATS_OVERVIEW_REFETCH_INTERVAL = 4_000;
const MAX_OVERVIEW_REFETCH_INTERVAL = 60_000;
const OVERVIEW_REFETCH_DURATION_MULTIPLIER = 10;

export function getMinOverviewRefetchInterval(isFromStats: boolean) {
  return isFromStats
    ? MIN_STATS_OVERVIEW_REFETCH_INTERVAL
    : MIN_OVERVIEW_REFETCH_INTERVAL;
}

export function getOverviewRefetchInterval(
  summaryFetchDuration: number,
  isFromStats: boolean,
) {
  return Math.min(
    MAX_OVERVIEW_REFETCH_INTERVAL,
    Math.max(
      getMinOverviewRefetchInterval(isFromStats),
      summaryFetchDuration * OVERVIEW_REFETCH_DURATION_MULTIPLIER,
    ),
  );
}

const MIN_PROBLEMS_REFETCH_INTERVAL = 10_000;

export function getProblemsRefetchInterval(
  fetchDuration: number | undefined,
  hasError: boolean,
) {
  return Math.max(
    hasError ? MAX_OVERVIEW_REFETCH_INTERVAL : MIN_PROBLEMS_REFETCH_INTERVAL,
    (fetchDuration ?? 0) * OVERVIEW_REFETCH_DURATION_MULTIPLIER,
  );
}

export const OVERVIEW_QUERY_OPTIONS = {
  staleTime: 5 * 60_000,
  meta: getOverviewRefreshMeta(),
};

export const SUMMARY_RENDER_OPTIONS: Pick<
  HookQueryOptions<'/query/v2/invocations/summary', 'post'>,
  'select' | 'notifyOnChangeProps'
> = {
  select: (data) => data && { ...data, queryDurationMs: 0 },
  notifyOnChangeProps: ['data', 'error', 'isPlaceholderData', 'status'],
};
