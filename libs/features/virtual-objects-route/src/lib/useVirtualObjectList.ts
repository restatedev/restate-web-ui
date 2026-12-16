import {
  isVirtualObjectListQuery,
  useListObjectsWithState,
  useListVirtualObjectInstances,
  useSummarizeVirtualObjectInstances,
} from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import {
  stateObjectId,
  useStatePreviews,
} from '@restate/features-state-object-route';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import {
  VIRTUAL_OBJECT_STATUSES,
  type VirtualObjectSort,
  type VirtualObjectStatus,
} from './virtual-objects.search';
import type { toVirtualObjectFilters } from './virtual-objects.filters';

type VirtualObjectIdentity = components['schemas']['VirtualObjectIdentity'];
type VirtualObjectInstance = components['schemas']['VirtualObjectInstance'];

export interface VirtualObjectRow extends VirtualObjectInstance {
  id: string;
  isPastRetention: boolean;
}

export interface VirtualObjectCounts {
  total: number;
  byStatus: Record<VirtualObjectStatus, number>;
}

const PAGE_SIZE = 250;

function toIdentity({
  service,
  key,
  scope,
}: VirtualObjectIdentity): VirtualObjectIdentity {
  return { service, key, ...(scope !== undefined ? { scope } : {}) };
}

function chunk<T>(items: T[], size: number) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

export function useVirtualObjectList({
  services,
  filters,
  stateFilters,
  status,
  sort,
}: ReturnType<typeof toVirtualObjectFilters> & {
  services: string[];
  status?: VirtualObjectStatus;
  sort: VirtualObjectSort;
}) {
  const hasServices = services.length > 0;
  const hasStateFilters = stateFilters.length > 0;
  const withState = useListObjectsWithState(
    { services, filters, stateFilters },
    { enabled: hasServices },
  );
  const matchingObjects = useMemo(
    () =>
      hasStateFilters
        ? withState.data?.objects
            .filter(({ hasVqueue }) => hasVqueue)
            .map(toIdentity)
        : undefined,
    [hasStateFilters, withState.data],
  );
  const population = {
    services,
    filters,
    ...(matchingObjects ? { objects: matchingObjects } : {}),
  };
  const isListed =
    hasServices && (!hasStateFilters || Boolean(matchingObjects?.length));
  const list = useListVirtualObjectInstances(
    { ...population, ...(status ? { status } : {}), sort },
    { enabled: isListed },
  );
  const summary = useSummarizeVirtualObjectInstances(population, {
    enabled: isListed,
  });

  const listData = isListed ? list.data : undefined;
  const listedPages = useMemo(
    () =>
      (listData?.pages ?? []).map((page) =>
        (page?.rows ?? []).map<VirtualObjectRow>((row) => ({
          ...row,
          id: stateObjectId(row),
          isPastRetention: false,
        })),
      ),
    [listData],
  );
  const pastRetentionRows = useMemo(
    () =>
      (withState.data?.objects ?? [])
        .filter(({ hasVqueue }) => !hasVqueue)
        .map<VirtualObjectRow>((object) => ({
          ...toIdentity(object),
          id: stateObjectId(object),
          status: 'idle',
          inbox: 0,
          isPastRetention: true,
        }))
        .sort(
          (a, b) =>
            a.service.localeCompare(b.service) ||
            a.key.localeCompare(b.key, undefined, { numeric: true }),
        ),
    [withState.data],
  );
  const isOldestFirst = sort.order === 'ASC';
  const hasNextPage = isListed && list.hasNextPage;
  const showsPastRetentionRows =
    (status === undefined || status === 'idle') &&
    (isOldestFirst || !hasNextPage);
  const extraRows = useMemo(() => {
    if (!showsPastRetentionRows) return [];
    const listedIds = new Set(listedPages.flat().map(({ id }) => id));
    return pastRetentionRows.filter(({ id }) => !listedIds.has(id));
  }, [listedPages, pastRetentionRows, showsPastRetentionRows]);
  const pages = useMemo(() => {
    const rowsOfPages = listedPages.length > 0 ? listedPages.slice() : [[]];
    const index = isOldestFirst ? 0 : rowsOfPages.length - 1;
    const page = rowsOfPages[index] ?? [];
    rowsOfPages[index] = isOldestFirst
      ? [...extraRows, ...page]
      : [...page, ...extraRows];
    return rowsOfPages.map((rows) => ({ rows, limit: PAGE_SIZE }));
  }, [extraRows, isOldestFirst, listedPages]);
  const rows = useMemo(
    () =>
      Array.from(
        new Map(
          pages.flatMap((page) => page.rows.map((row) => [row.id, row])),
        ).values(),
      ),
    [pages],
  );

  const { states, isFetching: areStatesFetching } = useStatePreviews(
    useMemo(
      () => [...listedPages, ...chunk(extraRows, PAGE_SIZE)],
      [extraRows, listedPages],
    ),
  );

  const isWithStatePending = hasServices && withState.isPending;
  const isCountsPending =
    (hasStateFilters && isWithStatePending) || (isListed && summary.isPending);
  const summaryData = isListed ? summary.data?.byStatus : undefined;
  const counts = useMemo<VirtualObjectCounts | undefined>(() => {
    if (isCountsPending || (isListed && !summaryData)) return undefined;
    const byStatus = Object.fromEntries(
      VIRTUAL_OBJECT_STATUSES.map((name) => [
        name,
        (summaryData?.[name] ?? 0) +
          (name === 'idle' ? pastRetentionRows.length : 0),
      ]),
    ) as Record<VirtualObjectStatus, number>;
    return {
      byStatus,
      total: Object.values(byStatus).reduce((sum, count) => sum + count, 0),
    };
  }, [isCountsPending, isListed, pastRetentionRows.length, summaryData]);

  const queryClient = useQueryClient();
  const refetch = useCallback(
    () =>
      queryClient.invalidateQueries({ predicate: isVirtualObjectListQuery }),
    [queryClient],
  );
  const { fetchNextPage, isFetching: isListFetching } = list;
  const loadMore = useCallback(() => {
    if (hasNextPage && !isListFetching) void fetchNextPage();
  }, [fetchNextPage, hasNextPage, isListFetching]);
  const isIdlePartial =
    Boolean(withState.error) || Boolean(withState.data?.truncated);
  const isPartial = useCallback(
    (name?: VirtualObjectStatus) =>
      isIdlePartial &&
      (hasStateFilters || name === undefined || name === 'idle'),
    [hasStateFilters, isIdlePartial],
  );

  return {
    rows,
    pages,
    states,
    counts,
    isCountsPending,
    isIdleCountPending: isCountsPending || isWithStatePending,
    isPartial,
    isPending:
      (hasStateFilters || isOldestFirst ? isWithStatePending : false) ||
      (isListed && list.isPending),
    isFetching:
      withState.isFetching ||
      isListFetching ||
      summary.isFetching ||
      areStatesFetching,
    error:
      (hasStateFilters ? withState.error : null) ??
      (isListed ? list.error : null),
    idleError: hasStateFilters ? null : withState.error,
    dataUpdatedAt: Math.max(list.dataUpdatedAt, withState.dataUpdatedAt),
    hasNextPage,
    isLoadingMore: list.isFetchingNextPage,
    loadMoreError: list.isFetchNextPageError ? list.error : null,
    loadMore,
    refetch,
  };
}
