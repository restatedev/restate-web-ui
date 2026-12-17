import { StatusBullet } from '@restate/features-status-chart';
import { isTabStateParam } from '@restate/ui-content-panel';
import type { RailNavGroup, RailNavItem } from '@restate/ui-rail';
import { useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router';

export const SERVICE_QUERY_PARAM = 'service';
export const STATUS_QUERY_PARAM = 'filter_status';
export const SORT_FIELD_QUERY_PARAM = 'sort_field';
export const SORT_ORDER_QUERY_PARAM = 'sort_order';
export const ALL_STATUSES = 'all';
export const ALL_SERVICES = '';

const PARAMS_KEPT_ACROSS_SERVICES = new Set([
  STATUS_QUERY_PARAM,
  SORT_FIELD_QUERY_PARAM,
  SORT_ORDER_QUERY_PARAM,
]);

export interface StatusNavItem<Status extends string = string> {
  id: Status;
  label: string;
  hint?: string;
  swatch?: string;
  level?: RailNavItem['level'];
}

export function readStatus<Status extends string>(
  searchParams: URLSearchParams,
  statuses: readonly StatusNavItem<Status>[],
) {
  const status = searchParams.get(STATUS_QUERY_PARAM);
  return statuses.find(({ id }) => id === status)?.id;
}

function searchHref(
  pathname: string,
  searchParams: URLSearchParams,
  param: string,
  value: string | undefined,
) {
  const next = new URLSearchParams(searchParams);
  if (value) next.set(param, value);
  else next.delete(param);
  const search = next.toString();
  return search ? `${pathname}?${search}` : pathname;
}

export function useStatusNav(statuses: readonly StatusNavItem[]) {
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();

  return useMemo<RailNavGroup[]>(() => {
    const href = (status?: string) =>
      searchHref(pathname, searchParams, STATUS_QUERY_PARAM, status);
    return [
      {
        id: 'status',
        title: 'Status',
        items: [
          { id: ALL_STATUSES, label: 'All statuses', href: href() },
          ...statuses.map(({ id, label, hint, level, swatch = id }) => ({
            id,
            label,
            hint,
            level,
            href: href(id),
            leading:
              level === 'parent' ? undefined : <StatusBullet name={swatch} />,
          })),
        ],
      },
    ];
  }, [pathname, searchParams, statuses]);
}

function withoutServiceFilters(searchParams: URLSearchParams) {
  return new URLSearchParams(
    Array.from(searchParams).filter(
      ([param]) =>
        PARAMS_KEPT_ACROSS_SERVICES.has(param) || !isTabStateParam(param),
    ),
  );
}

export function useServiceNav(services: string[]) {
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();

  return useMemo<RailNavGroup[]>(() => {
    const current = searchParams.get(SERVICE_QUERY_PARAM) ?? ALL_SERVICES;
    const item = (id: string, label: string) => ({
      id,
      label,
      href: searchHref(
        pathname,
        id === current ? searchParams : withoutServiceFilters(searchParams),
        SERVICE_QUERY_PARAM,
        id,
      ),
    });
    return [
      {
        id: 'services',
        title: 'Services',
        items:
          services.length > 1
            ? [
                item(ALL_SERVICES, 'All services'),
                ...services.map((name) => item(name, name)),
              ]
            : [],
      },
    ];
  }, [pathname, searchParams, services]);
}
