import type {
  components,
  operations,
} from '@restate/data-access-admin-api-spec';
import { Query, QueryClient } from '@tanstack/react-query';
import { retryQueryHandlersOnFeatureChange } from '@restate/data-access-admin-api';
import {
  isGetInvocationJournalWithInvocationV2,
  isGetVqueue,
  isListInvocationsV2,
} from './hooks';
import { useListInvocationsV2 } from './invocationV2Hooks';

type InvocationDetail =
  operations['get_invocation_journal_v2']['responses']['200']['content']['application/json'];
type InvocationV2 = components['schemas']['InvocationV2'];

function toListInvocation(detail: InvocationDetail): InvocationV2 {
  const invocation = { ...detail };
  delete invocation.journal;
  return invocation;
}

export function queryCacheOnSuccess<TError>(
  queryClient: QueryClient,
  data: unknown,
  query: Query<unknown, TError, unknown, readonly unknown[]>,
) {
  retryQueryHandlersOnFeatureChange(queryClient, data, query);
  let newInvocation: InvocationV2 | undefined;
  if (isGetInvocationJournalWithInvocationV2(data, query)) {
    newInvocation = toListInvocation(data);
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
      (oldData: ReturnType<typeof useListInvocationsV2>['data']) => {
        if (!oldData?.rows.some(({ id }) => id === focusedInvocation.id)) {
          return undefined;
        }
        return {
          ...oldData,
          rows: oldData.rows.map((oldInvocation) =>
            oldInvocation.id === focusedInvocation.id
              ? focusedInvocation
              : oldInvocation,
          ),
        };
      },
      { updatedAt: dataUpdatedAt },
    );
  }
}
