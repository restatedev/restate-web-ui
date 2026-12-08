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
import { ClearFiltersButton } from './ClearFiltersButton';
import type { PopulationEntry } from './model';
import { RailSection } from './RailList';
import { RailResizer, useRailWidth } from './RailResizer';
import {
  ServiceList,
  ServiceSearchButton,
  useServiceSearch,
} from './ServiceList';
import { StatusTree } from './StatusTree';
import { useFilterNavigation } from './useFilterNavigation';
import { useHeld } from './useHeld';

const styles = tv({
  slots: {
    split: 'flex min-h-0 flex-1',
    railColumn: 'flex shrink-0 border-r border-default/80 max-md:hidden',
    railFrame:
      'sticky top-[calc(var(--cp-toolbar-top,0px)+var(--cp-toolbar-height,0px)-var(--cp-toolbar-tuck,0px)-var(--cp-toolbar-tuck,0px))] flex max-h-[calc(100dvh-var(--cp-toolbar-top,0px)-var(--cp-toolbar-height,0px)+var(--cp-toolbar-tuck,0px)+var(--cp-toolbar-tuck,0px))] w-[var(--invocations-rail-width,16rem)] shrink-0 flex-col self-start',
    rail: 'relative flex min-h-0 [scrollbar-width:thin] flex-col gap-3 overflow-x-hidden overflow-y-auto px-2 pt-[calc(0.5rem+var(--cp-toolbar-tuck,0px))] pb-4',
    main: 'min-w-0 flex-1 pb-32',
    toolbar:
      '@container flex w-full min-w-0 flex-wrap items-end justify-end gap-2',
    filter:
      'mr-auto flex min-w-0 flex-1 items-center gap-1 @max-[48rem]:basis-full',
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
  newByStatus,
  pendingStatuses,
  unavailableStatuses,
  countsError,
  isSummaryLoading,
  isSummaryFetching,
  countsArePartial,
  searchParams,
  listResets = 0,
  baseUrl,
}: {
  filterBar: ReactNode;
  toolbarControls: ReactNode;
  table: ReactNode;
  onboarding: ReactNode;
  services: { entries: ServiceListEntry[]; isLoading: boolean };
  byStage: PopulationEntry[];
  byStatus: PopulationEntry[];
  newByStatus?: ReadonlyMap<string, number>;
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
  const railWidth = useRailWidth();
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
  const serviceSearch = useServiceSearch(heldServices);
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
      onClick={() => filters.setStatuses(undefined)}
    >
      Clear
    </Button>
  );
  const clearServices = filters.services && (
    <Button
      variant="ghost"
      size="xs"
      onClick={() => filters.setServices(undefined)}
    >
      Clear
    </Button>
  );

  return (
    <ContentPanel>
      <ContentPanelToolbar variant="search">
        <div className={s.toolbar()}>
          <div className={s.filter()}>{filterBar}</div>
          <ClearFiltersButton baseUrl={baseUrl} searchParams={searchParams} />
          {toolbarControls}
        </div>
      </ContentPanelToolbar>
      <ContentPanelBody>
        <div ref={splitRef} className={s.split()}>
          <div className={s.railColumn()}>
            <div ref={railWidth.frameRef} className={s.railFrame()}>
              <aside id={railId} className={s.rail()} aria-label="Filters">
                <RailSection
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
                    newByStatus={newByStatus}
                    pendingStatuses={pendingStatuses}
                    unavailableStatuses={unavailableStatuses}
                    selected={filters.statuses}
                    isLoading={isStatusPending && !isStatusRefreshing}
                    isRefreshing={isStatusRefreshing}
                    onChange={filters.setStatuses}
                  />
                </RailSection>
                <RailSection
                  title={servicesTitle}
                  info={estimated}
                  action={
                    <span className={s.actions()}>
                      {clearServices}
                      <ServiceSearchButton search={serviceSearch} />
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
              </aside>
              <RailResizer rail={railWidth} controls={railId} />
            </div>
          </div>
          <div className={s.main()}>
            <ContentPanelSection flush>{table}</ContentPanelSection>
            {onboarding}
          </div>
        </div>
      </ContentPanelBody>
    </ContentPanel>
  );
}
