import { useMemo, useState, type ReactNode } from 'react';
import { useInvocationSearchParams } from './useInvocationSearchParams';
import { useRestateContext } from '@restate/features-restate-context';
import type { components } from '@restate/data-access-admin-api-spec';
import type { ContentPanelTabs } from '@restate/ui-content-panel';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { HoverTooltip } from '@restate/ui-tooltip';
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
const MULTI_TAB_ID = '__multi__';
const MAX_VISIBLE_SERVICE_TABS = 5;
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

function selectedServices(
  value: string | null,
  services: ServiceRow[],
): { selectedId: string; label?: string; services?: ServiceRow[] } {
  if (!value) return { selectedId: ALL_TAB_ID };
  try {
    const filter = JSON.parse(value) as {
      operation?: string;
      value?: unknown;
    };
    if (!Array.isArray(filter.value)) return { selectedId: ALL_TAB_ID };
    if (filter.operation === 'IN') {
      if (filter.value.length === 1 && typeof filter.value[0] === 'string') {
        return { selectedId: filter.value[0] };
      }
      const included = new Set(filter.value);
      return {
        selectedId: MULTI_TAB_ID,
        label: `${filter.value.length} services`,
        services: services.filter(({ id }) => included.has(id)),
      };
    }
    if (filter.operation === 'NOT_IN') {
      const excluded = new Set(filter.value);
      return {
        selectedId: MULTI_TAB_ID,
        label: `All except ${filter.value.length}`,
        services: services.filter(({ id }) => !excluded.has(id)),
      };
    }
  } catch {
    return { selectedId: ALL_TAB_ID };
  }
  return { selectedId: ALL_TAB_ID };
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

function tabLabel(
  label: string,
  badge: TabBadge | undefined,
  isLoading: boolean,
  previousCount?: string,
): ReactNode {
  return (
    <span className="flex items-center gap-1.5">
      <span className="truncate [[role=tab]_&]:max-w-[12ch]" title={label}>
        {label}
      </span>
      <TabCountBadge
        badge={badge}
        isLoading={isLoading}
        previousCount={previousCount}
      />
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

function serviceTabLabel(
  service: ServiceRow,
  baseUrl: string,
  searchParams: URLSearchParams,
  matching: number | undefined,
  isFiltered: boolean,
  matchingIsPartial: boolean,
  isLoading: boolean,
  badge: TabBadge | undefined,
  currentCount?: InvocationPopulationCount,
  previousCount?: string,
) {
  const label = tabLabel(service.id, badge, isLoading, previousCount);
  const breakdown = serviceBreakdown(
    service,
    baseUrl,
    searchParams,
    matching,
    isFiltered,
    matchingIsPartial,
    isLoading,
    currentCount,
  );
  if (!breakdown) return label;
  return (
    <HoverTooltip content={breakdown} size="lg">
      {label}
    </HoverTooltip>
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

export const ALL_SERVICES_ID = ALL_TAB_ID;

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
): ContentPanelTabs & { entries: ServiceListEntry[]; isLoading: boolean } {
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
  const selection = selectedServices(
    searchParams.get('filter_target_service_name'),
    services,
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
  const selectedTotal: TabCount = {
    count: selection.services?.every(({ count }) => count !== undefined)
      ? selection.services.reduce(
          (sum, service) => sum + (service.count ?? 0),
          0,
        )
      : undefined,
    accuracy: total.accuracy,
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
  const globalMatch = isFiltered
    ? summary
      ? countMatchingGlobalStatuses(summary, statusFilter)
      : undefined
    : undefined;
  const matchingIsPartial = globalMatch?.isPartial ?? false;
  const matchingCount = (subset: ServiceRow[]) => {
    if (!isFiltered) return undefined;
    let count = 0;
    for (const service of subset) {
      if (service.count === undefined) return undefined;
      if (service.count === 0) continue;
      const serviceCount = countMatchingStatusBuckets(
        service.statusBreakdown ?? service.statusBuckets,
        populationStatuses,
        statusFilter,
      );
      if (serviceCount === undefined) return undefined;
      count += serviceCount;
    }
    return matchingIsPartial && count === 0 ? undefined : count;
  };
  const matchingAccuracy: TabCount['accuracy'] =
    matchingIsPartial || total.accuracy === 'estimate' ? 'estimate' : 'exact';
  const tabBadge = (tabTotal: TabCount, matching: number | undefined) =>
    formatServiceTabBadge(
      tabTotal,
      isFiltered ? { count: matching, accuracy: matchingAccuracy } : undefined,
    );
  const listMatch = (id: string) =>
    isFiltered && listCounts && (!listCounts.covers || listCounts.covers(id))
      ? (listCounts.byService.get(id) ?? 0)
      : undefined;
  const serviceMatches = new Map(
    services.map((service) => [
      service.id,
      listMatch(service.id) ?? matchingCount([service]),
    ]),
  );
  const badges = new Map<string, TabBadge | undefined>([
    [ALL_TAB_ID, tabBadge(total, globalMatch?.count)],
    [
      MULTI_TAB_ID,
      tabBadge(
        selectedTotal,
        selection.services ? matchingCount(selection.services) : undefined,
      ),
    ],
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
              total: formatServiceTabCount({ count, accuracy: total.accuracy }),
            };
      return [id, badge] as const;
    }),
  ]);
  const countLabels = Object.fromEntries(
    Array.from(badges, ([id, badge]) => [id, badgeText(badge)]),
  );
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
  const previousCountLabels =
    tabLayout.baseUrl === baseUrl ? tabLayout.countLabels : {};
  const items = [
    {
      id: ALL_TAB_ID,
      label: tabLabel(
        'All services',
        badges.get(ALL_TAB_ID),
        isLoading,
        previousCountLabels[ALL_TAB_ID],
      ),
      href: serviceHref(baseUrl, searchParams),
      routerOptions: { flushSync: true, preventScrollReset: true },
    },
    ...(selection.services
      ? [
          {
            id: MULTI_TAB_ID,
            label: tabLabel(
              selection.label ?? 'Selected services',
              badges.get(MULTI_TAB_ID),
              isLoading,
              previousCountLabels[MULTI_TAB_ID],
            ),
          },
        ]
      : []),
    ...services.map((service) => ({
      id: service.id,
      label: serviceTabLabel(
        service,
        baseUrl,
        searchParams,
        serviceMatches.get(service.id),
        isFiltered,
        matchingIsPartial,
        isLoading,
        badges.get(service.id),
        selection.selectedId === service.id ? displayedCurrentCount : undefined,
        previousCountLabels[service.id],
      ),
      href: serviceHref(baseUrl, searchParams, service.id),
      routerOptions: { flushSync: true, preventScrollReset: true },
    })),
  ];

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
      selection.selectedId === service.id ? displayedCurrentCount : undefined,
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
  const entries: ServiceListEntry[] = [
    {
      id: ALL_TAB_ID,
      name: 'All services',
      href: serviceHref(baseUrl, searchParams),
      badge: badges.get(ALL_TAB_ID),
      previousCount: previousCountLabels[ALL_TAB_ID],
      isAll: true,
    },
    ...serviceEntries,
  ];

  return {
    items,
    entries,
    isLoading,
    maxVisible: MAX_VISIBLE_SERVICE_TABS,
    selectedId: selection.selectedId,
  };
}
