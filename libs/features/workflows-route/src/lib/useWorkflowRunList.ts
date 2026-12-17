import {
  isObjectListQuery,
  isServiceStateQuery,
  useListWorkflowRuns,
} from '@restate/data-access-admin-api-hooks';
import type {
  components,
  InvocationStatus,
} from '@restate/data-access-admin-api-spec';
import {
  stateObjectId,
  useStatePreviews,
} from '@restate/features-state-object-route';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { toWorkflowFilters } from './workflows.filters';

type VirtualObjectIdentity = components['schemas']['VirtualObjectIdentity'];
type ListPage = components['schemas']['ListWorkflowRunsResponse'];

export interface WorkflowRunRow extends VirtualObjectIdentity {
  id: string;
  invocation: components['schemas']['InvocationV2'];
}

function toPages(pages: (ListPage | undefined)[]) {
  const ids = new Set<string>();
  return pages.map((page) => ({
    rows: (page?.rows ?? []).flatMap((invocation): WorkflowRunRow[] => {
      const identity = {
        service: invocation.target_service_name,
        key: invocation.target_service_key ?? '',
        ...(typeof invocation.scope === 'string'
          ? { scope: invocation.scope }
          : {}),
      };
      const id = stateObjectId(identity);
      if (ids.has(id)) return [];
      ids.add(id);
      return [{ ...identity, id, invocation }];
    }),
    limit: page?.limit ?? 0,
  }));
}

export function useWorkflowRunList({
  services,
  filters,
  stateFilters,
  statuses,
}: ReturnType<typeof toWorkflowFilters> & {
  services: string[];
  statuses?: InvocationStatus[];
}) {
  const enabled = services.length > 0;
  const list = useListWorkflowRuns(
    {
      services,
      filters,
      stateFilters,
      ...(statuses ? { statuses } : {}),
    },
    { enabled },
  );
  const pages = useMemo(() => toPages(list.data?.pages ?? []), [list.data]);
  const rows = useMemo(() => pages.flatMap((page) => page.rows), [pages]);
  const { states, isFetching: areStatesFetching } = useStatePreviews(
    useMemo(() => pages.map((page) => page.rows), [pages]),
  );

  const queryClient = useQueryClient();
  const refetch = useCallback(
    () =>
      queryClient.invalidateQueries({
        predicate: (query) =>
          isObjectListQuery(query) || isServiceStateQuery(query),
      }),
    [queryClient],
  );
  const lastPage = list.data?.pages.at(-1);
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
    error: list.data ? null : list.error,
    dataUpdatedAt: list.dataUpdatedAt,
    hasNextPage: list.hasNextPage,
    isLastPageShort:
      lastPage !== undefined && lastPage.rows.length < lastPage.limit,
    isLoadingMore: list.isFetchingNextPage,
    loadMoreError: list.isFetchNextPageError ? list.error : null,
    loadMore,
    refetch,
  };
}
