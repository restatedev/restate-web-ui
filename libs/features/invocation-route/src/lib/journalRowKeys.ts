import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import type { CombinedJournalEntry } from './useProcessedJournal';

function getEntryId(entry?: JournalEntryV2, journalSize?: number) {
  if (entry?.category === 'group' || entry?.category === 'notification') {
    if ('signalName' in entry && entry.isPending) {
      return `${journalSize}-${entry.signalName}`;
    }
    if ('id' in entry) return entry.id ?? entry.index;
  }
  return entry?.index;
}

export function getRowKeys(
  rows: CombinedJournalEntry[],
  invocations?: Record<string, { journal_size?: number } | undefined>,
) {
  const seen = new Map<string, number>();
  return rows.map(({ invocationId, entry }) => {
    const id = getEntryId(entry, invocations?.[invocationId]?.journal_size);
    const key = `${invocationId}-${entry?.category}-${entry?.type}-${id}`;
    const repeats = seen.get(key) ?? 0;
    seen.set(key, repeats + 1);
    return `${key}#${repeats}`;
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
