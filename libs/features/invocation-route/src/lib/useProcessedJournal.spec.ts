import { renderHook } from '@testing-library/react';
import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import type { JournalDetail } from '@restate/features-invocation-ui';
import { useProcessedJournal } from './useProcessedJournal';

type Data = Parameters<typeof useProcessedJournal>[1];

const COMPACT: JournalDetail = {
  errors: false,
  completions: false,
  lifecycle: false,
  hidden: false,
  commits: false,
  size: false,
};

const START = '2026-11-13T10:00:00.000Z';
const END = '2026-11-13T10:00:01.000Z';

function lifecycle(index: number, type: string): JournalEntryV2 {
  return {
    index,
    category: 'event',
    type,
    start: START,
    end: END,
    isPending: false,
  } as JournalEntryV2;
}

function command(
  index: number,
  commandIndex: number,
  type: string,
  invocationId?: string,
): JournalEntryV2 {
  return {
    index,
    commandIndex,
    category: 'command',
    type,
    start: START,
    invocationId,
  } as JournalEntryV2;
}

function invocation(
  id: string,
  entries: JournalEntryV2[],
  invokedById?: string,
) {
  return {
    id,
    invoked_by_id: invokedById,
    created_at: START,
    completed_at: END,
    journal: { entries },
  };
}

function rows(data: Data, rootId = 'inv_root') {
  const { result } = renderHook(() =>
    useProcessedJournal(rootId, data, COMPACT, new Map()),
  );
  return result.current.entriesWithoutInput.map(
    ({ invocationId, depth, entry }) =>
      `${depth} ${invocationId} ${entry?.type ?? 'placeholder'}`,
  );
}

