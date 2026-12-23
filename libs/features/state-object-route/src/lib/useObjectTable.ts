import {
  isServiceStateQuery,
  reloadFailedServiceLists,
} from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import { isBatchBannerRow, useBatchTable } from '@restate/ui-table';
import { replaceEqualDeep, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';

type BatchTableOptions = Parameters<typeof useBatchTable>[0];

type VirtualObjectIdentity = components['schemas']['VirtualObjectIdentity'];

export type ObjectTableRow = VirtualObjectIdentity & {
  id: string;
};

export function stateObjectId({ service, key, scope }: VirtualObjectIdentity) {
  return JSON.stringify([service, key, scope]);
}

export interface ObjectTablePage<Row extends ObjectTableRow> {
  rows: Row[];
  limit: number;
  fetchedAt?: number;
}

export interface ObjectTableList extends Pick<
  BatchTableOptions,
  | 'queryKey'
  | 'hasNextPage'
  | 'isFetching'
  | 'isFetchingNextPage'
  | 'isFetchNextPageError'
  | 'error'
  | 'fetchNextPage'
> {
  data: unknown;
  dataUpdatedAt: number;
  isPending: boolean;
  refetch: () => Promise<unknown>;
}

function useStableRows<Row extends ObjectTableRow>(
  pages: ObjectTablePage<Row>[],
) {
  const lastRowsRef = useRef(new Map<string, Row>());
  const result = useMemo(
    () =>
      pages.map((page) => ({
        ...page,
        rows: page.rows.map((row) =>
          replaceEqualDeep(lastRowsRef.current.get(row.id), row),
        ),
      })),
    [pages],
  );
  useEffect(() => {
    lastRowsRef.current = new Map(
      result.flatMap(({ rows }) => rows.map((row) => [row.id, row])),
    );
  }, [result]);
  return result;
}

export function useObjectTable<Row extends ObjectTableRow>(
  list: ObjectTableList,
  pages: ObjectTablePage<Row>[],
) {
  const table = useBatchTable({ ...list, pages: useStableRows(pages) });
  const { tableItems } = table;
  const rows = useMemo(
    () => tableItems.flatMap((item) => (isBatchBannerRow(item) ? [] : [item])),
    [tableItems],
  );
  const bannerIds = useMemo(
    () => tableItems.filter(isBatchBannerRow).map(({ id }) => id),
    [tableItems],
  );

  const queryClient = useQueryClient();
  const { refetch: refetchList } = list;
  const isPaged = pages.length > 1;
  const refetch = useCallback(async () => {
    if (isPaged) window.scrollTo({ top: 0, behavior: 'instant' });
    void queryClient.invalidateQueries({
      predicate: (query) => isServiceStateQuery(query),
    });
    void reloadFailedServiceLists(queryClient);
    await refetchList();
  }, [isPaged, queryClient, refetchList]);

  const listError = list.isFetchNextPageError ? null : list.error;
  const isFetching = list.isFetching && !list.isFetchingNextPage;
  const hasData = list.data !== undefined;
  return {
    ...table,
    queryKey: list.queryKey,
    rows,
    bannerIds,
    isPending: list.isPending,
    isFetching,
    dataUpdatedAt: list.dataUpdatedAt,
    error: hasData ? null : listError,
    refresh: {
      data: list.data,
      dataUpdatedAt: list.dataUpdatedAt,
      error: hasData ? listError : null,
      isFetching,
      refetch,
    },
    refetch,
  };
}
