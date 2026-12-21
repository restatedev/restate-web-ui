import type { components } from '@restate/data-access-admin-api-spec';
import {
  SORT_FIELD_QUERY_PARAM,
  SORT_ORDER_QUERY_PARAM,
  type StatusNavItem,
} from '@restate/features-state-object-route';
import type { SortDescriptor } from 'react-aria-components';

export type VirtualObjectStatus =
  components['schemas']['VirtualObjectInstanceStatus'];
export type VirtualObjectSort =
  components['schemas']['VirtualObjectInstancesSort'];

export const VIRTUAL_OBJECT_STATUSES = [
  { id: 'queued', label: 'Queued', swatch: 'inbox' },
  { id: 'backing-off', label: 'Backing off' },
  { id: 'running', label: 'Running' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'paused', label: 'Paused' },
  { id: 'idle', label: 'Idle' },
] as const satisfies (StatusNavItem & { id: VirtualObjectStatus })[];

export const VIRTUAL_OBJECT_SORT_FIELDS = [
  { id: 'last_enqueued_at', label: 'Last activity' },
  { id: 'inbox', label: 'Inbox', order: 'DESC' },
] as const satisfies {
  id: VirtualObjectSort['field'];
  label: string;
  order?: VirtualObjectSort['order'];
}[];

const DEFAULT_SORT: VirtualObjectSort = {
  field: 'last_enqueued_at',
  order: 'DESC',
};

function withAllowedOrder(sort: VirtualObjectSort): VirtualObjectSort {
  const item = VIRTUAL_OBJECT_SORT_FIELDS.find(({ id }) => id === sort.field);
  return item && 'order' in item ? { ...sort, order: item.order } : sort;
}

export function toVirtualObjectSort(
  descriptor: SortDescriptor | undefined,
): VirtualObjectSort {
  const field = VIRTUAL_OBJECT_SORT_FIELDS.find(
    ({ id }) => id === descriptor?.column,
  )?.id;
  return descriptor && field
    ? withAllowedOrder({
        field,
        order: descriptor.direction === 'ascending' ? 'ASC' : 'DESC',
      })
    : DEFAULT_SORT;
}

export function readVirtualObjectSort(
  searchParams: URLSearchParams,
): VirtualObjectSort {
  const field = searchParams.get(SORT_FIELD_QUERY_PARAM);
  return withAllowedOrder({
    field:
      VIRTUAL_OBJECT_SORT_FIELDS.find(({ id }) => id === field)?.id ??
      DEFAULT_SORT.field,
    order:
      searchParams.get(SORT_ORDER_QUERY_PARAM) === 'ASC'
        ? 'ASC'
        : DEFAULT_SORT.order,
  });
}

export function withVirtualObjectSort(
  searchParams: URLSearchParams,
  sort: VirtualObjectSort,
) {
  const { field, order } = withAllowedOrder(sort);
  const next = new URLSearchParams(searchParams);
  next.set(SORT_FIELD_QUERY_PARAM, field);
  next.set(SORT_ORDER_QUERY_PARAM, order);
  return next;
}
