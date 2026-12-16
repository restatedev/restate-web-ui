import type { components } from '@restate/data-access-admin-api-spec';
import type { SortDescriptor } from 'react-aria-components';

export type VirtualObjectStatus =
  components['schemas']['VirtualObjectInstanceStatus'];
export type VirtualObjectSort =
  components['schemas']['VirtualObjectInstancesSort'];

export const SERVICE_QUERY_PARAM = 'service';
export const STATUS_QUERY_PARAM = 'filter_status';
const SORT_FIELD_QUERY_PARAM = 'sort_field';
const SORT_ORDER_QUERY_PARAM = 'sort_order';

export const VIRTUAL_OBJECT_STATUSES = [
  'running',
  'backing-off',
  'paused',
  'suspended',
  'queued',
  'idle',
] as const satisfies VirtualObjectStatus[];

export const VIRTUAL_OBJECT_SORT_FIELDS = [
  { id: 'last_enqueued_at', label: 'Last activity' },
  { id: 'inbox', label: 'Inbox' },
] as const satisfies { id: VirtualObjectSort['field']; label: string }[];

export function isVirtualObjectStatus(
  value: string | null,
): value is VirtualObjectStatus {
  return VIRTUAL_OBJECT_STATUSES.some((status) => status === value);
}

export function readVirtualObjectStatus(searchParams: URLSearchParams) {
  const status = searchParams.get(STATUS_QUERY_PARAM);
  return isVirtualObjectStatus(status) ? status : undefined;
}

export function withVirtualObjectStatus(
  searchParams: URLSearchParams,
  status: VirtualObjectStatus | undefined,
) {
  const next = new URLSearchParams(searchParams);
  if (status) next.set(STATUS_QUERY_PARAM, status);
  else next.delete(STATUS_QUERY_PARAM);
  return next;
}

const DEFAULT_SORT: VirtualObjectSort = {
  field: 'last_enqueued_at',
  order: 'DESC',
};

export function toVirtualObjectSort(
  descriptor: SortDescriptor | undefined,
): VirtualObjectSort {
  const field = VIRTUAL_OBJECT_SORT_FIELDS.find(
    ({ id }) => id === descriptor?.column,
  )?.id;
  return descriptor && field
    ? { field, order: descriptor.direction === 'ascending' ? 'ASC' : 'DESC' }
    : DEFAULT_SORT;
}

export function readVirtualObjectSort(
  searchParams: URLSearchParams,
): VirtualObjectSort {
  const field = searchParams.get(SORT_FIELD_QUERY_PARAM);
  return {
    field:
      VIRTUAL_OBJECT_SORT_FIELDS.find(({ id }) => id === field)?.id ??
      DEFAULT_SORT.field,
    order:
      searchParams.get(SORT_ORDER_QUERY_PARAM) === 'ASC'
        ? 'ASC'
        : DEFAULT_SORT.order,
  };
}

export function withVirtualObjectSort(
  searchParams: URLSearchParams,
  { field, order }: VirtualObjectSort,
) {
  const next = new URLSearchParams(searchParams);
  next.set(SORT_FIELD_QUERY_PARAM, field);
  next.set(SORT_ORDER_QUERY_PARAM, order);
  return next;
}

export function searchHref(pathname: string, searchParams: URLSearchParams) {
  const search = searchParams.toString();
  return search ? `${pathname}?${search}` : pathname;
}
