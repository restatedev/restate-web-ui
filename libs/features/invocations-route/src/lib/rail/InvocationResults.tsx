import {
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { Button } from '@restate/ui-button';
import {
  ContentPanelBody,
  ContentPanelSection,
} from '@restate/ui-content-panel';
import { Icon, IconName } from '@restate/ui-icons';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { INVOCATION_SUMMARY_STAGES } from '@restate/data-access-admin-api-spec';
import type { useInvocationSummary } from '../useInvocationSummary';
import { tv } from '@restate/util-styles';
import {
  buildStatusEntries,
  STATUS_LABELS,
  InvocationsBreakdownTooltipContent,
  StackedStatusBar,
} from '@restate/features-status-chart';
import type { ServiceListEntry } from '../useServiceTabs';
import {
  Rail,
  RailLayout,
  RailMain,
  RailSearchButton,
  RailSection,
  useRailSearch,
  useIsRailVisible,
} from '@restate/ui-rail';
import { statusesInStages } from './model';
import { ServiceList } from './ServiceList';
import { StatusTree } from './StatusTree';
import { useFilterNavigation } from './useFilterNavigation';
import { useHeld } from '@restate/ui-loading';

const styles = tv({
  slots: {
    mobile:
      'relative z-20 -mb-[var(--cp-toolbar-tuck,0px)] flex items-center justify-between gap-1 px-2 pt-[calc(var(--cp-toolbar-tuck,0px)+0.5rem)]',
    trigger: 'max-w-[65%] min-w-0',
    label: 'truncate',
    popover: 'w-64 max-w-[calc(100vw-2rem)]',
    actions: 'flex items-center gap-1',
    countsError: 'px-2 py-1 text-xs text-muted',
  },
});

function serviceCount(entries: ServiceListEntry[]) {
  return entries.filter(({ isAll }) => !isAll).length;
}

function resultsKey(searchParams: URLSearchParams) {
  return Array.from(searchParams)
    .filter(([key]) => key.startsWith('filter_') || key.startsWith('sort_'))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
}

function useResultsScrollReset(
  key: string,
  splitRef: RefObject<HTMLDivElement | null>,
  railId: string,
) {
  const previousKey = useRef(key);
  useLayoutEffect(() => {
    if (previousKey.current === key) return;
    previousKey.current = key;
    const split = splitRef.current;
    if (!split) return;
    const railFrame = document.getElementById(railId)?.parentElement;
    const stickyTop = railFrame
      ? Number.parseFloat(getComputedStyle(railFrame).top) || 0
      : 0;
    const top = Math.max(
      0,
      split.getBoundingClientRect().top + window.scrollY - stickyTop,
    );
    if (window.scrollY > top) window.scrollTo({ top, behavior: 'instant' });
  }, [key, splitRef, railId]);
}

type Services = { entries: ServiceListEntry[]; isLoading: boolean };
type Filters = ReturnType<typeof useFilterNavigation>;
export interface InvocationResultsProps {
  table: ReactNode;
  mobileAction?: ReactNode;
  onboarding?: ReactNode;
  services?: Services;
  summary: ReturnType<typeof useInvocationSummary>;
  isSummaryLoading?: boolean;
  isSummaryFetching?: boolean;
  searchParams: URLSearchParams;
  listResets?: number;
  baseUrl?: string;
}

function ServicesFilter({
  services,
  filters,
  countsKey,
  estimated,
}: {
  services: Services;
  filters: Filters;
  countsKey: string;
  estimated?: string;
}) {
  const s = styles();
  const heldServices = useHeld(services.entries, services.isLoading);
  const heldCountsKey = useHeld(countsKey, services.isLoading);
  const isServicesRefreshing =
    services.isLoading && heldServices !== services.entries;
  const serviceSearch = useRailSearch(serviceCount(heldServices));
  const servicesTitle =
    services.isLoading && !isServicesRefreshing
      ? 'Services'
      : `Services · ${serviceCount(heldServices)}`;
  const clearServices = filters.services && (
    <Button
      variant="ghost"
      size="xs"
      aria-label="Clear service filters"
      onClick={() => filters.setServices(undefined)}
    >
      Clear
    </Button>
  );

  return (
    <RailSection
      variant="filter"
      title={servicesTitle}
      info={estimated}
      action={
        <span className={s.actions()}>
          {clearServices}
          <RailSearchButton search={serviceSearch} label="Find a service" />
        </span>
      }
    >
      <ServiceList
        entries={heldServices}
        selectedIds={filters.services}
        isLoading={services.isLoading && !isServicesRefreshing}
        isRefreshing={isServicesRefreshing}
        search={serviceSearch}
        countsKey={heldCountsKey}
        onChange={filters.setServices}
      />
    </RailSection>
  );
}

export function InvocationResults({
  table,
  mobileAction,
  onboarding,
  services,
  summary,
  isSummaryLoading = summary.isLoading,
  isSummaryFetching = summary.isFetching,
  searchParams,
  listResets = 0,
  baseUrl,
}: InvocationResultsProps) {
  const railId = useId();
  const s = styles();
  const filters = useFilterNavigation(
    searchParams,
    baseUrl === undefined ? undefined : `${baseUrl}/invocations`,
  );
  const isRailVisible = useIsRailVisible();
  const { byStage, byStatus } = summary;
  const countsArePartial = Boolean(summary.data?.stageCountsArePartial);
  const countsError = summary.isError
    ? summary.data
      ? 'refresh'
      : 'load'
    : undefined;
  const pendingStatuses = statusesInStages(
    INVOCATION_SUMMARY_STAGES.filter(summary.isBreakdownLoading),
  );
  const unavailableStatuses = statusesInStages(
    countsError === 'load'
      ? [...INVOCATION_SUMMARY_STAGES]
      : INVOCATION_SUMMARY_STAGES.filter(summary.isBreakdownError),
  );
  const statusTotal = byStatus.reduce((sum, { count }) => sum + count, 0);
  const isStatusPending =
    isSummaryLoading || (isSummaryFetching && statusTotal === 0);
  const heldByStatus = useHeld(byStatus, isStatusPending);
  const heldByStage = useHeld(byStage, isStatusPending);
  const countsKey = JSON.stringify([summary.queryKeys, summary.statusFilter]);
  const heldCountsKey = useHeld(countsKey, isStatusPending);
  const isStatusRefreshing = isStatusPending && heldByStatus !== byStatus;
  const splitRef = useRef<HTMLDivElement>(null);
  useResultsScrollReset(
    `${resultsKey(searchParams)}#${listResets}`,
    splitRef,
    railId,
  );

  const heldStatusTotal = heldByStatus.reduce(
    (sum, { count }) => sum + count,
    0,
  );
  const statusEntries = buildStatusEntries(
    heldByStatus.map((entry) => ({
      status: entry.statuses[0] ?? entry.name,
      label: entry.label,
      count: entry.count,
    })),
  );
  const countsMessage =
    countsError === 'load'
      ? 'Couldn’t load counts'
      : countsError === 'refresh'
        ? 'Couldn’t refresh counts'
        : unavailableStatuses.size > 0
          ? 'Couldn’t load some counts'
          : undefined;
  const statusBar = countsMessage ? undefined : (
    <StackedStatusBar
      total={heldStatusTotal}
      statuses={statusEntries}
      isLoading={isStatusPending || pendingStatuses.size > 0}
      ariaLabel="Invocations by status"
      className="min-w-0 flex-1"
      tooltipContent={
        <InvocationsBreakdownTooltipContent
          title="Status"
          total={heldStatusTotal}
          statuses={statusEntries}
          isSampled={countsArePartial}
        />
      }
    />
  );

  const estimated = countsArePartial
    ? 'Counts are estimated from a sample of invocations'
    : undefined;
  const clearStatuses = filters.statuses && (
    <Button
      variant="ghost"
      size="xs"
      aria-label="Clear status filters"
      onClick={() => filters.setStatuses(undefined)}
    >
      Clear
    </Button>
  );

  const statusFilter = (
    <RailSection
      variant="filter"
      title="Status"
      info={estimated}
      summary={statusBar}
      action={clearStatuses}
    >
      {countsMessage && (
        <p role="status" className={s.countsError()}>
          {countsMessage}
        </p>
      )}
      <StatusTree
        byStatus={heldByStatus}
        byStage={heldByStage}
        pendingStatuses={pendingStatuses}
        unavailableStatuses={unavailableStatuses}
        selected={filters.statuses}
        isLoading={isStatusPending && !isStatusRefreshing}
        isRefreshing={isStatusRefreshing}
        countsKey={heldCountsKey}
        onChange={filters.setStatuses}
      />
    </RailSection>
  );
  const rail = (
    <Rail
      id={railId}
      side={services ? 'left' : 'right'}
      aria-label="Filters"
      resizeLabel="Resize filters"
    >
      {statusFilter}
      {services && (
        <ServicesFilter
          services={services}
          filters={filters}
          countsKey={countsKey}
          estimated={estimated}
        />
      )}
    </Rail>
  );
  const selected = filters.statuses ? Array.from(filters.statuses) : [];
  const label =
    selected.length === 1
      ? (STATUS_LABELS[selected[0]!] ?? selected[0])
      : selected.length
        ? `${selected.length} statuses`
        : 'All statuses';
  return (
    <ContentPanelBody>
      <RailLayout ref={splitRef}>
        {services && rail}
        <RailMain bottomSpace>
          {!services && !isRailVisible && (
            <div className={s.mobile()}>
              {mobileAction}
              <Popover>
                <PopoverTrigger>
                  <Button
                    variant="secondary"
                    size="lg"
                    className={s.trigger()}
                    aria-label={`Filter by status, ${label}`}
                  >
                    <Icon name={IconName.ListFilter} size="sm" />
                    <span className={s.label()}>{label}</span>
                    <Icon name={IconName.ChevronsUpDown} size="xs" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className={s.popover()} placement="bottom end">
                  {statusFilter}
                </PopoverContent>
              </Popover>
            </div>
          )}
          <ContentPanelSection flush>{table}</ContentPanelSection>
          {onboarding}
        </RailMain>
        {!services && isRailVisible && rail}
      </RailLayout>
    </ContentPanelBody>
  );
}
