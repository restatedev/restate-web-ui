import { useVersion } from '@restate/data-access-admin-api';
import { useListVirtualObjectInstances } from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import {
  stateObjectId,
  useObjectTable,
} from '@restate/features-state-object-route';
import { useMemo } from 'react';
import type {
  VirtualObjectSort,
  VirtualObjectStatus,
} from './virtual-objects.search';
import type { toVirtualObjectFilters } from './virtual-objects.filters';

type VirtualObjectInstance = components['schemas']['VirtualObjectInstance'];

export interface VirtualObjectRow extends Omit<
  VirtualObjectInstance,
  'status'
> {
  id: string;
  status?: VirtualObjectStatus;
}

const PAGE_SIZE = 250;

export function useTracksObjectStatus() {
  const { data: version } = useVersion();
  return version?.features?.['vqueues'] !== false;
}

export function useVirtualObjectList({
  services,
  filters,
  stateFilters,
  status,
  sort,
  tracksStatus = true,
}: ReturnType<typeof toVirtualObjectFilters> & {
  services: string[];
  status?: VirtualObjectStatus;
  sort: VirtualObjectSort;
  tracksStatus?: boolean;
}) {
  const enabled = services.length > 0;
  const list = useListVirtualObjectInstances(
    {
      services,
      filters,
      stateFilters,
      ...(status ? { status } : {}),
      sort,
    },
    { enabled },
  );
  const pages = useMemo(
    () =>
      (list.data?.pages ?? []).map((page) => {
        const rows = (page?.rows ?? []).map(
          ({ status, ...row }): VirtualObjectRow => ({
            ...row,
            id: stateObjectId(row),
            ...(tracksStatus ? { status } : {}),
          }),
        );
        return {
          rows,
          limit: rows.length || PAGE_SIZE,
          fetchedAt: page?.fetchedAt,
        };
      }),
    [list.data, tracksStatus],
  );
  const table = useObjectTable(
    { ...list, isPending: enabled && list.isPending },
    pages,
  );

  return {
    ...table,
    isIncomplete: list.data?.pages.some((page) => page?.isIncomplete) ?? false,
  };
}
