import type { components } from '@restate/data-access-admin-api-spec';
import {
  hashKey,
  useQueryClient,
  type InfiniteData,
  type Query,
} from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect } from 'react';

export type InvocationListPage =
  components['schemas']['ListInvocationsV2Response'];
export type InvocationListCursor =
  components['schemas']['InvocationListCursorV2'];
export type InvocationListPages = InfiniteData<
  InvocationListPage | undefined,
  InvocationListCursor | undefined
>;

export function mergeInvocationListPages(
  data: Pick<InvocationListPages, 'pages'>,
): InvocationListPage | undefined {
  const pages = data.pages.filter((page) => page !== undefined);
  const lastPage = pages.at(-1);
  if (!lastPage || pages.length === 1) return lastPage;
  const rowsById = new Map<string, InvocationListPage['rows'][number]>();
  for (const page of pages) {
    for (const row of page.rows) {
      if (!rowsById.has(row.id)) rowsById.set(row.id, row);
    }
  }
  const rows = [...rowsById.values()];
  const statusChangedInvocationIds = [
    ...new Set(pages.flatMap((page) => page.statusChangedInvocationIds ?? [])),
  ];
  return {
    ...lastPage,
    rows,
    limit: rows.length + lastPage.limit - lastPage.rows.length,
    ...(statusChangedInvocationIds.length > 0 && {
      statusChangedInvocationIds,
    }),
  };
}

export function keepFirstPages(query: Query | undefined, count: number) {
  const data = query?.state.data as InfiniteData<unknown> | undefined;
  if (!query || !data || data.pages.length <= count) return;
  const { isInvalidated } = query.state;
  query.setData(
    {
      pages: data.pages.slice(0, count),
      pageParams: data.pageParams.slice(0, count),
    },
    { updatedAt: query.state.dataUpdatedAt, manual: true },
  );
  if (isInvalidated) query.invalidate();
}

export function useFirstPageRefetch<T>(
  queryKey: readonly unknown[],
  refetch: () => Promise<T>,
  pagesOnLeave?: (query: string) => number,
  staleTime = 0,
) {
  const queryClient = useQueryClient();
  const queryKeyHash = hashKey(queryKey);
  useLayoutEffect(() => {
    const query = queryClient.getQueryCache().get(queryKeyHash);
    if (query && !query.isActive() && query.isStaleByTime(staleTime)) {
      keepFirstPages(query, 1);
    }
  }, [queryClient, queryKeyHash, staleTime]);
  useEffect(() => {
    const query = queryClient.getQueryCache().get(queryKeyHash);
    return () => keepFirstPages(query, pagesOnLeave?.(queryKeyHash) ?? 1);
  }, [queryClient, queryKeyHash, pagesOnLeave]);
  return useCallback(() => {
    keepFirstPages(queryClient.getQueryCache().get(queryKeyHash), 1);
    return refetch();
  }, [queryClient, queryKeyHash, refetch]);
}
