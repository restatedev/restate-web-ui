import {
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { Button } from '@restate/ui-button';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  ContentPanelToolbar,
} from '@restate/ui-content-panel';
import { tv } from '@restate/util-styles';
import {
  buildStatusEntries,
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
} from '@restate/ui-rail';
import type { PopulationEntry } from './model';
import { ServiceList } from './ServiceList';
import { StatusTree } from './StatusTree';
import { useFilterNavigation } from './useFilterNavigation';
import { useHeld } from '@restate/ui-loading';

const styles = tv({
  slots: {
    toolbar: 'flex w-full min-w-0 flex-wrap items-start gap-x-6 gap-y-2',
    filters:
      'flex min-w-0 flex-[1_1_18rem] flex-wrap items-start gap-2 max-md:basis-full',
    controls:
      'ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1 max-md:grow max-sm:gap-0.5 max-[22rem]:-ml-(--sidebar-toggle-gap) md:min-w-[min(100%,26rem)] md:pointer-coarse:min-w-[min(100%,27rem)]',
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

export function InvocationsPanel({
  filterBar,
  toolbarControls,
  table,
  onboarding,
  services,
  byStage,
  byStatus,
  pendingStatuses,
  unavailableStatuses,
  countsError,
  isSummaryLoading,
  isSummaryFetching,
  countsArePartial,
  searchParams,
  listResets = 0,
  baseUrl,
  leading,
}: {
  leading?: ReactNode;
  filterBar: ReactNode;
  toolbarControls: ReactNode;
  table: ReactNode;
  onboarding: ReactNode;
  services: { entries: ServiceListEntry[]; isLoading: boolean };
  byStage: PopulationEntry[];
  byStatus: PopulationEntry[];
  pendingStatuses: ReadonlySet<string>;
  unavailableStatuses: ReadonlySet<string>;
  countsError?: 'load' | 'refresh';
  isSummaryLoading: boolean;
  isSummaryFetching: boolean;
  countsArePartial: boolean;
  searchParams: URLSearchParams;
  listResets?: number;
  baseUrl: string;
}) {
  const railId = useId();
  const s = styles();
  const filters = useFilterNavigation(baseUrl, searchParams);
  const statusTotal = byStatus.reduce((sum, { count }) => sum + count, 0);
  const isStatusPending =
    isSummaryLoading || (isSummaryFetching && statusTotal === 0);
  const heldByStatus = useHeld(byStatus, isStatusPending);
  const heldByStage = useHeld(byStage, isStatusPending);
  const isStatusRefreshing = isStatusPending && heldByStatus !== byStatus;
  const heldServices = useHeld(services.entries, services.isLoading);
  const isServicesRefreshing =
    services.isLoading && heldServices !== services.entries;
  const serviceSearch = useRailSearch(serviceCount(heldServices));
  const servicesTitle =
    services.isLoading && !isServicesRefreshing
      ? 'Services'
      : `Services · ${serviceCount(heldServices)}`;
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
      ? 'Could not load counts'
      : countsError === 'refresh'
        ? 'Could not refresh counts'
        : unavailableStatuses.size > 0
          ? 'Could not load some counts'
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
    <ContentPanel>
      <ContentPanelToolbar variant="search">
        <div className={s.toolbar()}>
          <div className={s.filters()}>
            {leading}
            {filterBar}
          </div>
          <div className={s.controls()}>{toolbarControls}</div>
        </div>
      </ContentPanelToolbar>
      <ContentPanelBody>
        <RailLayout ref={splitRef}>
          <Rail
            id={railId}
            aria-label="Filters"
            resizeLabel="Resize filters"
            widthStorageKey="restate:invocations-rail-width"
          >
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
                onChange={filters.setStatuses}
              />
            </RailSection>
            <RailSection
              variant="filter"
              title={servicesTitle}
              info={estimated}
              action={
                <span className={s.actions()}>
                  {clearServices}
                  <RailSearchButton
                    search={serviceSearch}
                    label="Find a service"
                  />
                </span>
              }
            >
              <ServiceList
                entries={heldServices}
                selectedIds={filters.services}
                isLoading={services.isLoading && !isServicesRefreshing}
                isRefreshing={isServicesRefreshing}
                search={serviceSearch}
                onChange={filters.setServices}
              />
            </RailSection>
          </Rail>
          <RailMain bottomSpace>
            <ContentPanelSection flush>{table}</ContentPanelSection>
            {onboarding}
          </RailMain>
        </RailLayout>
      </ContentPanelBody>
    </ContentPanel>
  );
}
