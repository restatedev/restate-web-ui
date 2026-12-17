import { useRowSelection } from '@restate/ui-table';
import { useIsMutating, type Mutation } from '@tanstack/react-query';
import { useEffect } from 'react';

function isBatchInvocationMutation(mutation: Mutation) {
  const path = mutation.meta?.['path'];
  return typeof path === 'string' && path.startsWith('/query/invocations/');
}

function clearSelection(ids: Set<string>) {
  return ids.size || 'anchorKey' in ids ? new Set<string>() : ids;
}

export function useInvocationSelection(
  rows: readonly { id: string }[] | undefined,
  resetKey: string,
) {
  const { selectedIds, setSelectedIds } = useRowSelection(rows);
  const runningBatches = useIsMutating({
    predicate: isBatchInvocationMutation,
  });

  useEffect(() => {
    setSelectedIds(clearSelection);
  }, [resetKey, setSelectedIds]);

  useEffect(() => {
    if (runningBatches === 0) {
      setSelectedIds(clearSelection);
    }
  }, [runningBatches, setSelectedIds]);

  return { selectedIds, setSelectedIds };
}
