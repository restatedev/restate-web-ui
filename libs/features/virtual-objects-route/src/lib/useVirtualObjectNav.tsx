import {
  DEFAULT_STYLE,
  InvocationsBreakdownTooltipContent,
  StackedStatusBar,
  STATUS_STYLE,
  StatusBullet,
} from '@restate/features-status-chart';
import { isTabStateParam } from '@restate/ui-content-panel';
import {
  RailCount,
  type RailCountTone,
  type RailNavGroup,
} from '@restate/ui-rail';
import { formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import type { useVirtualObjectList } from './useVirtualObjectList';
import {
  isVirtualObjectStatus,
  readVirtualObjectSort,
  readVirtualObjectStatus,
  searchHref,
  SERVICE_QUERY_PARAM,
  VIRTUAL_OBJECT_STATUSES,
  type VirtualObjectStatus,
  withVirtualObjectSort,
  withVirtualObjectStatus,
} from './virtual-objects.search';

export const ALL_STATUSES = 'all';
export const ALL_SERVICES = '';

const STATUS_LABELS: Record<VirtualObjectStatus, string> = {
  running: 'Running',
  'backing-off': 'Backing off',
  paused: 'Paused',
  suspended: 'Suspended',
  queued: 'Queued',
  idle: 'Idle',
};

const STATUS_SWATCHES: Partial<Record<VirtualObjectStatus, string>> = {
  queued: 'inbox',
};

const STATUS_COUNT_TONES: Partial<Record<VirtualObjectStatus, RailCountTone>> =
  {
    'backing-off': 'warning',
    paused: 'warning',
  };

const styles = tv({ slots: { bar: 'min-w-0 flex-1' } });

type VirtualObjectList = ReturnType<typeof useVirtualObjectList>;

export function formatAtLeast(value: number, isPartial: boolean) {
  return `${formatNumber(value)}${isPartial ? '+' : ''}`;
}

export function useVirtualObjectStatusNav({
  counts,
  isCountsPending,
  isIdleCountPending,
  isPartial,
}: Pick<
  VirtualObjectList,
  'counts' | 'isCountsPending' | 'isIdleCountPending' | 'isPartial'
>) {
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();

  return useMemo<RailNavGroup[]>(() => {
    const s = styles();
    const statusHref = (status?: VirtualObjectStatus) =>
      searchHref(pathname, withVirtualObjectStatus(searchParams, status));
    const count = (
      value: number | undefined,
      tone: RailCountTone,
      isLoading: boolean,
      status?: VirtualObjectStatus,
    ) => (
      <RailCount
        value={
          value === undefined ? '–' : formatAtLeast(value, isPartial(status))
        }
        tone={value ? tone : 'empty'}
        isLoading={isLoading}
      />
    );
    const entries = VIRTUAL_OBJECT_STATUSES.map((status) => ({
      name: status,
      label: STATUS_LABELS[status],
      count: counts?.byStatus[status] ?? 0,
      ...(STATUS_STYLE[STATUS_SWATCHES[status] ?? status] ?? DEFAULT_STYLE),
    })).filter((entry) => entry.count > 0);
    const total = counts?.total ?? 0;

    return [
      {
        id: 'status',
        title: 'Status',
        summary: (
          <StackedStatusBar
            total={total}
            statuses={entries}
            isLoading={isIdleCountPending}
            ariaLabel="Virtual Objects by status"
            className={s.bar()}
            tooltipContent={
              <InvocationsBreakdownTooltipContent
                title="Status"
                total={total}
                statuses={entries}
                noun={{ one: 'instance', other: 'instances' }}
                getStatusLink={(name) =>
                  isVirtualObjectStatus(name) ? statusHref(name) : undefined
                }
              />
            }
          />
        ),
        items: [
          {
            id: ALL_STATUSES,
            label: 'All statuses',
            href: statusHref(),
            count: count(counts?.total, 'neutral', isIdleCountPending),
          },
          ...VIRTUAL_OBJECT_STATUSES.map((status) => {
            const isPending =
              status === 'idle' ? isIdleCountPending : isCountsPending;
            return {
              id: status,
              label: STATUS_LABELS[status],
              href: statusHref(status),
              leading: (
                <StatusBullet
                  name={STATUS_SWATCHES[status] ?? status}
                  isEmpty={!isPending && counts?.byStatus[status] === 0}
                />
              ),
              count: count(
                counts?.byStatus[status],
                STATUS_COUNT_TONES[status] ?? 'neutral',
                isPending,
                status,
              ),
            };
          }),
        ],
      },
    ];
  }, [
    counts,
    isCountsPending,
    isIdleCountPending,
    isPartial,
    pathname,
    searchParams,
  ]);
}

function serviceHref(
  pathname: string,
  searchParams: URLSearchParams,
  service: string,
) {
  const next = new URLSearchParams(searchParams);
  if (service !== (searchParams.get(SERVICE_QUERY_PARAM) ?? ALL_SERVICES)) {
    Array.from(next.keys())
      .filter(isTabStateParam)
      .forEach((key) => next.delete(key));
  }
  if (service) next.set(SERVICE_QUERY_PARAM, service);
  else next.delete(SERVICE_QUERY_PARAM);
  return searchHref(
    pathname,
    withVirtualObjectSort(
      withVirtualObjectStatus(next, readVirtualObjectStatus(searchParams)),
      readVirtualObjectSort(searchParams),
    ),
  );
}

export function useVirtualObjectServiceNav(services: string[]) {
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();

  return useMemo<RailNavGroup[]>(
    () => [
      {
        id: 'services',
        title: 'Services',
        items:
          services.length > 1
            ? [
                { id: ALL_SERVICES, label: 'All services' },
                ...services.map((name) => ({ id: name, label: name })),
              ].map((item) => ({
                ...item,
                href: serviceHref(pathname, searchParams, item.id),
              }))
            : [],
      },
    ],
    [pathname, searchParams, services],
  );
}
