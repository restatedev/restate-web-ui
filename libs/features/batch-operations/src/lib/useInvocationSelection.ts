import { useIsMutating, type Mutation } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

function isBatchInvocationMutation(mutation: Mutation) {
  const path = mutation.meta?.['path'];
  return typeof path === 'string' && path.startsWith('/query/invocations/');
}

function clearSelection(ids: Set<string>) {
  return ids.size || 'anchorKey' in ids ? new Set<string>() : ids;
}

function selectExistingRows(
  selectedIds: Set<string>,
  rowIndex: ReadonlyMap<string, number>,
) {
  const isRangeSelection = 'anchorKey' in selectedIds;
  const isMissing = (key: unknown) =>
    typeof key === 'string' && !rowIndex.has(key);
  let rebuild =
    (isRangeSelection && isMissing(selectedIds.anchorKey)) ||
    ('currentKey' in selectedIds && isMissing(selectedIds.currentKey));
  let previous = -1;
  for (const id of selectedIds) {
    const index = rowIndex.get(id);
    if (index === undefined || (!isRangeSelection && index < previous)) {
      rebuild = true;
      break;
    }
    previous = index;
  }
  if (!rebuild) return selectedIds;
  const kept = [...selectedIds].filter((key) => rowIndex.has(key));
  kept.sort((a, b) => rowIndex.get(a)! - rowIndex.get(b)!);
  return new Set(kept);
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
    setSelectedIds(clearSelection);
  }, [resetKey]);

  useEffect(() => {
    if (runningBatches === 0) {
      setSelectedIds(clearSelection);
    }
  }, [runningBatches]);

  const rowIndex = useMemo(() => {
    const index = new Map<string, number>();
    rows?.forEach(({ id }, position) => index.set(id, position));
    return index;
  }, [rows]);

  const selectedRowIds = useMemo(
    () => selectExistingRows(selectedIds, rowIndex),
    [selectedIds, rowIndex],
  );

  if (rows && selectedRowIds !== selectedIds) {
    setSelectedIds(selectedRowIds);
  }

  return { selectedIds: selectedRowIds, setSelectedIds };
}
