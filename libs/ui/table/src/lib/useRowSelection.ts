import { useMemo, useState } from 'react';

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

export function useRowSelection(rows: readonly { id: string }[] | undefined) {
  const [selectedIds, setSelectedIds] = useState(() => new Set<string>());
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
