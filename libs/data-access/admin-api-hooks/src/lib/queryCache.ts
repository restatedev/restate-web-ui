import type { components } from '@restate/data-access-admin-api-spec';
import { Query, QueryClient } from '@tanstack/react-query';
import { retryQueryHandlersOnFeatureChange } from '@restate/data-access-admin-api';
import {
  isGetInvocationJournalWithInvocationV2,
  isGetVqueue,
  isListInvocationsV2,
} from './hooks';
import type { InvocationListPages } from './invocationListPages';

type InvocationV2 = components['schemas']['InvocationV2'];

export function queryCacheOnSuccess<TError>(
  queryClient: QueryClient,
  data: unknown,
  query: Query<unknown, TError, unknown, readonly unknown[]>,
) {
  retryQueryHandlersOnFeatureChange(queryClient, data, query);
  let newInvocation: InvocationV2 | undefined;
  if (isGetInvocationJournalWithInvocationV2(data, query)) {
    const { journal: _journal, ...invocation } = data;
    newInvocation = invocation;
  } else if (isGetVqueue(data, query)) {
    newInvocation = data.focusedInvocation;
  }
  if (!newInvocation) return;
  const focusedInvocation = newInvocation;

  for (const listQuery of queryClient.getQueryCache().findAll({
    predicate: (query) => isListInvocationsV2({}, query),
  })) {
    const { status, isInvalidated, dataUpdatedAt } = listQuery.state;
    if (status !== 'success' || isInvalidated) continue;
    queryClient.setQueryData(
      listQuery.queryKey,
      (oldData: InvocationListPages | undefined) => {
        if (
          !oldData?.pages.some((page) =>
            page?.rows.some(({ id }) => id === focusedInvocation.id),
          )
        ) {
          return undefined;
        }
        return {
          ...oldData,
          pages: oldData.pages.map(
            (page) =>
              page && {
                ...page,
                rows: page.rows.map((oldInvocation) =>
                  oldInvocation.id === focusedInvocation.id
                    ? focusedInvocation
                    : oldInvocation,
                ),
              },
          ),
        };
      },
      { updatedAt: dataUpdatedAt },
    );
  }
}
