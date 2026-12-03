import { useMemo, useState, type ReactNode } from 'react';
import { useInvocationSearchParams } from './useInvocationSearchParams';
import { useRestateContext } from '@restate/features-restate-context';
import type { components } from '@restate/data-access-admin-api-spec';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import {
  buildStatusEntries,
  InvocationsBreakdownTooltipContent,
  type StatusBarEntry,
} from '@restate/features-status-chart';
import {
  countMatchingGlobalStatuses,
  countMatchingStatusBuckets,
  type InvocationPopulationCount,
} from './invocationSummaryMatchCount';
import { hasStatusFilter, type StatusFilter } from './statusFilter';
import { formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { FILTER_QUERY_PREFIX } from '@restate/ui-filter-builder';

const ALL_TAB_ID = '__all__';
const RAIL_PARAMS = new Set(['filter_status', 'filter_target_service_name']);

type StatusBucket = components['schemas']['InvocationStatusSummaryBucketV2'];
type ServiceBucket = components['schemas']['InvocationServiceSummaryBucketV2'];
type InvocationSummary = components['schemas']['SummaryInvocationsV2Response'];
type DeploymentsData = NonNullable<
  ReturnType<typeof useListDeployments>['data']
>;

type ServiceRow = {
  id: string;
  count?: number;
  statusBuckets: StatusBucket[];
  statusBreakdown?: StatusBucket[];
};

type TabCount = {
  count?: number;
  accuracy?: InvocationPopulationCount['accuracy'];
};

function countFiltersKey(searchParams: URLSearchParams) {
  return Array.from(searchParams)
    .filter(
      ([name]) =>
        name.startsWith(FILTER_QUERY_PREFIX) && !RAIL_PARAMS.has(name),
    )
    .map(([name, value]) => `${name}=${value}`)
    .sort()
    .join('&');
}

function serviceRows(
  serviceBuckets: ServiceBucket[] | undefined,
  deploymentsData: DeploymentsData | undefined,
  missingCountsAreUnknown: boolean,
) {
  const services: ServiceRow[] = (serviceBuckets ?? []).map(
    ({ service, count, statusBuckets, statusBreakdown }) => ({
      id: service,
      count,
      statusBuckets,
      statusBreakdown,
    }),
  );
  const seen = new Set(services.map(({ id }) => id));
  for (const service of deploymentsData?.sortedServiceNames ?? []) {
    if (!seen.has(service)) {
      services.push({
        id: service,
        count: missingCountsAreUnknown ? undefined : 0,
        statusBuckets: [],
      });
    }
  }
  return services.sort(
    (a, b) => (b.count ?? -1) - (a.count ?? -1) || a.id.localeCompare(b.id),
  );
}

function singleSelectedService(value: string | null) {
  if (!value) return undefined;
  try {
    const filter = JSON.parse(value) as {
      operation?: string;
      value?: unknown;
    };
    return filter.operation === 'IN' &&
      Array.isArray(filter.value) &&
      filter.value.length === 1 &&
      typeof filter.value[0] === 'string'
      ? filter.value[0]
      : undefined;
  } catch {
    return undefined;
  }
}

export function formatServiceTabCount({ count, accuracy = 'exact' }: TabCount) {
  if (count === undefined || (accuracy === 'estimate' && count === 0)) {
    return undefined;
  }
  return `${formatNumber(count, true)}${accuracy === 'lower-bound' ? '+' : ''}`;
}

export type TabBadge = { count: string; total?: string };

export function formatServiceTabBadge(
  total: TabCount,
  matching?: TabCount,
): TabBadge | undefined {
  const formattedTotal = formatServiceTabCount(total);
  if (formattedTotal === undefined) return undefined;
  if (!matching || total.count === 0) return { count: formattedTotal };
  const formattedMatching = formatServiceTabCount(matching);
  if (formattedMatching === undefined) return undefined;
  return { count: formattedMatching, total: formattedTotal };
}

function badgeText(badge: TabBadge | undefined) {
  if (!badge) return undefined;
  return badge.total ? `${badge.count} / ${badge.total}` : badge.count;
}

const countStyles = tv({
  slots: {
    base: 'rounded bg-muted px-1 py-px text-2xs font-medium whitespace-nowrap text-muted tabular-nums',
    denominator: 'opacity-55',
  },
  variants: {
    loading: { true: { base: 'animate-pulse bg-emphasis text-transparent' } },
  },
});

export function TabCountBadge({
  badge,
  isLoading,
  previousCount,
}: {
  badge: TabBadge | undefined;
  isLoading: boolean;
  previousCount?: string;
}) {
  const styles = countStyles({ loading: isLoading });
  const content = isLoading
    ? (previousCount ?? badgeText(badge) ?? '000')
    : badge && (
        <>
          {badge.count}
          {badge.total && (
            <span className={styles.denominator()}> / {badge.total}</span>
          )}
        </>
      );
  if (!content) return null;
  return (
    <span
      className={styles.base()}
      aria-hidden={isLoading || undefined}
      data-loading={isLoading || undefined}
    >
      {content}
    </span>
  );
}

function serviceHref(
  baseUrl: string,
  current: URLSearchParams,
  service?: string,
) {
  const params = new URLSearchParams(current);
  if (service) {
    params.set(
      'filter_target_service_name',
      JSON.stringify({ operation: 'IN', value: [service] }),
    );
  } else {
    params.delete('filter_target_service_name');
  }
  const query = params.toString();
  return `${baseUrl}/invocations${query ? `?${query}` : ''}`;
}

function serviceStatusHref(
  baseUrl: string,
  current: URLSearchParams,
  service: string,
  statuses: StatusBucket['statuses'],
) {
  const params = new URLSearchParams(current);
  params.set(
    'filter_target_service_name',
    JSON.stringify({ operation: 'IN', value: [service] }),
  );
  params.set(
    'filter_status',
    JSON.stringify({ operation: 'IN', value: statuses }),
  );
  const query = params.toString();
  return `${baseUrl}/invocations${query ? `?${query}` : ''}`;
}

function serviceTotalHref(
  baseUrl: string,
  current: URLSearchParams,
  service: string,
) {
  const params = new URLSearchParams(current);
  params.set(
    'filter_target_service_name',
    JSON.stringify({ operation: 'IN', value: [service] }),
  );
  params.delete('filter_status');
  const query = params.toString();
  return `${baseUrl}/invocations${query ? `?${query}` : ''}`;
}

function serviceStatuses(service: ServiceRow) {
  return buildStatusEntries(
    service.statusBuckets.map((bucket) => ({
      status: bucket.key,
      label: bucket.label,
      count: bucket.count,
    })),
  );
}

function serviceBreakdown(
  service: ServiceRow,
  baseUrl: string,
  searchParams: URLSearchParams,
  matching: number | undefined,
  isFiltered: boolean,
  matchingIsPartial: boolean,
  isLoading: boolean,
  currentCount?: InvocationPopulationCount,
) {
  if (isLoading || service.count === undefined) return undefined;

  const buckets = new Map(
    service.statusBuckets.map((bucket) => [bucket.key, bucket]),
  );
  const statuses = serviceStatuses(service);
  return (
    <InvocationsBreakdownTooltipContent
      title={
        <div className="text-base! leading-7 font-medium text-inverse-tertiary!">
          {service.id}
        </div>
      }
      total={service.count}
      filteredTotal={
        isFiltered ||
        (currentCount !== undefined && currentCount.count !== service.count)
          ? (currentCount?.count ?? matching)
          : undefined
      }
      totalLink={serviceTotalHref(baseUrl, searchParams, service.id)}
      statuses={statuses}
      getStatusLink={(statusName) =>
        serviceStatusHref(
          baseUrl,
          searchParams,
          service.id,
          buckets.get(statusName)?.statuses ?? [],
        )
      }
      isStatusDimmed={(statusName) =>
        buckets.get(statusName)?.isIncluded === false
      }
      isSampled={matchingIsPartial}
    />
  );
}

export interface ServiceListEntry {
  id: string;
  name: string;
  href: string;
  badge?: TabBadge;
  previousCount?: string;
  isAll?: boolean;
  isEmpty?: boolean;
  statuses?: StatusBarEntry[];
  breakdown?: ReactNode;
}

export interface ListServiceCounts {
  byService: ReadonlyMap<string, number>;
  covers?: (id: string) => boolean;
}

function matchRank(count: number | undefined) {
  if (count === undefined) return 1;
  return count > 0 ? 0 : 2;
}

export function useServiceTabs(
  summary: InvocationSummary | undefined,
  deploymentsData: DeploymentsData | undefined,
  statusFilter: StatusFilter,
  isLoading = false,
  currentCount?: InvocationPopulationCount,
  listCounts?: ListServiceCounts,
): { entries: ServiceListEntry[]; isLoading: boolean } {
  const [searchParams] = useInvocationSearchParams();
  const { baseUrl } = useRestateContext();
  const orderKey = countFiltersKey(searchParams);
  const [tabLayout, setTabLayout] = useState<{
    baseUrl: string;
    orderKey: string;
    ids: string[];
    countLabels: Record<string, string | undefined>;
  }>({ baseUrl, orderKey, ids: [], countLabels: {} });
  const summaryCountsArePartial = Boolean(
    summary?.mode === 'sampled' || summary?.isPartial,
  );
  const populationIsAvailable = Boolean(
    summary?.stageBuckets.some(({ key }) => key === 'finished'),
  );
  const services = useMemo(() => {
    const rows = serviceRows(
      populationIsAvailable ? summary?.serviceBuckets : undefined,
      deploymentsData,
      summaryCountsArePartial || !populationIsAvailable,
    );
    const keepsOrder =
      tabLayout.baseUrl === baseUrl &&
      (tabLayout.orderKey === orderKey || isLoading || !populationIsAvailable);
    const previousIds = keepsOrder ? tabLayout.ids : [];
    const positions = new Map(previousIds.map((id, index) => [id, index]));
    if (!populationIsAvailable) {
      const present = new Set(rows.map(({ id }) => id));
      rows.push(
        ...previousIds
          .filter((id) => !present.has(id))
          .map((id) => ({
            id,
            count: undefined,
            statusBuckets: [],
          })),
      );
    }
    return rows.sort(
      (a, b) =>
        (positions.get(a.id) ?? previousIds.length) -
        (positions.get(b.id) ?? previousIds.length),
    );
  }, [
    summary?.serviceBuckets,
    deploymentsData,
    summaryCountsArePartial,
    populationIsAvailable,
    tabLayout,
    baseUrl,
    orderKey,
    isLoading,
  ]);
  const { entries, countLabels } = useMemo(() => {
    const selectedId = singleSelectedService(
      searchParams.get('filter_target_service_name'),
    );
    const total: TabCount = {
      count:
        summary &&
        populationIsAvailable &&
        !(summaryCountsArePartial && summary.total === 0)
          ? summary.total
          : undefined,
      accuracy: summary?.stageCountsArePartial ? 'estimate' : 'exact',
    };
    const isFiltered = hasStatusFilter(statusFilter);
    const displayedCurrentCount =
      currentCount &&
      !(currentCount.accuracy === 'estimate' && currentCount.count === 0) &&
      (isFiltered || currentCount.accuracy === 'exact')
        ? currentCount
        : undefined;
    const populationStatuses =
      summary?.stageBuckets.flatMap(({ statuses }) => statuses) ?? [];
    const globalMatch =
      isFiltered && summary
        ? countMatchingGlobalStatuses(summary, statusFilter)
        : undefined;
    const matchingIsPartial = globalMatch?.isPartial ?? false;
    const matchingCount = (service: ServiceRow) => {
      if (!isFiltered || service.count === undefined) return undefined;
      const count =
        service.count === 0
          ? 0
          : countMatchingStatusBuckets(
              service.statusBreakdown ?? service.statusBuckets,
              populationStatuses,
              statusFilter,
            );
      return matchingIsPartial && count === 0 ? undefined : count;
    };
    const matchingAccuracy: TabCount['accuracy'] =
      matchingIsPartial || total.accuracy === 'estimate' ? 'estimate' : 'exact';
    const tabBadge = (tabTotal: TabCount, matching: number | undefined) =>
      formatServiceTabBadge(
        tabTotal,
        isFiltered
          ? { count: matching, accuracy: matchingAccuracy }
          : undefined,
      );
    const listMatch = (id: string) =>
      isFiltered && listCounts && (!listCounts.covers || listCounts.covers(id))
        ? (listCounts.byService.get(id) ?? 0)
        : undefined;
    const serviceMatches = new Map(
      services.map((service) => [
        service.id,
        listMatch(service.id) ?? matchingCount(service),
      ]),
    );
    const badges = new Map<string, TabBadge | undefined>([
      [ALL_TAB_ID, tabBadge(total, globalMatch?.count)],
      ...services.map(({ id, count }) => {
        const fromList = listMatch(id);
        const badge: TabBadge | undefined =
          fromList === undefined
            ? tabBadge(
                { count, accuracy: total.accuracy },
                serviceMatches.get(id),
              )
            : {
                count: formatNumber(fromList, true),
                total: formatServiceTabCount({
                  count,
                  accuracy: total.accuracy,
                }),
              };
        return [id, badge] as const;
      }),
    ]);
    const previousCountLabels =
      tabLayout.baseUrl === baseUrl ? tabLayout.countLabels : {};
    const serviceEntries: ServiceListEntry[] = services.map((service) => ({
      id: service.id,
      name: service.id,
      href: serviceHref(baseUrl, searchParams, service.id),
      badge: badges.get(service.id),
      previousCount: previousCountLabels[service.id],
      isEmpty: isFiltered
        ? serviceMatches.get(service.id) === 0
        : service.count === 0,
      statuses: serviceStatuses(service),
      breakdown: serviceBreakdown(
        service,
        baseUrl,
        searchParams,
        serviceMatches.get(service.id),
        isFiltered,
        matchingIsPartial,
        isLoading,
        selectedId === service.id ? displayedCurrentCount : undefined,
      ),
    }));
    if (isFiltered) {
      serviceEntries.sort((a, b) => {
        const countA = serviceMatches.get(a.id);
        const countB = serviceMatches.get(b.id);
        return (
          matchRank(countA) - matchRank(countB) || (countB ?? 0) - (countA ?? 0)
        );
      });
    }
    return {
      countLabels: Object.fromEntries(
        Array.from(badges, ([id, badge]) => [id, badgeText(badge)]),
      ),
      entries: [
        {
          id: ALL_TAB_ID,
          name: 'All services',
          href: serviceHref(baseUrl, searchParams),
          badge: badges.get(ALL_TAB_ID),
          previousCount: previousCountLabels[ALL_TAB_ID],
          isAll: true,
        },
        ...serviceEntries,
      ],
    };
  }, [
    searchParams,
    summary,
    populationIsAvailable,
    summaryCountsArePartial,
    statusFilter,
    currentCount,
    listCounts,
    services,
    tabLayout,
    baseUrl,
    isLoading,
  ]);
  if (
    populationIsAvailable &&
    !isLoading &&
    (tabLayout.baseUrl !== baseUrl ||
      tabLayout.orderKey !== orderKey ||
      tabLayout.ids.length !== services.length ||
      services.some(({ id }, index) => tabLayout.ids[index] !== id) ||
      Object.entries(countLabels).some(
        ([id, label]) => tabLayout.countLabels[id] !== label,
      ))
  ) {
    setTabLayout({
      baseUrl,
      orderKey,
      ids: services.map(({ id }) => id),
      countLabels,
    });
  }

  return { entries, isLoading };
}
