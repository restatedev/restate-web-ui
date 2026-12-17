import { useVersion } from '@restate/data-access-admin-api';
import {
  isServiceStateQuery,
  isVirtualObjectListQuery,
  useListVirtualObjectInstances,
} from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import {
  stateObjectId,
  useStatePreviews,
} from '@restate/features-state-object-route';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type {
  VirtualObjectSort,
  VirtualObjectStatus,
} from './virtual-objects.search';
import type { toVirtualObjectFilters } from './virtual-objects.filters';

type VirtualObjectInstance = components['schemas']['VirtualObjectInstance'];
type ListPage = components['schemas']['ListVirtualObjectInstancesResponse'];

export interface VirtualObjectRow extends Omit<
  VirtualObjectInstance,
  'status'
> {
  id: string;
  status?: VirtualObjectStatus;
}

const PAGE_SIZE = 250;

// An instance can move to another page between two requests. It stays where it
// came first.
function toPages(
  pages: (ListPage | undefined)[],
  tracksStatus: boolean,
): { rows: VirtualObjectRow[]; limit: number }[] {
  const ids = new Set<string>();
  return pages.map((page) => ({
    rows: (page?.rows ?? []).flatMap(({ status, ...row }) => {
      const id = stateObjectId(row);
      if (ids.has(id)) return [];
      ids.add(id);
      return [{ ...row, id, ...(tracksStatus ? { status } : {}) }];
    }),
    limit: PAGE_SIZE,
  }));
}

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
    () => toPages(list.data?.pages ?? [], tracksStatus),
    [list.data, tracksStatus],
  );
  const rows = useMemo(() => pages.flatMap((page) => page.rows), [pages]);
  const { states, isFetching: areStatesFetching } = useStatePreviews(
    useMemo(() => pages.map((page) => page.rows), [pages]),
  );

  const queryClient = useQueryClient();
  const refetch = useCallback(
    () =>
      queryClient.invalidateQueries({
        predicate: (query) =>
          isVirtualObjectListQuery(query) || isServiceStateQuery(query),
      }),
    [queryClient],
  );
  const { fetchNextPage, isFetching } = list;
  const loadMore = useCallback(() => {
    if (!isFetching) void fetchNextPage();
  }, [fetchNextPage, isFetching]);

  return {
    rows,
    pages,
    states,
    isPending: enabled && list.isPending,
    isFetching: isFetching || areStatesFetching,
    isIncomplete: list.data?.pages.some((page) => page?.isIncomplete) ?? false,
    error: list.data ? null : list.error,
    dataUpdatedAt: list.dataUpdatedAt,
    hasNextPage: list.hasNextPage,
    isLoadingMore: list.isFetchingNextPage,
    loadMoreError: list.isFetchNextPageError ? list.error : null,
    loadMore,
    refetch,
  };
}
