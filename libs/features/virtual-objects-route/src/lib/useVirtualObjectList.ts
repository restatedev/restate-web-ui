import { useVersion } from '@restate/data-access-admin-api';
import {
  isVirtualObjectListQuery,
  useCountPastRetentionObjects,
  useListPastRetentionObjects,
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
const NO_PAGES: VirtualObjectRow[][] = [];

function uniqueRows(rows: VirtualObjectRow[]) {
  return Array.from(new Map(rows.map((row) => [row.id, row])).values());
}

function toPages(rows: VirtualObjectRow[]) {
  const numPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  return Array.from({ length: numPages }, (_, index) => ({
    rows: rows.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE),
    limit: PAGE_SIZE,
  }));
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
  const enabled = services.length > 0;
  const population = { services, filters, stateFilters };
  const { data: version } = useVersion();
  const hasVqueues = version?.features?.['vqueues'] !== false;
  const hasPastRetention =
    hasVqueues && (status === undefined || status === 'idle');
  const isPastRetentionFirst = hasPastRetention && sort.order === 'ASC';

  const retained = useListVirtualObjectInstances(
    { ...population, ...(status ? { status } : {}), sort },
    { enabled },
  );
  const isRetainedComplete = retained.isSuccess && !retained.hasNextPage;
  const pastRetention = useListPastRetentionObjects(population, {
    enabled:
      enabled &&
      hasPastRetention &&
      (isPastRetentionFirst || isRetainedComplete),
  });
  const isPastRetentionComplete =
    pastRetention.isError ||
    (pastRetention.isSuccess && !pastRetention.hasNextPage);
  const summary = useSummarizeVirtualObjectInstances(population, { enabled });
  const pastRetentionCount = useCountPastRetentionObjects(population, {
    enabled: enabled && hasVqueues,
  });

  const showsRetained = !isPastRetentionFirst || isPastRetentionComplete;
  const retainedPages = useMemo(
    () =>
      showsRetained
        ? (retained.data?.pages ?? []).map((page) =>
            (page?.rows ?? []).map<VirtualObjectRow>((row) => ({
              ...row,
              id: stateObjectId(row),
              isPastRetention: false,
            })),
          )
        : NO_PAGES,
    [retained.data, showsRetained],
  );
  const showsPastRetention =
    hasPastRetention && (isPastRetentionFirst || isRetainedComplete);
  const pastRetentionPages = useMemo(
    () =>
      showsPastRetention
        ? (pastRetention.data?.pages ?? []).map((page) =>
            (page?.objects ?? []).map<VirtualObjectRow>((object) => ({
              ...object,
              id: stateObjectId(object),
              status: 'idle',
              inbox: 0,
              isPastRetention: true,
            })),
          )
        : NO_PAGES,
    [pastRetention.data, showsPastRetention],
  );
  const { rows, pages } = useMemo(() => {
    const retainedRows = uniqueRows(retainedPages.flat());
    const retainedIds = new Set(retainedRows.map(({ id }) => id));
    const pastRetentionRows = uniqueRows(pastRetentionPages.flat()).filter(
      ({ id }) => !retainedIds.has(id),
    );
    const rows = isPastRetentionFirst
      ? [...pastRetentionRows, ...retainedRows]
      : [...retainedRows, ...pastRetentionRows];
    return { rows, pages: toPages(rows) };
  }, [isPastRetentionFirst, pastRetentionPages, retainedPages]);

  const { states, isFetching: areStatesFetching } = useStatePreviews(
    useMemo(
      () => [...retainedPages, ...pastRetentionPages],
      [pastRetentionPages, retainedPages],
    ),
  );

  const retainedCounts = summary.data?.byStatus;
  const numPastRetention = pastRetentionCount.data?.total ?? 0;
  const counts = useMemo<VirtualObjectCounts | undefined>(() => {
    if (!enabled) {
      return {
        total: 0,
        byStatus: Object.fromEntries(
          VIRTUAL_OBJECT_STATUSES.map((name) => [name, 0]),
        ) as Record<VirtualObjectStatus, number>,
      };
    }
    if (!retainedCounts) return undefined;
    const byStatus = {
      ...retainedCounts,
      idle: retainedCounts.idle + numPastRetention,
    };
    return {
      byStatus,
      total: Object.values(byStatus).reduce((sum, count) => sum + count, 0),
    };
  }, [enabled, numPastRetention, retainedCounts]);
  const isIdlePartial = pastRetentionCount.isError;
  const isPartial = useCallback(
    (name?: VirtualObjectStatus) =>
      isIdlePartial && (name === undefined || name === 'idle'),
    [isIdlePartial],
  );

  const queryClient = useQueryClient();
  const refetch = useCallback(
    () =>
      queryClient.invalidateQueries({ predicate: isVirtualObjectListQuery }),
    [queryClient],
  );
  const next =
    showsPastRetention && pastRetention.hasNextPage
      ? pastRetention
      : showsRetained && retained.hasNextPage
        ? retained
        : undefined;
  const fetchNextPage = next?.fetchNextPage;
  const isNextBusy = next?.isFetching;
  const loadMore = useCallback(() => {
    if (fetchNextPage && !isNextBusy) void fetchNextPage();
  }, [fetchNextPage, isNextBusy]);

  return {
    rows,
    pages,
    states,
    counts,
    isCountsPending: enabled && summary.isPending,
    isIdleCountPending:
      enabled &&
      (summary.isPending || (hasVqueues && pastRetentionCount.isPending)),
    isPartial,
    isPending:
      enabled &&
      rows.length === 0 &&
      ((showsRetained && retained.isPending) ||
        (showsPastRetention && pastRetention.isPending)),
    isFetching:
      retained.isFetching ||
      pastRetention.isFetching ||
      summary.isFetching ||
      pastRetentionCount.isFetching ||
      areStatesFetching,
    error: retained.data ? null : retained.error,
    countsError: summary.error,
    pastRetentionError: showsPastRetention ? pastRetention.error : null,
    dataUpdatedAt: Math.max(
      retained.dataUpdatedAt,
      pastRetention.dataUpdatedAt,
    ),
    hasNextPage: next !== undefined,
    isLoadingMore: Boolean(next?.isFetchingNextPage),
    loadMoreError: next?.isFetchNextPageError ? next.error : null,
    loadMore,
    refetch,
  };
}
