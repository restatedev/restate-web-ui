import { isServiceStateQuery } from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import { isBatchBannerRow, useBatchTable } from '@restate/ui-table';
import { replaceEqualDeep, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { type StatePreviewResult, useStatePreviews } from './useStatePreviews';

type BatchTableOptions = Parameters<typeof useBatchTable>[0];

export type ObjectTableRow = components['schemas']['VirtualObjectIdentity'] & {
  id: string;
};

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

type RowWithState<Row> = Row & { state?: StatePreviewResult };

function useRowsWithState<Row extends ObjectTableRow>(
  pages: ObjectTablePage<Row>[],
  states: Map<string, StatePreviewResult>,
) {
  const lastRowsRef = useRef(new Map<string, RowWithState<Row>>());
  const result = useMemo(
    () =>
      pages.map((page) => ({
        ...page,
        rows: page.rows.map((row): RowWithState<Row> => {
          const lastRow = lastRowsRef.current.get(row.id);
          const state = states.get(row.id);
          return replaceEqualDeep(lastRow, {
            ...row,
            state:
              state?.status === 'loading' ? (lastRow?.state ?? state) : state,
          });
        }),
      })),
    [pages, states],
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
  const {
    states,
    isFetching: areStatesFetching,
    refetch: refetchStates,
  } = useStatePreviews(useMemo(() => pages.map((page) => page.rows), [pages]));
  const pagesWithState = useRowsWithState(pages, states);
  const table = useBatchTable({ ...list, pages: pagesWithState });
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
    refetchStates();
    void queryClient.invalidateQueries({
      predicate: (query) => isServiceStateQuery(query),
    });
    await refetchList();
  }, [isPaged, queryClient, refetchList, refetchStates]);

  const listError = list.isFetchNextPageError ? null : list.error;
  const isFetching =
    (list.isFetching && !list.isFetchingNextPage) || areStatesFetching;
  const hasData = list.data !== undefined;
  return {
    ...table,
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
