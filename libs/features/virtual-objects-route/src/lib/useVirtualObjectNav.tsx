import { StatusBullet } from '@restate/features-status-chart';
import { isTabStateParam } from '@restate/ui-content-panel';
import type { RailNavGroup } from '@restate/ui-rail';
import { useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import {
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

export function useVirtualObjectStatusNav() {
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();

  return useMemo<RailNavGroup[]>(() => {
    const statusHref = (status?: VirtualObjectStatus) =>
      searchHref(pathname, withVirtualObjectStatus(searchParams, status));

    return [
      {
        id: 'status',
        title: 'Status',
        items: [
          { id: ALL_STATUSES, label: 'All statuses', href: statusHref() },
          ...VIRTUAL_OBJECT_STATUSES.map((status) => ({
            id: status,
            label: STATUS_LABELS[status],
            href: statusHref(status),
            leading: <StatusBullet name={STATUS_SWATCHES[status] ?? status} />,
          })),
        ],
      },
    ];
  }, [pathname, searchParams]);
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
