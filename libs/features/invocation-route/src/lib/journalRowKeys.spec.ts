import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { describe, expect, it } from 'vitest';
import { getRowGroup, getRowKeys as getShownRowKeys } from './journalRowKeys';
import type { CombinedJournalEntry } from './useProcessedJournal';

function row(
  invocationId: string,
  entry: Partial<JournalEntryV2>,
  depth = 0,
): CombinedJournalEntry {
  return { invocationId, entry: entry as JournalEntryV2, depth };
}

const getRowKeys = (rows: CombinedJournalEntry[]) =>
  getShownRowKeys(rows, rows);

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
    const retry = () =>
      row('inv_parent', {
        category: 'event',
        type: 'Event: TransientError',
      });
    const keys = getRowKeys([call, retry(), retry(), sleep, retry()]);

    expect(new Set(keys).size).toBe(5);
    expect(getRowKeys([call, retry(), retry()])).toEqual(keys.slice(0, 3));
  });

  it('keeps the keys of expanded retry rows when a row is added above them', () => {
    const retry = (index: number) =>
      row('inv_parent', {
        category: 'event',
        type: 'Event: TransientError',
        index,
      });
    const keys = getShownRowKeys([call], [call, retry(1), retry(2)]);

    expect(new Set(keys).size).toBe(3);
    expect(
      getShownRowKeys([call, childRun], [call, childRun, retry(1), retry(2)]),
    ).toEqual([keys[0], expect.any(String), keys[1], keys[2]]);
  });
});

describe('getRowKeys of awaited awakeables and signals', () => {
  const awakeable = (index: number, id: string, isPending = true) =>
    row('inv_parent', {
      category: 'notification',
      type: 'CompleteAwakeable',
      index,
      id,
      isPending,
    });
  const signal = (index: number, signalName: string, isPending = true) =>
    row('inv_parent', {
      category: 'notification',
      type: 'Signal',
      index,
      signalName,
      isPending,
    });

  it('keeps the key of each awakeable when one completes', () => {
    const [first, second, third] = getRowKeys([
      awakeable(5, 'awakeable_17'),
      awakeable(6, 'awakeable_18'),
      awakeable(7, 'awakeable_19'),
    ]);

    expect(
      getRowKeys([
        awakeable(5, 'awakeable_18', false),
        awakeable(6, 'awakeable_17'),
        awakeable(7, 'awakeable_19'),
      ]),
    ).toEqual([second, first, third]);
  });

  it('keeps the key of each awakeable when the rest change places', () => {
    const [first, second, third] = getRowKeys([
      awakeable(5, 'awakeable_17'),
      awakeable(6, 'awakeable_18'),
      awakeable(7, 'awakeable_19'),
    ]);

    expect(
      getRowKeys([
        awakeable(5, 'awakeable_17', false),
        awakeable(6, 'awakeable_19'),
        awakeable(7, 'awakeable_18'),
      ]),
    ).toEqual([first, third, second]);
  });

  it('keeps signals with the same name apart when another signal arrives', () => {
    const [first, second] = getRowKeys([
      signal(5, 'approve'),
      signal(6, 'approve'),
      signal(7, 'cancel'),
    ]);

    const arrived = getRowKeys([
      signal(5, 'cancel', false),
      signal(6, 'approve'),
      signal(7, 'approve'),
    ]);

    expect(first).not.toBe(second);
    expect(arrived.slice(1)).toEqual([first, second]);
  });

  it('keeps the key of each signal when one of the same name arrives', () => {
    const waiting = getRowKeys([
      signal(5, 'approve'),
      signal(6, 'approve'),
      signal(7, 'approve'),
    ]);

    expect(new Set(waiting).size).toBe(3);
    expect(
      getRowKeys([
        signal(5, 'approve', false),
        signal(6, 'approve'),
        signal(7, 'approve'),
      ]),
    ).toEqual(waiting);
  });

  it('keeps a signal name that looks like a repeated one apart', () => {
    const keys = getRowKeys([
      signal(5, 'approve'),
      signal(6, 'approve'),
      signal(7, 'approve#1'),
    ]);

    expect(new Set(keys).size).toBe(3);
  });

  it('gives the next signal of the same name its own key when it is listed above the arrived one', () => {
    const [waiting] = getRowKeys([signal(5, 'approve')]);
    const [next, arrived] = getRowKeys([
      signal(6, 'approve'),
      signal(5, 'approve', false),
    ]);

    expect(arrived).toBe(waiting);
    expect(next).not.toBe(waiting);
  });

  it('gives the next signal of the same name its own key when the arrived one is hidden', () => {
    const waiting = signal(5, 'approve');
    const arrived = signal(5, 'approve', false);
    const next = signal(6, 'approve');

    expect(getShownRowKeys([arrived, next], [next])).not.toEqual(
      getShownRowKeys([waiting], [waiting]),
    );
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