describe('useProcessedJournal', () => {
  it('nests a sent invocation under its send without repeating who invoked it', () => {
    const data = {
      inv_root: invocation('inv_root', [
        lifecycle(0, 'Created'),
        lifecycle(1, 'Pending'),
        lifecycle(2, 'Running'),
        command(3, 1, 'OneWayCall', 'inv_child'),
        command(4, 2, 'Output'),
      ]),
      inv_child: invocation(
        'inv_child',
        [
          lifecycle(0, 'Created'),
          lifecycle(1, 'Pending'),
          lifecycle(2, 'Running'),
          command(3, 1, 'Run'),
        ],
        'inv_root',
      ),
    } as unknown as Data;

    expect(rows(data)).toEqual([
      '0 inv_root Created',
      '0 inv_root Pending',
      '0 inv_root Running',
      '0 inv_root OneWayCall',
      '1 inv_child Pending',
      '1 inv_child Running',
      '1 inv_child Run',
      '0 inv_root Output',
    ]);
  });

  it('keeps how an attached invocation started when someone else invoked it', () => {
    const data = {
      inv_root: invocation('inv_root', [
        command(0, 1, 'AttachInvocation', 'inv_other'),
      ]),
      inv_other: invocation(
        'inv_other',
        [lifecycle(0, 'Created'), command(1, 1, 'Run')],
        'inv_elsewhere',
      ),
    } as unknown as Data;

    expect(rows(data)).toEqual([
      '0 inv_root AttachInvocation',
      '1 inv_other Created',
      '1 inv_other Run',
    ]);
  });

  it('nests an invocation that is sent and then attached to under the attach', () => {
    const data = {
      inv_root: invocation('inv_root', [
        command(0, 1, 'OneWayCall', 'inv_wf'),
        command(1, 2, 'Run'),
        command(2, 3, 'AttachInvocation', 'inv_wf'),
        command(3, 4, 'Output'),
      ]),
      inv_wf: invocation('inv_wf', [command(0, 1, 'Run')], 'inv_root'),
    } as unknown as Data;

    expect(rows(data)).toEqual([
      '0 inv_root OneWayCall',
      '0 inv_root Run',
      '0 inv_root AttachInvocation',
      '1 inv_wf Run',
      '0 inv_root Output',
    ]);
  });

  it('keeps who invoked a nested invocation when that is its only row', () => {
    const data = {
      inv_root: invocation('inv_root', [command(0, 1, 'Call', 'inv_child')]),
      inv_child: invocation('inv_child', [lifecycle(0, 'Created')], 'inv_root'),
    } as unknown as Data;

    expect(rows(data)).toEqual(['0 inv_root Call', '1 inv_child Created']);
  });

  it('keeps who invoked a nested invocation when its other entries are not shown', () => {
    const data = {
      inv_root: invocation('inv_root', [command(0, 1, 'Call', 'inv_child')]),
      inv_child: invocation(
        'inv_child',
        [lifecycle(0, 'Created'), command(1, 0, 'Input')],
        'inv_root',
      ),
    } as unknown as Data;

    expect(rows(data)).toEqual(['0 inv_root Call', '1 inv_child Created']);
  });

  it('keeps a nested invocation that is still queued', () => {
    const data = {
      inv_root: invocation('inv_root', [command(0, 1, 'Call', 'inv_child')]),
      inv_child: invocation(
        'inv_child',
        [{ ...lifecycle(0, 'Pending'), end: undefined, isPending: true }],
        'inv_root',
      ),
    } as unknown as Data;

    expect(rows(data)).toEqual(['0 inv_root Call', '1 inv_child Pending']);
  });

  it('records the calls each nested row sits under', () => {
    const data = {
      inv_root: invocation('inv_root', [
        command(0, 1, 'Run'),
        command(1, 2, 'Call', 'inv_child'),
      ]),
      inv_child: invocation('inv_child', [
        command(0, 1, 'OneWayCall', 'inv_grandchild'),
      ]),
      inv_grandchild: invocation('inv_grandchild', [command(0, 1, 'Run')]),
    } as unknown as Data;

    const { result } = renderHook(() =>
      useProcessedJournal('inv_root', data, COMPACT, new Map()),
    );

    expect(
      result.current.entriesWithoutInput.map(
        ({ invocationId, commandPath }) => `${invocationId} ${commandPath}`,
      ),
    ).toEqual(['inv_root ', 'inv_root ', 'inv_child 2', 'inv_grandchild 2,1']);
  });

  describe('a call repeated in several attempts', () => {
    function attempt(index: number, attemptKey: string): JournalEntryV2 {
      return {
        ...lifecycle(index, 'Attempt'),
        attemptKey,
        resultType: 'failure',
      } as JournalEntryV2;
    }
    function call(index: number, attemptKey: string): JournalEntryV2 {
      return {
        ...command(index, index, 'Call', 'inv_child'),
        attemptKey,
      } as JournalEntryV2;
    }
    const data = {
      inv_root: invocation('inv_root', [
        attempt(0, 'attempt-1'),
        call(1, 'attempt-1'),
        attempt(2, 'attempt-2'),
        call(3, 'attempt-2'),
        attempt(4, 'attempt-3'),
        call(5, 'attempt-3'),
      ]),
      inv_child: invocation('inv_child', [command(0, 1, 'Run')], 'inv_root'),
    } as unknown as Data;

    function nestedUnder(
      openAttempts: string[],
      clickedAttempt?: string,
    ): string | undefined {
      const { result } = renderHook(() =>
        useProcessedJournal(
          'inv_root',
          data,
          COMPACT,
          new Map(),
          new Set(openAttempts.map((key) => `inv_root:${key}`)),
          new Map(clickedAttempt ? [['inv_child', clickedAttempt]] : []),
        ),
      );
      const rows = result.current.entriesWithoutInput;
      const childRow = rows.findIndex(
        ({ invocationId }) => invocationId === 'inv_child',
      );
      return childRow > 0 ? rows[childRow - 1]?.entry?.attemptKey : undefined;
    }

    it('nests the called journal under the row that was clicked', () => {
      expect(nestedUnder(['attempt-1', 'attempt-3'], 'attempt-1')).toBe(
        'attempt-1',
      );
    });

    it('nests it under the last open attempt when nothing was clicked', () => {
      expect(nestedUnder(['attempt-1', 'attempt-2'])).toBe('attempt-2');
    });

    it('moves it to an open attempt once the clicked one is closed', () => {
      expect(nestedUnder(['attempt-2'], 'attempt-1')).toBe('attempt-2');
    });

    it('names the attempt that holds the journal and lays its rows out as steps', () => {
      const { result } = renderHook(() =>
        useProcessedJournal(
          'inv_root',
          data,
          COMPACT,
          new Map(),
          new Set(['inv_root:attempt-1', 'inv_root:attempt-3']),
          new Map([['inv_child', 'attempt-1']]),
        ),
      );

      expect(result.current.nestingHosts).toEqual(
        new Map([['inv_child', 'attempt-1']]),
      );
      expect(
        result.current.entriesWithoutInput.map(
          ({ invocationId, depth, isInStep }) =>
            `${depth} ${invocationId} ${isInStep ? 'in step' : ''}`.trim(),
        ),
      ).toEqual([
        '0 inv_root',
        '1 inv_root',
        '2 inv_child in step',
        '0 inv_root',
        '0 inv_root',
        '1 inv_root',
      ]);
    });
  });
});
