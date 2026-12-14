import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { describe, expect, it } from 'vitest';
import { getRowGroup, getRowKeys } from './journalRowKeys';
import type { CombinedJournalEntry } from './useProcessedJournal';

function row(
  invocationId: string,
  entry: Partial<JournalEntryV2>,
  depth = 0,
): CombinedJournalEntry {
  return { invocationId, entry: entry as JournalEntryV2, depth };
}

describe('getRowKeys', () => {
  const call = row('inv_parent', {
    category: 'command',
    type: 'Call',
    index: 1,
  });
  const sleep = row('inv_parent', {
    category: 'command',
    type: 'Sleep',
    index: 2,
  });
  const childRun = row(
    'inv_child',
    { category: 'command', type: 'Run', index: 1 },
    1,
  );

  it('keeps the keys of the rows around an expanded invocation', () => {
    const [callKey, sleepKey] = getRowKeys([call, sleep]);
    const expanded = getRowKeys([call, childRun, sleep]);

    expect(expanded[0]).toBe(callKey);
    expect(expanded[2]).toBe(sleepKey);
    expect(new Set(expanded).size).toBe(3);
  });

  it('gives rows that share an entry index their own keys', () => {
    const retry = row('inv_parent', {
      category: 'event',
      type: 'Event: TransientError',
    });
    const keys = getRowKeys([call, retry, retry, sleep, retry]);

    expect(new Set(keys).size).toBe(5);
    expect(getRowKeys([call, retry, retry])).toEqual(keys.slice(0, 3));
  });
});

describe('getRowGroup', () => {
  it('only pools compatible completed root commands', () => {
    const run = { category: 'command', type: 'Run', index: 5 } as const;
    expect(getRowGroup(row('root', run))).toBe('Run');
    expect(getRowGroup(row('root', { ...run, type: 'SetState' }))).toBe(
      'SetState',
    );
    expect(getRowGroup(row('child', run, 1))).toBeUndefined();
    expect(
      getRowGroup(row('root', { ...run, category: 'notification' })),
    ).toBeUndefined();
    expect(getRowGroup(row('root', { ...run, type: 'Call' }))).toBeUndefined();
    expect(
      getRowGroup(row('root', { ...run, isPending: true })),
    ).toBeUndefined();
    expect(
      getRowGroup(row('root', { ...run, isRetrying: true })),
    ).toBeUndefined();
    expect(
      getRowGroup(row('root', { ...run, resultType: 'failure' })),
    ).toBeUndefined();
  });
});
