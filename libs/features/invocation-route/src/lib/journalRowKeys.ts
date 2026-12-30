import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import type { CombinedJournalEntry } from './useProcessedJournal';

function getEntryId(entry?: JournalEntryV2) {
  if (entry?.category === 'group' || entry?.category === 'notification') {
    if ('signalName' in entry) return entry.signalName;
    if ('id' in entry) return entry.id ?? entry.index;
  }
  return entry?.index;
}

export function getRowKeys(
  rows: CombinedJournalEntry[],
  shownRows: CombinedJournalEntry[],
) {
  const seen = new Map<string, number>();
  const keys = new Map<CombinedJournalEntry, string>();
  const arrivedFirst = new Set([
    ...rows.filter(({ entry }) => !entry?.isPending),
    ...rows,
    ...shownRows,
  ]);
  for (const row of arrivedFirst) {
    const { invocationId, entry } = row;
    const key = `${invocationId}-${entry?.category}-${entry?.type}-${getEntryId(entry)}`;
    const repeats = seen.get(key) ?? 0;
    seen.set(key, repeats + 1);
    keys.set(row, `${key}#${repeats}`);
  }
  return shownRows.map((row) => keys.get(row));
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
