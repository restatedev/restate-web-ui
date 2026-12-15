import type { CombinedJournalEntry } from './useProcessedJournal';

export function getRowKeys(rows: CombinedJournalEntry[]) {
  const seen = new Map<string, number>();
  return rows.map(({ invocationId, entry }) => {
    const id =
      entry?.category === 'group' && 'id' in entry ? entry.id : entry?.index;
    const key = `${invocationId}-${entry?.category}-${entry?.type}-${id}`;
    const repeats = seen.get(key) ?? 0;
    seen.set(key, repeats + 1);
    return repeats === 0 ? key : `${key}#${repeats}`;
  });
}

export function getRowGroup(row?: CombinedJournalEntry) {
  if (!row || row.depth !== 0) return;
  const { entry } = row;
  if (
    !entry ||
    entry.category !== 'command' ||
    entry.isPending ||
    entry.isRetrying ||
    entry.error ||
    entry.resultType === 'failure'
  ) {
    return;
  }
  switch (entry.type) {
    case 'GetEagerState':
    case 'GetState':
    case 'SetState':
    case 'ClearState':
    case 'GetEagerStateKeys':
    case 'GetStateKeys':
    case 'ClearAllState':
    case 'Run':
      return entry.type;
  }
}
