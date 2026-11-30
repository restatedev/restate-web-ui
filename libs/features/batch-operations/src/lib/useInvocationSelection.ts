import { useIsMutating, type Mutation } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

function isBatchInvocationMutation(mutation: Mutation) {
  const path = mutation.meta?.['path'];
  return typeof path === 'string' && path.startsWith('/query/invocations/');
}

export function useInvocationSelection(
  rows: readonly { id: string }[] | undefined,
  resetKey: string,
) {
  const [selectedIds, setSelectedIds] = useState(() => new Set<string>());
  const runningBatches = useIsMutating({
    predicate: isBatchInvocationMutation,
  });

  useEffect(() => {
    setSelectedIds(new Set());
  }, [resetKey]);

  useEffect(() => {
    if (runningBatches === 0) {
      setSelectedIds(new Set());
    }
  }, [runningBatches]);

  useEffect(() => {
    if (!rows) {
      return;
    }
    const rowIds = new Set(rows.map(({ id }) => id));
    setSelectedIds((selected) => {
      const kept = new Set([...selected].filter((id) => rowIds.has(id)));
      return kept.size === selected.size ? selected : kept;
    });
  }, [rows]);

  const selectedRowIds = useMemo(
    () =>
      new Set(
        (rows ?? [])
          .filter(({ id }) => selectedIds.has(id))
          .map(({ id }) => id),
      ),
    [rows, selectedIds],
  );

  return { selectedIds: selectedRowIds, setSelectedIds };
}
